package pt.isep.bmc.dispatch.adapters.out.calendar;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * The Google Calendar adapter's settings (US-13), read only when
 * {@code bmc.calendar.provider} is {@code google}. The calendar comes from
 * here and never from a request, so no user can choose another calendar.
 *
 * @param calendarId the one calendar this deployment books into
 * @param credentialsFile path to the service account's JSON key, a mounted
 *     secret file: never in Git, an image, an environment value or a log
 * @param apiUrl Google Calendar API v3; another URL only for tests
 */
@ConfigurationProperties("bmc.calendar.google")
public record GoogleCalendarProperties(String calendarId, String credentialsFile, String apiUrl) {

    public GoogleCalendarProperties {
        if (apiUrl == null || apiUrl.isBlank()) {
            apiUrl = "https://www.googleapis.com/calendar/v3";
        }
        apiUrl = apiUrl.endsWith("/") ? apiUrl.substring(0, apiUrl.length() - 1) : apiUrl;
    }

    /** Fails at start-up when Google is selected without a calendar. */
    String requiredCalendarId() {
        if (calendarId == null || calendarId.isBlank()) {
            throw new IllegalStateException("bmc.calendar.google.calendar-id (CALENDAR_GOOGLE_CALENDAR_ID) is required"
                    + " when bmc.calendar.provider is google");
        }
        return calendarId;
    }

    /** Fails at start-up when Google is selected without a key file. */
    String requiredCredentialsFile() {
        if (credentialsFile == null || credentialsFile.isBlank()) {
            throw new IllegalStateException("bmc.calendar.google.credentials-file (CALENDAR_GOOGLE_CREDENTIALS_FILE) is"
                    + " required when bmc.calendar.provider is google");
        }
        return credentialsFile;
    }
}
