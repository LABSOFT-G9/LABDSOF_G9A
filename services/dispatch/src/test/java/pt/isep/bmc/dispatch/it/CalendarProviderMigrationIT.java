package pt.isep.bmc.dispatch.it;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.Map;
import java.util.TreeMap;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.testcontainers.mysql.MySQLContainer;
import pt.isep.bmc.dispatch.support.TestDatabase;

/** US-13: migration V8 on a database that already holds bookings, as dev does. */
class CalendarProviderMigrationIT {

    static Flyway flyway(MySQLContainer database, String target) {
        return Flyway.configure()
                .dataSource(database.getJdbcUrl(), database.getUsername(), database.getPassword())
                .target(target).load();
    }

    static void booking(Statement sql, int n, String state, String externalRef, String action) throws Exception {
        String id = "0199f2a0-0000-7000-8000-00000000000" + n;
        sql.executeUpdate("INSERT INTO bookings (id, intervention_id, contractor_ref, building_code, summary,"
                + " window_start, window_end, state, external_ref, pending_action, attempts, next_attempt_at, version,"
                + " created_at, updated_at) VALUES ('" + id + "', '" + id + "', 'SIM-CTR-001', 'b', 'Plumbing"
                + " intervention', '2099-11-05 09:00:00', '2099-11-05 12:00:00', '" + state + "', " + externalRef + ", "
                + action + ", 0, " + (action.equals("NULL") ? "NULL" : "'2026-12-20 10:00:00'")
                + ", 7, '2026-12-20 10:00:00', '2026-12-20 10:00:00')");
    }

    @Test
    void bookingsSavedBeforeTheMigrationBelongToTheSimulatorAndAreOtherwiseUnchanged() throws Exception {
        try (MySQLContainer database = TestDatabase.newContainer()) {
            database.start();
            flyway(database, "7").migrate();
            try (Connection connection = DriverManager.getConnection(
                    database.getJdbcUrl(), database.getUsername(), database.getPassword());
                    Statement sql = connection.createStatement()) {
                // Only the bookings matter here, not the interventions behind them.
                sql.execute("SET foreign_key_checks = 0");
                booking(sql, 1, "requested", "NULL", "'create'");
                booking(sql, 2, "confirmed", "'SIM-BK-1'", "'verify'");
                booking(sql, 3, "cancelled", "'SIM-BK-2'", "NULL");

                flyway(database, "8").migrate();

                Map<String, String> rows = new TreeMap<>();
                try (ResultSet rs = sql.executeQuery("SELECT state, calendar_provider, external_ref, pending_action,"
                        + " version FROM bookings")) {
                    while (rs.next()) {
                        rows.put(rs.getString(1), rs.getString(2) + " " + rs.getString(3) + " " + rs.getString(4) + " "
                                + rs.getLong(5));
                    }
                }
                assertThat(rows).isEqualTo(Map.of(
                        "requested", "simulator null create 7",
                        "confirmed", "simulator SIM-BK-1 verify 7",
                        "cancelled", "simulator SIM-BK-2 null 7"));
            }
        }
    }
}
