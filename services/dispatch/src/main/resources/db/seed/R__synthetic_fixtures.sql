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
  ('0199f2a0-0000-7000-8000-00000000e006', NULL, 'Synthetic Aqua Plumbers', TRUE, TRUE, 'SIM-CTR-006'),
  ('0199f2a0-0000-7000-8000-00000000e007', NULL, 'Synthetic Canal Plumbing', TRUE, TRUE, 'SIM-CTR-007'),
  ('0199f2a0-0000-7000-8000-00000000e008', NULL, 'Synthetic Riverside Plumbing', TRUE, TRUE, 'SIM-CTR-008')
ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), display_name = VALUES(display_name), active = VALUES(active),
                        synthetic = VALUES(synthetic), calendar_ref = VALUES(calendar_ref);

INSERT INTO contractor_specialisations (contractor_id, category) VALUES
  ('0199f2a0-0000-7000-8000-00000000e001', 'plumbing'),
  ('0199f2a0-0000-7000-8000-00000000e002', 'electrical'),
  ('0199f2a0-0000-7000-8000-00000000e003', 'lift'),
  ('0199f2a0-0000-7000-8000-00000000e004', 'plumbing'),
  ('0199f2a0-0000-7000-8000-00000000e005', 'plumbing'),
  ('0199f2a0-0000-7000-8000-00000000e006', 'plumbing'),
  ('0199f2a0-0000-7000-8000-00000000e007', 'plumbing'),
  ('0199f2a0-0000-7000-8000-00000000e008', 'plumbing')
ON DUPLICATE KEY UPDATE category = category;

-- Eligible for a plumbing issue in Building A: e006, e007, e001, e008 (by name).
-- Not eligible: e004 (Building B only), e005 (inactive), e002 and e003 (other trades).
INSERT INTO contractor_coverage (contractor_id, building_id) VALUES
  ('0199f2a0-0000-7000-8000-00000000e001', '0199f2a0-0000-7000-8000-00000000b001'),
  ('0199f2a0-0000-7000-8000-00000000e001', '0199f2a0-0000-7000-8000-00000000b002'),
  ('0199f2a0-0000-7000-8000-00000000e002', '0199f2a0-0000-7000-8000-00000000b001'),
  ('0199f2a0-0000-7000-8000-00000000e003', '0199f2a0-0000-7000-8000-00000000b001'),
  ('0199f2a0-0000-7000-8000-00000000e003', '0199f2a0-0000-7000-8000-00000000b002'),
  ('0199f2a0-0000-7000-8000-00000000e004', '0199f2a0-0000-7000-8000-00000000b002'),
  ('0199f2a0-0000-7000-8000-00000000e005', '0199f2a0-0000-7000-8000-00000000b001'),
  ('0199f2a0-0000-7000-8000-00000000e006', '0199f2a0-0000-7000-8000-00000000b001'),
  ('0199f2a0-0000-7000-8000-00000000e007', '0199f2a0-0000-7000-8000-00000000b001'),
  ('0199f2a0-0000-7000-8000-00000000e008', '0199f2a0-0000-7000-8000-00000000b001')
ON DUPLICATE KEY UPDATE building_id = building_id;

-- What the ranking compares (US-12), all invented. Price is EUR per visit;
-- distance is in km to that building. Availability goes stale after seven days,
-- so afterMigrate__synthetic_availability.sql writes it at every start.
-- Plumbing in Building A, as ranked: e001 77.7 (first, though not the cheapest),
-- then e006 58.7; not ranked: e007 (price unknown) and e008 (availability stale).
-- e005 would score highest, but is inactive, so it is never listed.
UPDATE contractors SET
  price_per_visit_eur = CASE RIGHT(id, 4)
    WHEN 'e001' THEN 55.00 WHEN 'e002' THEN 65.00 WHEN 'e003' THEN 120.00 WHEN 'e004' THEN 70.00
    WHEN 'e005' THEN 20.00 WHEN 'e006' THEN 40.00 WHEN 'e008' THEN 35.00 END,
  price_updated_at = CASE WHEN RIGHT(id, 4) = 'e007' THEN NULL ELSE '2026-12-15 09:00:00' END
WHERE id BETWEEN '0199f2a0-0000-7000-8000-00000000e001' AND '0199f2a0-0000-7000-8000-00000000e008';

UPDATE contractor_coverage SET
  distance_km = CASE CONCAT(RIGHT(contractor_id, 4), ' ', RIGHT(building_id, 4))
    WHEN 'e001 b001' THEN 4.0 WHEN 'e001 b002' THEN 9.0 WHEN 'e002 b001' THEN 7.5
    WHEN 'e003 b001' THEN 12.0 WHEN 'e003 b002' THEN 15.0 WHEN 'e004 b002' THEN 2.5
    WHEN 'e005 b001' THEN 1.0 WHEN 'e006 b001' THEN 18.0 WHEN 'e007 b001' THEN 3.0
    WHEN 'e008 b001' THEN 6.0 END,
  distance_updated_at = '2026-12-15 09:00:00'
WHERE contractor_id BETWEEN '0199f2a0-0000-7000-8000-00000000e001' AND '0199f2a0-0000-7000-8000-00000000e008';

-- 2. The stand-in for the projections, from before RabbitMQ was wired, is
--    gone (#154, row 13): Issue's events now fill membership_projection and
--    issue_projection, as everywhere else. Its membership rows had the same
--    IDs and versions as Issue's, so where they exist they are what Issue's
--    events would write, and stay. The issue it added (...f001) never existed
--    in Issue; it is removed unless an intervention was already made for it.
DELETE FROM issue_projection
 WHERE issue_id = '0199f2a0-0000-7000-8000-00000000f001'
   AND NOT EXISTS (SELECT 1 FROM interventions WHERE issue_id = '0199f2a0-0000-7000-8000-00000000f001');
