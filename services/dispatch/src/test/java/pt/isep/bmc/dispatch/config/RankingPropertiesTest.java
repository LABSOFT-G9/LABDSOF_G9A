package pt.isep.bmc.dispatch.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import pt.isep.bmc.dispatch.domain.contractor.RankingPolicy;

/** US-12: {@code application.yml} holds the documented policy, and an invalid one stops the start. */
class RankingPropertiesTest {

    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties(RankingProperties.class)
    static class Config {
        @Bean
        RankingPolicy policy(RankingProperties properties) {
            return properties.policy();
        }
    }

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withInitializer(new ConfigDataApplicationContextInitializer())
            .withUserConfiguration(Config.class);

    @Test
    void theDocumentedPolicyIsTheOneConfigured() {
        runner.run(context -> assertThat(context.getBean(RankingPolicy.class)).isEqualTo(new RankingPolicy(
                50, 30, 20, new BigDecimal("150"), new BigDecimal("30"), Duration.ofDays(7))));
    }

    @Test
    void invalidValuesStopTheStartInsteadOfChangingTheRankingSilently() {
        for (String invalid : new String[] {
            "price-weight=60", "distance-weight=-30", "price-scale-eur=0", "availability-max-age=PT0S", "price-weight=x"}) {
            runner.withPropertyValues("bmc.ranking." + invalid)
                    .run(context -> assertThat(context).as(invalid).hasFailed());
        }
    }
}
