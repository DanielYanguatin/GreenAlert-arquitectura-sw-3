import { PREDICCION_CACHE_TTL_MS } from './prediction-cache.js';

// Caché en memoria invalidada por la revisión durable de MySQL (migración 021). Los triggers la
// incrementan ante cualquier cambio de reportes, también desde otra réplica o un consumidor heredado,
// así que no se sirven datos obsoletos aunque cada proceso conserve su propia copia.
export function createRevisionCache({ pool, clock, ttlMs = PREDICCION_CACHE_TTL_MS, maxEntries = 500 }) {
  const entries = new Map();
  const metrics = { hits: 0, misses: 0, errors: 0, operations: 0, latencyMs: 0, invalidations: 0 };
  let current;
  return {
    async getRevision() {
      const [rows] = await pool.execute('SELECT revision FROM cache_generation WHERE id = 1');
      const revision = String(rows[0].revision);
      if (revision !== current) { entries.clear(); current = revision; }
      return revision;
    },
    get(name, revision) {
      metrics.operations++;
      const entry = entries.get(name);
      if (!entry || entry.revision !== revision || entry.expiresAt <= clock.now()) {
        metrics.misses++; return null;
      }
      metrics.hits++; return entry.value;
    },
    set(name, value, revision) {
      metrics.operations++;
      // Los filtros forman parte de la clave: se acota la memoria retirando la entrada más antigua.
      if (!entries.has(name) && entries.size >= maxEntries) entries.delete(entries.keys().next().value);
      entries.set(name, { value, revision, expiresAt: clock.now() + ttlMs });
      return value;
    },
    clear() { metrics.invalidations++; entries.clear(); },
    size() { return entries.size; },
    metrics() { return { ...metrics, ready: true, ttlSeconds: ttlMs / 1000, averageLatencyMs: 0, mode: 'memory' }; },
  };
}
