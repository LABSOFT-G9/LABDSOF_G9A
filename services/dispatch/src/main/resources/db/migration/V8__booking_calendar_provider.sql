-- US-13 (mapping section 7): the calendar each booking was sent to, so a
-- booking is only ever sent to, looked up at and cancelled at that calendar.
-- Set when the worker first takes the booking, before any call; NULL: never
-- taken, so nothing was sent anywhere and the active calendar may take it.
-- The worker only takes bookings of the active calendar (or NULL); the
-- others keep their state, reference and pending action until the provider
-- is switched back.
ALTER TABLE bookings
    ADD COLUMN calendar_provider VARCHAR(20) CHARACTER SET ascii NULL AFTER source,
    ADD CONSTRAINT ck_bookings_calendar_provider CHECK (calendar_provider IN ('simulator', 'google'));

-- Until now only the simulator existed: every booking already saved is
-- treated as sent to it, including any whose first call may be in flight.
UPDATE bookings SET calendar_provider = 'simulator';
