package org.greenalert.events.adapter;

import java.time.Instant;
import java.util.UUID;
import org.greenalert.events.domain.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class MongoMappingTest {
    @Test void eventoConservaTodosLosCamposInclusoNulos() {
        var full = new EnvironmentalEvent(UUID.randomUUID(), UUID.randomUUID(), 1, EnvironmentalEvent.EventType.REPORT_CREATED,
            Instant.parse("2026-01-15T12:00:00.123Z"), 7L, "agua", 3, "zona-1");
        var empty = new EnvironmentalEvent(UUID.randomUUID(), UUID.randomUUID(), 1, EnvironmentalEvent.EventType.ENVIRONMENTAL_OBSERVATION,
            Instant.parse("2026-01-15T12:00:00Z"), 0L, null, null, null);
        assertEquals(full, MongoEventStore.decode(MongoEventStore.encode(full)));
        assertEquals(empty, MongoEventStore.decode(MongoEventStore.encode(empty)));
    }
    @Test void indicadorConservaAgregados() {
        var row = new IndicatorRow(Instant.parse("2026-01-15T12:00:00Z"), "agua", "3", null, 5, 2);
        assertEquals(row, MongoIndicatorStore.decode(MongoIndicatorStore.encode(row)));
    }
}
