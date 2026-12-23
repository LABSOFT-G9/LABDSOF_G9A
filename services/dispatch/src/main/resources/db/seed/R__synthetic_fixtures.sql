-- Synthetic fixtures for local and dev, loaded only when BMC_SEED_SYNTHETIC=true
-- (FlywaySeedConfig). Every value is invented; nothing describes a real
-- person, company or building. Re-applied when this file changes; the only
-- row deleted here is the stand-in issue of section 2.

-- 1. The synthetic contractor catalogue (US-06). Only Synthetic Plumbing Co.
--    has a Keycloak account (synthetic.contractor@bmc.example, sub ...0301).
--    The others have no login (user_id NULL), so approving a request for one
--    of them is refused with 422 CONTRACTOR_HAS_NO_ACCOUNT (US-07). Each has a
--    reference in the calendar simulator (US-08).
--    Buildings: ...b001 = Synthetic Building A, ...b002 = Synthetic Building B,
--    as in Issue's seed.
INSERT INTO contractors (id, user_id, display_name, active, synthetic, calendar_ref) VALUES
  ('0199f2a0-0000-7000-8000-00000000e001', '0199f2a0-0000-7000-8000-000000000301', 'Synthetic Plumbing Co.', TRUE, TRUE, 'SIM-CTR-001'),
  ('0199f2a0-0000-7000-8000-00000000e002', NULL, 'Synthetic Electrical Services', TRUE, TRUE, 'SIM-CTR-002'),
  ('0199f2a0-0000-7000-8000-00000000e003', NULL, 'Synthetic Lift Maintenance', TRUE, TRUE, 'SIM-CTR-003'),
  ('0199f2a0-0000-7000-8000-00000000e004', NULL, 'Synthetic Aqua Repairs', TRUE, TRUE, 'SIM-CTR-004'),
  ('0199f2a0-0000-7000-8000-00000000e005', NULL, 'Synthetic Drain Masters', FALSE, TRUE, 'SIM-CTR-005'),
  ('0199f2a0-0000-7000-8000-00000000e006', NULL, 'Synthetic Aqua Plumbers', TRUE, TRUE, 'SIM-CTR-006')
ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), display_name = VALUES(display_name), active = VALUES(active),
                        synthetic = VALUES(synthetic), calendar_ref = VALUES(calendar_ref);

INSERT INTO contractor_specialisations (contractor_id, category) VALUES
  ('0199f2a0-0000-7000-8000-00000000e001', 'plumbing'),
  ('0199f2a0-0000-7000-8000-00000000e002', 'electrical'),
  ('0199f2a0-0000-7000-8000-00000000e003', 'lift'),
  ('0199f2a0-0000-7000-8000-00000000e004', 'plumbing'),
  ('0199f2a0-0000-7000-8000-00000000e005', 'plumbing'),
  ('0199f2a0-0000-7000-8000-00000000e006', 'plumbing')
ON DUPLICATE KEY UPDATE category = category;

-- Eligible for a plumbing issue in Building A: e006 then e001 (by name).
-- Not eligible: e004 (Building B only), e005 (inactive), e002 and e003 (other trades).
INSERT INTO contractor_coverage (contractor_id, building_id) VALUES
  ('0199f2a0-0000-7000-8000-00000000e001', '0199f2a0-0000-7000-8000-00000000b001'),
  ('0199f2a0-0000-7000-8000-00000000e001', '0199f2a0-0000-7000-8000-00000000b002'),
  ('0199f2a0-0000-7000-8000-00000000e002', '0199f2a0-0000-7000-8000-00000000b001'),
  ('0199f2a0-0000-7000-8000-00000000e003', '0199f2a0-0000-7000-8000-00000000b001'),
  ('0199f2a0-0000-7000-8000-00000000e003', '0199f2a0-0000-7000-8000-00000000b002'),
  ('0199f2a0-0000-7000-8000-00000000e004', '0199f2a0-0000-7000-8000-00000000b002'),
  ('0199f2a0-0000-7000-8000-00000000e005', '0199f2a0-0000-7000-8000-00000000b001'),
  ('0199f2a0-0000-7000-8000-00000000e006', '0199f2a0-0000-7000-8000-00000000b001')
ON DUPLICATE KEY UPDATE building_id = building_id;

-- 2. The stand-in for the projections, from before RabbitMQ was wired, is
--    gone (#154, row 13): Issue's events now fill membership_projection and
--    issue_projection, as everywhere else. Its membership rows had the same
--    IDs and versions as Issue's, so where they exist they are what Issue's
--    events would write, and stay. The issue it added (...f001) never existed
--    in Issue; it is removed unless an intervention was already made for it.
DELETE FROM issue_projection
 WHERE issue_id = '0199f2a0-0000-7000-8000-00000000f001'
   AND NOT EXISTS (SELECT 1 FROM interventions WHERE issue_id = '0199f2a0-0000-7000-8000-00000000f001');
