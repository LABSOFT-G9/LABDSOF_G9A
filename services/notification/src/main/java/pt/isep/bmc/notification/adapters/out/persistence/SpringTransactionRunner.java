package pt.isep.bmc.notification.adapters.out.persistence;

import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionException;
import org.springframework.transaction.support.TransactionTemplate;
import pt.isep.bmc.notification.application.error.StorageUnavailableException;
import pt.isep.bmc.notification.application.port.out.TransactionConflictException;
import pt.isep.bmc.notification.application.port.out.TransactionRunner;

/**
 * {@link TransactionRunner} over Spring's transaction manager. A deadlock or
 * lock wait timeout becomes {@link TransactionConflictException}, other
 * database failures {@link StorageUnavailableException}; everything else
 * (domain and application errors) passes through unchanged after the rollback.
 *
 * <p>Logs only exception class names: driver messages can contain values.
 */
@Component
class SpringTransactionRunner implements TransactionRunner {

    private static final Logger log = LoggerFactory.getLogger(SpringTransactionRunner.class);

    private final TransactionTemplate writes;
    private final TransactionTemplate reads;

    SpringTransactionRunner(PlatformTransactionManager transactionManager) {
        this.writes = new TransactionTemplate(transactionManager);
        // Its own transaction, also when the messaging starter's consumer already has one open for the
        // event ID: the facade retries conflicts itself, which needs a fresh transaction each time, and
        // it deduplicates by notificationId, so a commit here followed by a failed consumer commit is
        // only delivered again as a duplicate (EN-02-02).
        this.writes.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.reads = new TransactionTemplate(transactionManager);
        this.reads.setReadOnly(true);
    }

    @Override
    public <T> T inTransaction(Supplier<T> work) {
        return run(writes, work);
    }

    @Override
    public <T> T readOnly(Supplier<T> work) {
        return run(reads, work);
    }

    private static <T> T run(TransactionTemplate template, Supplier<T> work) {
        try {
            return template.execute(status -> work.get());
        } catch (PessimisticLockingFailureException e) {
            log.info("Transaction rolled back by a concurrent one: {}", rootCause(e).getClass().getName());
            throw new TransactionConflictException(e);
        } catch (DataAccessException | TransactionException e) {
            log.warn("Database operation failed: {} (root cause {})",
                    e.getClass().getName(), rootCause(e).getClass().getName());
            throw new StorageUnavailableException(e);
        }
    }

    private static Throwable rootCause(Throwable e) {
        Throwable cause = e;
        while (cause.getCause() != null && cause.getCause() != cause) {
            cause = cause.getCause();
        }
        return cause;
    }
}
