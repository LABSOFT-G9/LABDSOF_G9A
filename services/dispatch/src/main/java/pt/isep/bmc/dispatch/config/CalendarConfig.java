package pt.isep.bmc.dispatch.config;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import pt.isep.bmc.dispatch.adapters.out.calendar.CalendarProperties;
import pt.isep.bmc.dispatch.adapters.out.calendar.GoogleCalendarProperties;

/**
 * The calendar adapter's settings (ADR-006): the call timeout, the
 * simulator's URL, and Google Calendar's when {@code bmc.calendar.provider}
 * is {@code google} (US-13). The simulator is the default.
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties({CalendarProperties.class, GoogleCalendarProperties.class})
class CalendarConfig {
}
