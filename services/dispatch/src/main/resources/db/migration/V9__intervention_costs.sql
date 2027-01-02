-- US-11: the optional basic cost of an intervention. No row means the cost is
-- unknown, which is not the same as a confirmed 0.00. Every save adds a row, so
-- earlier values stay; the last one is the current cost. The source and the
-- reason stay in Dispatch: no event carries a cost.
-- V8 belongs to US-13 (booking calendar provider).
CREATE TABLE intervention_costs (
    intervention_id      CHAR(36) CHARACTER SET ascii NOT NULL,
    number               INT NOT NULL,
    amount               DECIMAL(8, 2) NOT NULL,
    currency             CHAR(3) CHARACTER SET ascii NOT NULL,
    source               VARCHAR(120) NOT NULL,
    action               VARCHAR(20) CHARACTER SET ascii NOT NULL,
    reason               VARCHAR(500) NULL,
    recorded_by          VARCHAR(255) COLLATE utf8mb4_bin NOT NULL,
    recorded_at          DATETIME(6) NOT NULL,
    intervention_version BIGINT NOT NULL,
    PRIMARY KEY (intervention_id, number),
    UNIQUE KEY uq_intervention_costs_version (intervention_id, intervention_version),
    CONSTRAINT fk_intervention_costs_intervention FOREIGN KEY (intervention_id) REFERENCES interventions (id),
    CONSTRAINT ck_intervention_costs_amount CHECK (amount >= 0),
    CONSTRAINT ck_intervention_costs_currency CHECK (currency = 'EUR'),
    CONSTRAINT ck_intervention_costs_action CHECK (action IN ('proposed', 'confirmed', 'corrected')),
    -- The contractor proposes without a reason; an administrator always gives one.
    CONSTRAINT ck_intervention_costs_reason CHECK ((action = 'proposed') = (reason IS NULL))
);
