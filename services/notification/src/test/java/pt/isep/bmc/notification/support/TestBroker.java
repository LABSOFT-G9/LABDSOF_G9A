package pt.isep.bmc.notification.support;

import com.rabbitmq.client.Channel;
import com.rabbitmq.client.GetResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.connection.CachingConnectionFactory;
import org.springframework.amqp.rabbit.connection.Connection;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.images.builder.ImageFromDockerfile;

/**
 * The deployment's broker in a container: the image built from
 * {@code infra/rabbitmq}, with its exchanges, queues, dead-letter queues, users
 * and permissions (ADR-003). The service connects as its own restricted user,
 * as in the stack, and the tests publish as the producer that owns each
 * routing key.
 */
public final class TestBroker {

    /** Throwaway passwords, only for this container. */
    public static final Map<String, String> PASSWORDS = Map.of(
            "bmc-admin", "test-admin-password",
            "issue", "test-issue-password",
            "dispatch", "test-dispatch-password",
            "notification", "test-notification-password",
            "ai-triage", "test-ai-triage-password");

    private static GenericContainer<?> shared;

    private TestBroker() {
    }

    @SuppressWarnings("resource")
    public static synchronized GenericContainer<?> shared() {
        if (shared == null) {
            // Maven runs the tests from services/notification.
            ImageFromDockerfile image = new ImageFromDockerfile("bmc-rabbitmq-it", false)
                    .withFileFromPath(".", Path.of("../../infra/rabbitmq").toAbsolutePath().normalize());
            shared = new GenericContainer<>(image)
                    .withEnv("RABBITMQ_ADMIN_PASSWORD", PASSWORDS.get("bmc-admin"))
                    .withEnv("ISSUE_BROKER_PASSWORD", PASSWORDS.get("issue"))
                    .withEnv("DISPATCH_BROKER_PASSWORD", PASSWORDS.get("dispatch"))
                    .withEnv("NOTIFICATION_BROKER_PASSWORD", PASSWORDS.get("notification"))
                    .withEnv("AI_TRIAGE_BROKER_PASSWORD", PASSWORDS.get("ai-triage"))
                    .withExposedPorts(5672)
                    .waitingFor(Wait.forLogMessage(".*Server startup complete.*", 1)
                            .withStartupTimeout(Duration.ofMinutes(2)));
            shared.start();
        }
        return shared;
    }

    public static String host() {
        return shared().getHost();
    }

    public static int port() {
        return shared().getMappedPort(5672);
    }

    /** A connection as one of the users of {@code infra/rabbitmq/definitions.json}. */
    public static CachingConnectionFactory as(String user) {
        CachingConnectionFactory factory = new CachingConnectionFactory(host(), port());
        factory.setUsername(user);
        factory.setPassword(PASSWORDS.get(user));
        // SIMPLE: the tests wait for each confirm in place (RabbitTemplate.waitForConfirmsOrDie).
        factory.setPublisherConfirmType(CachingConnectionFactory.ConfirmType.SIMPLE);
        return factory;
    }

    /** Publishes a CloudEvents message to {@code bmc.events} as {@code user}, and waits for the broker's confirm. */
    public static void publish(String user, String routingKey, String body) {
        CachingConnectionFactory factory = as(user);
        try {
            RabbitTemplate rabbit = new RabbitTemplate(factory);
            rabbit.setMandatory(true);
            MessageProperties properties = new MessageProperties();
            properties.setContentType("application/cloudevents+json");
            properties.setDeliveryMode(MessageDeliveryMode.PERSISTENT);
            rabbit.invoke(operations -> {
                operations.send("bmc.events", routingKey, new Message(body.getBytes(StandardCharsets.UTF_8),
                        properties));
                operations.waitForConfirmsOrDie(5_000);
                return null;
            });
        } finally {
            factory.destroy();
        }
    }

    /** Takes one message from {@code queue} as the administrator, or {@code null} if it is empty. */
    public static String take(String queue) {
        CachingConnectionFactory factory = as("bmc-admin");
        try (Connection connection = factory.createConnection(); Channel channel = connection.createChannel(false)) {
            GetResponse response = channel.basicGet(queue, true);
            return response == null ? null : new String(response.getBody(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        } finally {
            factory.destroy();
        }
    }

    /** Empties every queue the tests read, as the administrator. */
    public static void purge(String... queues) {
        CachingConnectionFactory factory = as("bmc-admin");
        try (Connection connection = factory.createConnection(); Channel channel = connection.createChannel(false)) {
            for (String queue : queues) {
                channel.queuePurge(queue);
            }
        } catch (Exception e) {
            throw new IllegalStateException(e);
        } finally {
            factory.destroy();
        }
    }

    /** How many messages wait in {@code queue}, ready for delivery. */
    public static long depth(String queue) {
        CachingConnectionFactory factory = as("bmc-admin");
        try (Connection connection = factory.createConnection(); Channel channel = connection.createChannel(false)) {
            return channel.messageCount(queue);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        } finally {
            factory.destroy();
        }
    }
}
