package pt.isep.bmc.dispatch.domain.contractor;

import java.util.Arrays;

/**
 * How available a contractor says it is in the coming week (US-12). An
 * indication only: never an acceptance or a booking (US-07, US-08).
 */
public enum Availability {
    AVAILABLE("available", 100),
    LIMITED("limited", 50),
    UNAVAILABLE("unavailable", 0);

    private final String code;
    private final int percent;

    Availability(String code, int percent) {
        this.code = code;
        this.percent = percent;
    }

    public String code() {
        return code;
    }

    /** The share of the availability weight this level earns, in percent. */
    int percent() {
        return percent;
    }

    public static Availability of(String code) {
        return Arrays.stream(values())
                .filter(level -> level.code.equals(code))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("unknown availability: " + code));
    }
}
