-- US-05: an administrator confirms or rejects that two issues are the same
-- fault, and can take that back. One pair is one row whichever issue it was
-- decided from: the lower ID is always first. Neither issue nor its reports
-- are changed, merged or closed.

-- Every decision, kept for good. Each moves both issues to their next version,
-- so it is found from the history entry of either. The reason may quote a
-- private report: shown to the building's administrators only, never copied
-- into history or events.
CREATE TABLE association_decisions (
    first_issue_id  CHAR(36) CHARACTER SET ascii NOT NULL,
    first_version   BIGINT NOT NULL,
    second_issue_id CHAR(36) CHARACTER SET ascii NOT NULL,
    second_version  BIGINT NOT NULL,
    action          VARCHAR(10) CHARACTER SET ascii NOT NULL,
    reason          VARCHAR(500) NOT NULL,
    decided_by      VARCHAR(255) COLLATE utf8mb4_bin NOT NULL,
    decided_at      DATETIME(6) NOT NULL,
    PRIMARY KEY (first_issue_id, first_version),
    UNIQUE KEY uq_association_decisions_second (second_issue_id, second_version),
    CONSTRAINT fk_association_decisions_first FOREIGN KEY (first_issue_id) REFERENCES issues (id),
    CONSTRAINT fk_association_decisions_second FOREIGN KEY (second_issue_id) REFERENCES issues (id),
    CONSTRAINT ck_association_decisions_order CHECK (first_issue_id < second_issue_id),
    CONSTRAINT ck_association_decisions_action CHECK (action IN ('confirm', 'reject', 'undo'))
);

-- What holds for a pair now. Undoing deletes the row, never a decision.
CREATE TABLE issue_associations (
    first_issue_id  CHAR(36) CHARACTER SET ascii NOT NULL,
    second_issue_id CHAR(36) CHARACTER SET ascii NOT NULL,
    status          VARCHAR(10) CHARACTER SET ascii NOT NULL,
    first_version   BIGINT NOT NULL,
    PRIMARY KEY (first_issue_id, second_issue_id),
    KEY ix_issue_associations_second (second_issue_id),
    CONSTRAINT fk_issue_associations_second FOREIGN KEY (second_issue_id) REFERENCES issues (id),
    CONSTRAINT fk_issue_associations_decision FOREIGN KEY (first_issue_id, first_version)
        REFERENCES association_decisions (first_issue_id, first_version),
    CONSTRAINT ck_issue_associations_order CHECK (first_issue_id < second_issue_id),
    CONSTRAINT ck_issue_associations_status CHECK (status IN ('linked', 'rejected'))
);
