package pt.isep.bmc.dispatch.application.port.in;

import pt.isep.bmc.dispatch.application.command.CostRecorded;
import pt.isep.bmc.dispatch.application.command.RecordCostCommand;

/** {@code PUT /interventions/{id}/cost} (US-11): proposed by the assigned contractor, confirmed by an administrator. */
public interface RecordCostUseCase {

    CostRecorded record(RecordCostCommand command);
}
