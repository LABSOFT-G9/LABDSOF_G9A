package pt.isep.bmc.dispatch.domain.contractor;

import java.math.BigDecimal;

/**
 * The points a contractor earns for each criterion (US-12), each rounded to
 * one decimal. The total adds the rounded points, so what the administrator
 * reads adds up and two equal totals on screen are a tie.
 */
public record ContractorScore(BigDecimal price, BigDecimal distance, BigDecimal availability) {

    public BigDecimal total() {
        return price.add(distance).add(availability);
    }
}
