package pt.isep.bmc.dispatch.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Properties;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.config.YamlPropertiesFactoryBean;
import org.springframework.core.io.ClassPathResource;
import pt.isep.bmc.dispatch.domain.event.DomainEvent;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Every event type Dispatch writes to its outbox either has a queue bound to it in
 * {@code infra/rabbitmq/definitions.json} or is listed in
 * {@code bmc.messaging.outbox.not-published-types} (EN-02-02). A type with
 * neither is returned by the broker: its routing key is parked and its events
 * stay {@code pending} until a queue is bound (EN-02-07). Each service passes on its own, so
 * only this check catches an event added by one PR and bound by another.
 */
class EventRoutingTest {

    static final String SOURCE = "dispatch";
    static final Path DEFINITIONS = Path.of("../../infra/rabbitmq/definitions.json");

    /** The class name is the CloudEvents {@code type}, as each event's {@code type()} returns it. */
    static Set<String> writtenTypes() {
        return Arrays.stream(DomainEvent.class.getPermittedSubclasses()).map(Class::getSimpleName)
                .collect(Collectors.toSet());
    }

    static Set<String> boundTypes() throws Exception {
        JsonNode definitions = JsonMapper.builder().build().readTree(Files.readString(DEFINITIONS));
        Set<String> bound = new HashSet<>();
        for (JsonNode binding : definitions.get("bindings")) {
            String key = binding.get("routing_key").asString();
            if (binding.get("source").asString().equals("bmc.events") && key.startsWith(SOURCE + ".")) {
                bound.add(key.substring(SOURCE.length() + 1));
            }
        }
        return bound;
    }

    static Set<String> notPublished() {
        YamlPropertiesFactoryBean yaml = new YamlPropertiesFactoryBean();
        yaml.setResources(new ClassPathResource("application.yaml"));
        Properties properties = yaml.getObject();
        String listed = properties == null ? "" : properties.getProperty("bmc.messaging.outbox.not-published-types", "");
        return Arrays.stream(listed.split(",")).map(String::trim).filter(type -> !type.isEmpty())
                .collect(Collectors.toSet());
    }

    @Test
    void everyEventTypeWrittenHasAQueueOrIsKeptBack() throws Exception {
        Set<String> bound = boundTypes();
        Set<String> kept = notPublished();

        List<String> unrouted = writtenTypes().stream()
                .filter(type -> !bound.contains(type) && !kept.contains(type)).sorted().toList();

        assertThat(unrouted).as("bind these in infra/rabbitmq or add them to not-published-types").isEmpty();
    }

    @Test
    void noTypeIsBothBoundAndKeptBack() throws Exception {
        Set<String> both = new HashSet<>(boundTypes());
        both.retainAll(notPublished());

        assertThat(both).as("a bound type that is kept back never reaches its consumer").isEmpty();
    }
}
