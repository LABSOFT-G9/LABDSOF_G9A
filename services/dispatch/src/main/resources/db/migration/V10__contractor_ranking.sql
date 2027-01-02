-- US-12: what the ranking compares. NULL means unknown, never zero; a value
-- always comes with when it was updated (UTC). Synthetic only: nothing but the
-- synthetic seed fills these columns.
ALTER TABLE contractors
    ADD COLUMN price_per_visit_eur     DECIMAL(8,2) NULL,
    ADD COLUMN price_updated_at        DATETIME(6) NULL,
    -- An indication for the coming week, never an acceptance or a booking.
    ADD COLUMN availability            VARCHAR(16) CHARACTER SET ascii NULL,
    ADD COLUMN availability_updated_at DATETIME(6) NULL,
    ADD CONSTRAINT ck_contractors_price CHECK (price_per_visit_eur > 0),
    ADD CONSTRAINT ck_contractors_price_updated
        CHECK ((price_per_visit_eur IS NULL) = (price_updated_at IS NULL)),
    ADD CONSTRAINT ck_contractors_availability CHECK (availability IN ('available', 'limited', 'unavailable')),
    ADD CONSTRAINT ck_contractors_availability_updated
        CHECK ((availability IS NULL) = (availability_updated_at IS NULL));

-- Distance belongs to a contractor and a building. Only the kilometres are
-- kept, not the contractor's base address.
ALTER TABLE contractor_coverage
    ADD COLUMN distance_km         DECIMAL(5,1) NULL,
    ADD COLUMN distance_updated_at DATETIME(6) NULL,
    ADD CONSTRAINT ck_contractor_coverage_distance CHECK (distance_km >= 0),
    ADD CONSTRAINT ck_contractor_coverage_distance_updated
        CHECK ((distance_km IS NULL) = (distance_updated_at IS NULL));
