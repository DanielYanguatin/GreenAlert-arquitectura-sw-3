package org.greenalert.events.adapter;

import com.mongodb.MongoException;
import com.mongodb.client.*;
import com.mongodb.client.model.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.greenalert.events.domain.*;
import org.springframework.stereotype.Repository;

/**
 * Proyección de indicadores: un documento por día UTC con sus agregados horarios. Reemplazar un único
 * documento es atómico en MongoDB, así que nunca se observa un día a medias ni hacen falta transacciones.
 */
@Repository
public class MongoIndicatorStore implements IndicatorStore {
    static final String COLLECTION = "indicator_days";
    private static final int MAX_ROWS = 10000;
    private final MongoCollection<Document> days;
    public MongoIndicatorStore(MongoDatabase database) { days = database.getCollection(COLLECTION); }

    @Override public Projection replace(LocalDate day, List<EnvironmentalEvent> events) {
        String interval = day + "/" + day.plusDays(1);
        if (events.isEmpty()) return new Projection(null, "EMPTY", 0, interval);
        String task = "indicators-" + day + "-" + UUID.randomUUID();
        var rows = IndicatorRow.aggregate(events).stream().map(MongoIndicatorStore::encode).toList();
        try {
            days.replaceOne(Filters.eq("_id", day.toString()), new Document("_id", day.toString()).append("taskId", task)
                .append("sourceEvents", events.size()).append("projectedAt", new Date()).append("rows", rows),
                new ReplaceOptions().upsert(true));
        } catch (MongoException e) { throw new ProjectionException(task, "UNKNOWN", e); }
        return new Projection(task, "SUCCESS", events.size(), interval);
    }

    @Override public List<IndicatorRow> indicators(Instant from, Instant to, String category, Integer severity, String zone) {
        var filters = new ArrayList<Bson>();
        filters.add(Filters.gte("hour", Date.from(from)));
        filters.add(Filters.lt("hour", Date.from(to)));
        if (category != null) filters.add(Filters.eq("category", category));
        if (severity != null) filters.add(Filters.eq("severity", severity.toString()));
        if (zone != null) filters.add(Filters.eq("zone", zone));
        var rows = days.aggregate(List.of(
                // _id es la fecha ISO: acota los días por índice antes de desplegar sus agregados.
                Aggregates.match(Filters.and(Filters.gte("_id", utcDay(from)), Filters.lte("_id", utcDay(to.minusMillis(1))))),
                Aggregates.unwind("$rows"), Aggregates.replaceRoot("$rows"), Aggregates.match(Filters.and(filters)),
                Aggregates.sort(Sorts.ascending("hour", "category", "severity", "zone")), Aggregates.limit(MAX_ROWS + 1)))
            .maxTime(5, TimeUnit.SECONDS).map(MongoIndicatorStore::decode).into(new ArrayList<>());
        if (rows.size() > MAX_ROWS) throw new IllegalArgumentException("Demasiados agregados; acotar rango o filtros");
        return rows;
    }
    private static String utcDay(Instant instant) { return instant.atZone(ZoneOffset.UTC).toLocalDate().toString(); }
    static Document encode(IndicatorRow row) {
        return new Document("hour", Date.from(row.hour())).append("category", row.category()).append("severity", row.severity())
            .append("zone", row.zone()).append("events", row.events()).append("reportsCreated", row.reportsCreated());
    }
    static IndicatorRow decode(Document row) {
        return new IndicatorRow(row.getDate("hour").toInstant(), row.getString("category"), row.getString("severity"),
            row.getString("zone"), row.getLong("events"), row.getLong("reportsCreated"));
    }
}
