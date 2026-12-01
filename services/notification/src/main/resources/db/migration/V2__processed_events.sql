-- EN-02-02 (#78): the messaging starter's idempotent consumer records the ID
-- of every event it handled from notification.inbox, so a repeated delivery
-- is acknowledged without running the handler again (ADR-003, item 5;
-- technical design 4.6). The notification itself is deduplicated by
-- notificationId in its own transaction (ADR-007). Rows older than 7 days are
-- deleted by the starter (inbox.processed-retention).
CREATE TABLE processed_events (
    event_id     CHAR(36) CHARACTER SET ascii NOT NULL,
    event_type   VARCHAR(80) CHARACTER SET ascii NOT NULL,
    source       VARCHAR(40) CHARACTER SET ascii NOT NULL,
    processed_at DATETIME(6) NOT NULL,                          -- UTC
    PRIMARY KEY (event_id),
    KEY ix_processed_events_processed_at (processed_at)
);
