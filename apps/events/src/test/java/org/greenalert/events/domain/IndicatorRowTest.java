package org.greenalert.events.domain;

import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class IndicatorRowTest {
    private EnvironmentalEvent event(String time, EnvironmentalEvent.EventType type, String category, Integer severity) {
        return new EnvironmentalEvent(UUID.randomUUID(), UUID.randomUUID(), 1, type, Instant.parse(time), 0, category, severity, null);
    }
    @Test void agrupaPorHoraYDimensionesYSeparaAltasDeOtrosHechos() {
        var rows = IndicatorRow.aggregate(List.of(
            event("2026-01-15T12:00:00Z", EnvironmentalEvent.EventType.REPORT_CREATED, "agua", 3),
            event("2026-01-15T12:59:59.999Z", EnvironmentalEvent.EventType.REPORT_STATUS_CHANGED, "agua", 3),
            event("2026-01-15T13:00:00Z", EnvironmentalEvent.EventType.REPORT_CREATED, "agua", 3),
            event("2026-01-15T12:10:00Z", EnvironmentalEvent.EventType.REPORT_CREATED, null, null)));
        assertEquals(List.of(
            new IndicatorRow(Instant.parse("2026-01-15T12:00:00Z"), "agua", "3", null, 2, 1),
            new IndicatorRow(Instant.parse("2026-01-15T13:00:00Z"), "agua", "3", null, 1, 1),
            new IndicatorRow(Instant.parse("2026-01-15T12:00:00Z"), null, null, null, 1, 1)), rows);
    }
}
