-- US-09-02: every resolution, cancellation and reopening, kept for good, like
-- triage decisions: a reopening is a new row. The reason may quote a private
-- report, so it is shown to the building's administrators only and is never
-- copied into history or events; the history entry of the same version links
-- to it. Numbered 8: EN-02-02 (#181) takes 7.
CREATE TABLE closure_decisions (
    issue_id          CHAR(36) CHARACTER SET ascii NOT NULL,
    resulting_version BIGINT NOT NULL,
    action            VARCHAR(10) CHARACTER SET ascii NOT NULL,
    resolution_kind   VARCHAR(10) CHARACTER SET ascii NULL,
    reason_code       VARCHAR(40) CHARACTER SET ascii NULL,
    reason            VARCHAR(500) NULL,
    decided_by        VARCHAR(255) COLLATE utf8mb4_bin NOT NULL,
    decided_at        DATETIME(6) NOT NULL,
    PRIMARY KEY (issue_id, resulting_version),
    CONSTRAINT fk_closure_decisions_issue FOREIGN KEY (issue_id) REFERENCES issues (id),
    CONSTRAINT ck_closure_decisions_action CHECK (action IN ('resolved', 'cancelled', 'reopened')),
    CONSTRAINT ck_closure_decisions_kind CHECK (resolution_kind IN ('validated', 'manual')),
    CONSTRAINT ck_closure_decisions_kind_only_resolved CHECK ((resolution_kind IS NULL) = (action <> 'resolved')),
    CONSTRAINT ck_closure_decisions_reason_code CHECK (reason_code IN ('problem_returned', 'work_incomplete',
                                                                       'closed_by_mistake', 'other')),
    CONSTRAINT ck_closure_decisions_code_only_reopened CHECK ((reason_code IS NULL) = (action <> 'reopened')),
    CONSTRAINT ck_closure_decisions_reason CHECK (reason IS NOT NULL OR resolution_kind = 'validated')
);
