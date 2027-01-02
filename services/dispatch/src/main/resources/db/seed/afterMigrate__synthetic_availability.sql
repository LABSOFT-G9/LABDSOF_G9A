-- US-12: the synthetic contractors' indicative availability. Flyway runs this
-- callback at every start with BMC_SEED_SYNTHETIC=true, because an indication
-- older than seven days no longer counts and a fixed date would soon make every
-- contractor stale. The dates are as invented as the values: they show how the
-- ranking treats fresh and stale data, not that anyone confirmed anything.
-- Running for more than seven days without a restart makes them stale too.
UPDATE contractors SET
  availability = CASE RIGHT(id, 4)
    WHEN 'e003' THEN 'limited' WHEN 'e004' THEN 'limited' WHEN 'e006' THEN 'limited'
    ELSE 'available' END,
  availability_updated_at = CASE RIGHT(id, 4)
    WHEN 'e008' THEN UTC_TIMESTAMP(6) - INTERVAL 10 DAY
    ELSE UTC_TIMESTAMP(6) - INTERVAL 1 HOUR END
WHERE synthetic = TRUE
  AND id BETWEEN '0199f2a0-0000-7000-8000-00000000e001' AND '0199f2a0-0000-7000-8000-00000000e008';
