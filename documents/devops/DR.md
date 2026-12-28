# Backup and disaster recovery

**Issue:** [#42 — DEVOPS-02: Observability and DR](https://github.com/Phenriquerafael/LABDSOF_G9A/issues/42)
**Status:** in operation since 2026-12-26, restore tested on 2026-12-27 ([#74](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/74)). Describes prod in AWS as it is; what is missing is in section 9. The host commands and the image are in the [database runbook](https://github.com/LABSOFT-G9/labdsof-infra/blob/main/docs/runbooks/database.md) of labdsof-infra.

Related: [observability plan](OBSERVABILITY.md), [CI/CD strategy](CICD.md), [configuration sketches](OBSERVABILITY-configs.md), [physical views](../07b-physical-views.md) (P1, P4, P5), [ADR-004](../adr/ADR-004-deployment-contract.md), [ADR-010](../adr/ADR-010-object-storage.md).

---

## 1. Focus and scope

**Focus: the database.** It holds the data users depend on, so it gets the most protection and the most restore testing. Everything else is rebuilt from Git and the secrets store, or accepted as lost.

Prod runs on four EC2 hosts in one AWS availability zone (eu-north-1a), built by Terraform and Ansible in [labdsof-infra](https://github.com/LABSOFT-G9/labdsof-infra):

| Host | Runs |
|---|---|
| Edge | The only public host: forwards 80/443, outbound NAT |
| Application | Docker Compose: Traefik, client, services, Keycloak, RabbitMQ and the other application containers |
| Database | MySQL 8.4 (one database per service: `issue`, `dispatch`, `notification`, `keycloak`) with its data on a separate encrypted disk, and the nightly backup job |
| Monitoring | Prometheus, Loki, Grafana |

Backups and report photos are in two S3 buckets, outside the hosts.

Out of scope: multi-region recovery, log and metric history, and production compliance claims.

---

## 2. Where the data is

| Item | Choice |
|---|---|
| Engine | MySQL 8.4, one instance, one database and one user per service |
| Data | An encrypted EBS volume, kept when the database host is replaced |
| Backups | Nightly `mysqldump` to a private, encrypted, versioned S3 bucket. The database host can only add files: it cannot read, list or delete them |
| Photos | The S3 attachments bucket (private, encrypted, versioned) |

**Differs from ADR-004 and ADR-010**, which describe Garage on the database host and a backup host. S3 takes the place of both. The ADRs still have to be updated.

---

## 3. What is backed up

1. **The four service databases**, with the outbox tables (events not yet sent) and Keycloak's realm, accounts and signing keys. The restore test confirmed that the signing keys come back with the dump.
2. **MySQL's users and their rights** (the `mysql` system schema).
3. **A manifest for each backup**: SHA-256, size, duration and the row count of every service table.

**Not backed up:**

- **Report photos:** no second copy. The bucket keeps replaced or deleted versions for 7 days. It is empty today; how long photos are kept is open under DEC-07.
- **RabbitMQ:** its definitions are in the image. Messages waiting in a queue are lost with the application host; unsent events are still in the outbox tables.
- **Secrets:** in AWS Parameter Store under `/bmc/prod`, not in the backups.
- **Logs, metrics and dashboards.** Images are pulled again by version.

---

## 4. Backup flow

| | |
|---|---|
| When | Every night, about 02:00 to 02:10 UTC (`bmc-backup.timer`); by hand with `sudo systemctl start bmc-backup.service` |
| What | `mysqldump --single-transaction` of all databases with a read-only user, compressed and streamed to S3 without touching the disk |
| Where | `mysql/prod/<timestamp>.sql.gz` in the backups bucket; backups before 2026-12-26 are under `mysql/dev/` |
| Then | `<timestamp>.manifest.json`, written last. **A backup without a manifest is incomplete: do not use it** (backups up to 2026-12-27 11:41 UTC are older than the manifest) |
| Kept for | 30 days |

**Recovery targets (proposal, NFR-09):** RPO 24 hours, the interval between backups. RTO 4 hours.

---

## 5. Integrity checks

- **At every backup:** checksum, size and row counts go into the manifest.
- **At a restore:** it is accepted only if the checksum matches, the row counts match the manifest (a write during the backup can show as a small difference), every service is ready and a user can sign in and open a report.

Backups are not restored or compared automatically every night.

---

## 6. Restore runbook

**First check that a restore is needed.** It takes every database back to the time of the backup: everything written since then is lost. A crashed service, a bad release or a replaced database host does not need one (section 7).

You need admin access to AWS. The hosts are reached with Session Manager (`aws ssm start-session --target <instance id>`).

1. **Take the site down**, so nothing more is written. On the application host:
   ```
   sudo docker stop bmc-traefik-1 bmc-issue-1 bmc-dispatch-1 bmc-notification-1 bmc-ai-triage-worker-1 bmc-keycloak-1
   ```
2. **Keep the current state**, even if it is damaged. On the database host: `sudo systemctl start bmc-backup.service`. If MySQL does not start, take a snapshot of the data volume instead.
3. **Choose the backup** on your machine: the newest one from before the problem that has a manifest. Make a link to it that works for 15 minutes; the database host cannot read the bucket itself.
   ```
   bucket=bmc-dev-backups-<account>; name=mysql/prod/<timestamp>
   aws s3 ls "s3://$bucket/mysql/prod/"
   aws s3 cp "s3://$bucket/$name.manifest.json" - | jq -r .sha256
   aws s3 presign "s3://$bucket/$name.sql.gz" --expires-in 900 --region eu-north-1 --endpoint-url https://s3.eu-north-1.amazonaws.com
   ```
4. **Download and check it** on the database host. The checksum must be the one from step 3; if not, use an older backup.
   ```
   sudo -i; umask 077; cd /root
   curl -fsS '<link>' -o restore.sql.gz && sha256sum restore.sql.gz
   ```
5. **Load it.** Without `FLUSH PRIVILEGES`, a new server refuses every stored password.
   ```
   { gunzip -c restore.sql.gz; echo; echo 'FLUSH PRIVILEGES;'; } \
     | docker exec -i -e MYSQL_PWD="$(cat /run/bmc/root_password)" bmc-mysql mysql -uroot
   systemctl restart bmc-database.service    # sets the service passwords from Parameter Store again
   rm restore.sql.gz
   ```
6. **Compare the row counts** with the manifest (database runbook, "Restore", step 3).
7. **Start the services in order** on the application host, each ready before the next: `sudo docker start bmc-keycloak-1`, then `bmc-issue-1 bmc-dispatch-1`, then `bmc-notification-1 bmc-ai-triage-worker-1`, then `bmc-traefik-1`.
8. **Check and record:** sign in, open a report, submit one. Write down the backup used, the data lost and the time taken.

If the **database host** is lost, apply prod in labdsof-infra: it creates a new one on the same data volume, and no restore is needed. If the **data volume** is lost too, the new host starts empty: continue from step 3.

---

## 7. Failure scenarios

| Scenario | Response | Recovery |
|---|---|---|
| Rows deleted by a user or operator | Find the deletion time; freeze the affected writes if needed | Restore to a scratch database and copy missing rows back, or restore fully within the RPO |
| Bad migration | Roll back the application image; stop further migrations | Restore the dump taken before the migration, if the schema changed |
| Database failure | Readiness fails for the affected services; return explicit errors, never a false acknowledgement | Restart `bmc-database.service` or replace the host (the data volume is kept); restore (section 6) only if the data is damaged |
| Photos lost or unreadable | Report the affected reports | Get the previous version from the bucket within 7 days; after that it is lost |
| Corruption found by checks | Freeze writes; keep the damaged copy for analysis | Restore the last copy that passes |
| Database host lost | Its metrics stop arriving in Prometheus | Apply prod in labdsof-infra: new host, same data volume |
| Application host lost | The site does not answer | Apply prod, run Ansible, then deploy the last version again; the database host is unaffected |
| Token signing key lost | Users are signed out and old tokens stop working | Keycloak's signing keys come from its database dump; if unavailable, issue a new key and ask users to sign in again |
| Broker data lost | Check the outbox tables | The image restores the definitions; unsent events are published again from the outbox; consumers ignore duplicates |
| Backup fails or does not run | Nobody is told yet (#113): look for last night's manifest in the bucket | Fix the job, run a backup by hand, record the gap |
| Backup credential leaked | Revoke it; review access records | Rotate keys, re-check newer copies, assess the personal-data impact |
| Region or provider outage | Out of scope for the MVP | Documented as a limitation |

---

## 8. Restore tests

| Date | Backup | Result | Time |
|---|---|---|---|
| 2026-12-27 | `mysql/prod/2026-12-27T020812Z` | Passed: same rows as prod in all 141 tables, every service of `v1.0.0` ready, and sign-in, submitting and opening a report work ([record](https://github.com/LABSOFT-G9/LABDSOF_G9A/issues/74#issuecomment-8116304044)) | 48 s, on a local machine with the images already there |

That test restored into an isolated copy, not onto the prod hosts: steps 1, 2 and 7 of section 6 have not been carried out on them. Only the download by link was tried on the prod database host.

- **When:** before the academic release (NFR-09) and before each release that changes the schema.
- **Pass:** within the RTO, with the checks of section 5.
- **Evidence:** date, backup, duration, row counts, result and who ran it. Counts and identifiers only, never personal data.
- **On failure:** open an issue, fix it and repeat the test before the next release.

---

## 9. Limitations and open decisions

- **No alert** when a backup fails or is missing (#113).
- **Up to 24 hours of data can be lost:** one backup a day, no snapshots of the data volume.
- **One place:** backups are in the same AWS account and region as prod. Destroying the environment deletes the backups bucket too, and there is no Object Lock.
- **Photos** have no second copy, and how long they are kept is open (DEC-07).
- **RPO and RTO** are still proposals for the team.
- **ADR-004 and ADR-010** still describe Garage and a backup host (section 2).
- The figures in `images/dr-*.svg` show the earlier proposal and are no longer used here.
