package pt.isep.bmc.dispatch.adapters.out.calendar;

import com.google.auth.oauth2.GoogleCredentials;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Access tokens from a service account's JSON key (US-13 mapping, section 3).
 * The key file is read once at start-up; Google's auth library renews the
 * token before it expires. Neither the key nor a token is ever logged.
 */
@Component
@ConditionalOnProperty(name = "bmc.calendar.provider", havingValue = "google")
class ServiceAccountTokens implements AccessTokens {

    /** "View and edit events on all your calendars": the calendar shared with the service account. */
    static final String SCOPE = "https://www.googleapis.com/auth/calendar.events";

    private final GoogleCredentials credentials;

    ServiceAccountTokens(GoogleCalendarProperties properties) {
        Path file = Path.of(properties.requiredCredentialsFile());
        try (InputStream key = Files.newInputStream(file)) {
            this.credentials = GoogleCredentials.fromStream(key).createScoped(List.of(SCOPE));
        } catch (IOException e) {
            // The path only: the file's content is a secret.
            throw new UncheckedIOException("The Google service account key could not be read from " + file, e);
        }
    }

    @Override
    public synchronized String current() throws IOException {
        credentials.refreshIfExpired();
        if (credentials.getAccessToken() == null) {
            throw new IOException("No Google access token");
        }
        return credentials.getAccessToken().getTokenValue();
    }
}
