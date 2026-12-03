package org.greenalert.events.adapter;

import com.mongodb.ErrorCategory;
import com.mongodb.MongoWriteException;
import com.mongodb.client.*;
import com.mongodb.client.model.*;
import java.time.*;
import java.util.*;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.greenalert.events.domain.*;
import org.springframework.stereotype.Repository;

/**
 * Registro canónico e historial en una sola colección. El índice único de _id (eventId) decide la
 * idempotencia; cada alta es un único documento, por lo que no hay proyecciones que puedan quedar a medias.
 */
@Repository
public class MongoEventStore implements EventStore {
    static final String COLLECTION = "events";
    private static final Bson ASCENDING = Sorts.ascending("occurredAt", "_id");
    private final MongoDatabase database;
    private final MongoCollection<Document> events;
    public MongoEventStore(MongoDatabase database) {
        this.database = database;
        events = database.getCollection(COLLECTION);
        // Idempotente. Si MongoDB no responde al arrancar, el proceso termina y el orquestador lo reinicia.
        events.createIndex(Indexes.ascending("reportId", "occurredAt", "_id"));
        events.createIndex(Indexes.ascending("occurredAt", "_id"));
    }
    @Override public boolean save(EnvironmentalEvent event) {
        try {
            events.insertOne(encode(event));
            return true;
        } catch (MongoWriteException e) {
            if (e.getError().getCategory() != ErrorCategory.DUPLICATE_KEY) throw e;
            var stored = events.find(Filters.eq("_id", event.eventId().toString())).first();
            if (stored == null || !decode(stored).equals(event)) throw new EventConflict();
            return false;
        }
    }
    @Override public List<EnvironmentalEvent> history(UUID report, Instant from, Instant to, int limit) {
        return read(Filters.and(Filters.eq("reportId", report.toString()), between(from, to)), limit);
    }
    @Override public List<EnvironmentalEvent> day(LocalDate day, int limit) {
        var from = day.atStartOfDay(ZoneOffset.UTC).toInstant();
        var result = read(between(from, from.plus(Duration.ofDays(1))), limit + 1);
        if (result.size() > limit) throw new IllegalArgumentException("Día supera límite de reconciliación de " + limit + " eventos");
        return result;
    }
    @Override public void probe() { database.runCommand(new Document("ping", 1)); }
    private List<EnvironmentalEvent> read(Bson filter, int limit) {
        return events.find(filter).sort(ASCENDING).limit(limit).map(MongoEventStore::decode).into(new ArrayList<>());
    }
    private static Bson between(Instant from, Instant to) {
        return Filters.and(Filters.gte("occurredAt", Date.from(from)), Filters.lt("occurredAt", Date.from(to)));
    }
    static Document encode(EnvironmentalEvent event) {
        return new Document("_id", event.eventId().toString()).append("reportId", event.reportId().toString())
            .append("schemaVersion", event.schemaVersion()).append("type", event.type().name())
            .append("occurredAt", Date.from(event.occurredAt())).append("sourceRevision", event.sourceRevision())
            .append("category", event.category()).append("severity", event.severity()).append("zone", event.zone());
    }
    static EnvironmentalEvent decode(Document row) {
        return new EnvironmentalEvent(UUID.fromString(row.getString("_id")), UUID.fromString(row.getString("reportId")),
            row.getInteger("schemaVersion"), EnvironmentalEvent.EventType.valueOf(row.getString("type")),
            row.getDate("occurredAt").toInstant(), row.getLong("sourceRevision"),
            row.getString("category"), row.getInteger("severity"), row.getString("zone"));
    }
}
