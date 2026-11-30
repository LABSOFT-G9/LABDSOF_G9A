package pt.isep.bmc.messaging.support;

import com.zaxxer.hikari.HikariDataSource;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Set;
import org.springframework.amqp.rabbit.connection.CachingConnectionFactory;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import pt.isep.bmc.messaging.MessagingMetrics;
import pt.isep.bmc.messaging.outbox.OutboxPublisher;
import pt.isep.bmc.messaging.outbox.OutboxStore;

/**
 * A publisher in a process of its own, for the test that kills it (NFR-04,
 * spike item 4). It publishes the pending rows, and when the broker has
 * confirmed one, it prints {@code CONFIRMED <id>} and stops inside the outbox
 * transaction, before the row is marked sent. The test then kills the process.
 *
 * <p>Arguments: JDBC URL, user, password, RabbitMQ host, port, user, password, exchange.
 */
public final class KilledPublisher {

    public static final String CONFIRMED = "CONFIRMED ";

    private KilledPublisher() {
    }

    public static void main(String[] args) throws Exception {
        HikariDataSource dataSource = new HikariDataSource();
        dataSource.setJdbcUrl(args[0]);
        dataSource.setUsername(args[1]);
        dataSource.setPassword(args[2]);
        CachingConnectionFactory rabbitConnections = new CachingConnectionFactory(args[3], Integer.parseInt(args[4]));
        rabbitConnections.setUsername(args[5]);
        rabbitConnections.setPassword(args[6]);
        rabbitConnections.setPublisherConfirmType(CachingConnectionFactory.ConfirmType.CORRELATED);
        rabbitConnections.setPublisherReturns(true);
        RabbitTemplate rabbit = new RabbitTemplate(rabbitConnections);
        rabbit.setMandatory(true);

        OutboxStore stopsBeforeMarking = new OutboxStore(JdbcClient.create(dataSource)) {
            @Override
            public void markSent(String id, Instant now) {
                // Confirmed by the broker; the row is still locked and not marked. Wait here to be killed.
                System.out.println(CONFIRMED + id);
                System.out.flush();
                try {
                    Thread.sleep(Duration.ofMinutes(5));
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                throw new IllegalStateException("not killed in time");
            }
        };
        new OutboxPublisher(stopsBeforeMarking, rabbit,
                new TransactionTemplate(new DataSourceTransactionManager(dataSource)), new MessagingMetrics(null),
                Clock.systemUTC(), args[7], 50, Duration.ofSeconds(10), Set.of()).publishPending();
    }
}
