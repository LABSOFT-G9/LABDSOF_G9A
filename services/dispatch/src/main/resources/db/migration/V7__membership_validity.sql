-- #154, row 8: Issue's MembershipGranted now carries the membership's
-- validity (valid_from inclusive, valid_until exclusive), and Dispatch checks
-- it on every administrator command and read, so a membership whose end has
-- passed stops counting without a MembershipRevoked. NULL valid_from: the
-- event carried none (rows applied before this change); NULL valid_until: no
-- end. Both UTC, as every DATETIME(6) here.
ALTER TABLE membership_projection
    ADD COLUMN valid_from  DATETIME(6) NULL AFTER version,
    ADD COLUMN valid_until DATETIME(6) NULL AFTER valid_from;
