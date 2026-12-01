-- EN-02-02 (#78): the messaging starter's idempotent consumer records the ID
-- of every event it applied from issue.inbox, in the same transaction as the
-- effect, so a repeated delivery is acknowledged without running its handler
-- (ADR-003, item 5; technical design 4.6). Rows older than 7 days are deleted
-- by the starter (inbox.processed-retention). `event_id` takes the same form
-- as dispatch_events.event_id, which is wider than a UUID.
CREATE TABLE processed_events (
    event_id     VARCHAR(64) CHARACTER SET ascii NOT NULL,
    event_type   VARCHAR(80) CHARACTER SET ascii NOT NULL,
    source       VARCHAR(40) CHARACTER SET ascii NOT NULL,
    processed_at DATETIME(6) NOT NULL,                          -- UTC
    PRIMARY KEY (event_id),
    KEY ix_processed_events_processed_at (processed_at)
);
