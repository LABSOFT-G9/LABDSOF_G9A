package pt.isep.bmc.dispatch.domain.booking;

/**
 * The calendar a booking was sent to (US-13, mapping section 7): the
 * simulator or Google Calendar. A booking is only ever sent to, looked up
 * at and cancelled at that calendar, so switching provider never recreates
 * it elsewhere.
 */
public enum CalendarProvider {
    SIMULATOR("simulator"),
    GOOGLE("google");

    private final String value;

    CalendarProvider(String value) {
        this.value = value;
    }

    public String value() {
        return value;
    }

    public static CalendarProvider fromValue(String value) {
        for (CalendarProvider item : values()) {
            if (item.value.equals(value)) {
                return item;
            }
        }
        throw new IllegalArgumentException("unknown CalendarProvider");
    }
}
