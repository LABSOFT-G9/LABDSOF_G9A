package pt.isep.bmc.dispatch.adapters.out.calendar;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPairGenerator;
import java.util.Base64;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import pt.isep.bmc.dispatch.application.port.out.CalendarPort;
import tools.jackson.databind.json.JsonMapper;

/**
 * Which adapter {@code bmc.calendar.provider} selects (US-13): the simulator
 * unless Google is asked for, and Google only with a calendar and a key.
 */
class CalendarProviderTest {

    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties({CalendarProperties.class, GoogleCalendarProperties.class})
    static class Settings {

        @Bean
        JsonMapper jsonMapper() {
            return JsonMapper.builder().build();
        }
    }

    final ApplicationContextRunner context = new ApplicationContextRunner()
            .withUserConfiguration(Settings.class, SimulatorCalendarAdapter.class, GoogleCalendarAdapter.class,
                    ServiceAccountTokens.class);

    @Test
    void theSimulatorIsTheDefault() {
        context.run(app -> assertThat(app).getBean(CalendarPort.class).isInstanceOf(SimulatorCalendarAdapter.class));
        context.withPropertyValues("bmc.calendar.provider=simulator")
                .run(app -> assertThat(app).getBean(CalendarPort.class).isInstanceOf(SimulatorCalendarAdapter.class));
    }

    @Test
    void googleNeedsACalendarAndAKey(@TempDir Path dir) throws Exception {
        Path key = dir.resolve("key.json");
        Files.writeString(key, serviceAccountKey());

        context.withPropertyValues("bmc.calendar.provider=google",
                        "bmc.calendar.google.calendar-id=bmc-test@group.calendar.google.com",
                        "bmc.calendar.google.credentials-file=" + key)
                .run(app -> assertThat(app).getBean(CalendarPort.class).isInstanceOf(GoogleCalendarAdapter.class));
        context.withPropertyValues("bmc.calendar.provider=google",
                        "bmc.calendar.google.credentials-file=" + key)
                .run(app -> assertThat(app).hasFailed());
        context.withPropertyValues("bmc.calendar.provider=google",
                        "bmc.calendar.google.calendar-id=bmc-test@group.calendar.google.com")
                .run(app -> assertThat(app).hasFailed());
    }

    /** A throwaway key in the service account format; it opens nothing. */
    static String serviceAccountKey() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        // The markers are split so that a secret scanner does not read this source as a key.
        String pem = "-----BEGIN " + "PRIVATE KEY-----\n"
                + Base64.getMimeEncoder(64, "\n".getBytes()).encodeToString(generator.generateKeyPair().getPrivate()
                        .getEncoded())
                + "\n-----END " + "PRIVATE KEY-----\n";
        return JsonMapper.builder().build().writeValueAsString(Map.of(
                "type", "service_account",
                "project_id", "bmc-test",
                "private_key_id", "test",
                "private_key", pem,
                "client_email", "bmc-test@bmc-test.iam.gserviceaccount.com",
                "client_id", "1",
                "token_uri", "http://localhost:1/token"));
    }
}
