package org.greenalert.events.domain;

import java.time.*;
import java.util.List;

/** Puerto de la proyección de indicadores: se reconstruye por día UTC completo y se consulta por horas. */
public interface IndicatorStore {
    record Projection(String taskId, String state, int sourceEvents, String interval) { }
    Projection replace(LocalDate day, List<EnvironmentalEvent> events);
    List<IndicatorRow> indicators(Instant from, Instant to, String category, Integer severity, String zone);
}
