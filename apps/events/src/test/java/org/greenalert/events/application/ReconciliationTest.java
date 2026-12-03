package org.greenalert.events.application;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.*;
import org.greenalert.events.domain.*;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import static org.junit.jupiter.api.Assertions.*;

/** La proyección en MongoDB dura milisegundos: la exclusión se prueba aquí de forma determinista. */
class ReconciliationTest {
    private static final class Store implements EventStore {
        @Override public boolean save(EnvironmentalEvent event) { return true; }
        @Override public List<EnvironmentalEvent> history(UUID report, Instant from, Instant to, int limit) { return List.of(); }
        @Override public List<EnvironmentalEvent> day(LocalDate day, int limit) { return List.of(); }
        @Override public void probe() { }
    }
    @Test void reconciliacionEsExclusivaYRechazaEscriturasMientrasPublica() throws Exception {
        var started = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var indicators = new IndicatorStore() {
            @Override public Projection replace(LocalDate day, List<EnvironmentalEvent> events) {
                started.countDown();
                try { assertTrue(release.await(10, TimeUnit.SECONDS)); }
                catch (InterruptedException e) { throw new IllegalStateException(e); }
                return new Projection("t", "SUCCESS", 0, day.toString());
            }
            @Override public List<IndicatorRow> indicators(Instant from, Instant to, String category, Integer severity, String zone) { return List.of(); }
        };
        var service = new EventService(new Store(), indicators, new ThreadPoolTaskExecutor(), new SimpleMeterRegistry());
        var day = LocalDate.of(2026, 1, 15);
        var event = new EnvironmentalEvent(UUID.randomUUID(), UUID.randomUUID(), 1, EnvironmentalEvent.EventType.REPORT_CREATED,
            Instant.now().truncatedTo(ChronoUnit.MILLIS), 0, "agua", 1, null);
        var pool = Executors.newSingleThreadExecutor();
        try {
            var running = pool.submit(() -> service.reconcile(day));
            assertTrue(started.await(10, TimeUnit.SECONDS));
            assertThrows(RejectedExecutionException.class, () -> service.register(event));
            assertThrows(RejectedExecutionException.class, () -> service.reconcile(day));
            release.countDown();
            assertEquals("SUCCESS", running.get(10, TimeUnit.SECONDS).state());
            assertTrue(service.register(event).created());
        } finally { release.countDown(); pool.shutdownNow(); }
    }
}
