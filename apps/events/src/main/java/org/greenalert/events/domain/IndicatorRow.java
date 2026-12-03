package org.greenalert.events.domain;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** Agregado horario. severity se publica como texto: forma parte del contrato heredado de indicadores. */
public record IndicatorRow(Instant hour, String category, String severity, String zone, long events, long reportsCreated) {
    private record Key(Instant hour, String category, String severity, String zone) { }

    /** Agrupa por hora UTC, categoría, severidad y zona. events cuenta hechos; reportsCreated solo REPORT_CREATED. */
    public static List<IndicatorRow> aggregate(List<EnvironmentalEvent> source) {
        var totals = new LinkedHashMap<Key, long[]>();
        for (var event : source) {
            var key = new Key(event.occurredAt().truncatedTo(ChronoUnit.HOURS), event.category(),
                event.severity() == null ? null : event.severity().toString(), event.zone());
            var counters = totals.computeIfAbsent(key, ignored -> new long[2]);
            counters[0]++;
            if (event.type() == EnvironmentalEvent.EventType.REPORT_CREATED) counters[1]++;
        }
        return totals.entrySet().stream().map(entry -> new IndicatorRow(entry.getKey().hour(), entry.getKey().category(),
            entry.getKey().severity(), entry.getKey().zone(), entry.getValue()[0], entry.getValue()[1])).toList();
    }
}
