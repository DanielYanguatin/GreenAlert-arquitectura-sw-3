import pool from '../config/database.js';
import { createConsultarZonasRiesgo } from '../modules/zonas-riesgo/application/consultar-zonas-riesgo.js';
import { createMysqlReporteReader } from '../modules/zonas-riesgo/adapters/outbound/mysql-reporte-reader.js';
import { createPredictionCache } from '../modules/zonas-riesgo/adapters/outbound/prediction-cache.js';
import { createRedisCache } from '../modules/zonas-riesgo/adapters/outbound/redis-cache.js';
import { createRevisionCache } from '../modules/zonas-riesgo/adapters/outbound/revision-cache.js';
import { createGetZonasRiesgo } from '../modules/zonas-riesgo/adapters/inbound/express-controller.js';

// Único ensamblaje productivo del piloto. El pool ya existente sigue siendo
// propiedad del arranque de la aplicación; el adaptador no abre otro pool.
export const systemClock = { now: () => Date.now() };
// Orden: Redis si se configura; memoria validada contra la revisión de MySQL (requiere la migración 021);
// y, sin variables, la caché en memoria original para bases que aún no tienen esa migración.
const elegirCache = () => {
  if (process.env.REDIS_URL) return createRedisCache({ url: process.env.REDIS_URL, pool });
  if (process.env.CACHE_REVISION_ENABLED === 'true') return createRevisionCache({ pool, clock: systemClock });
  return createPredictionCache({ clock: systemClock });
};
export const prediccionCache = elegirCache();
export const consultarZonasRiesgo = createConsultarZonasRiesgo({
  reporteReader: createMysqlReporteReader({ pool }), clock: systemClock, cache: prediccionCache,
});
export const getZonasRiesgo = createGetZonasRiesgo({ consultarZonasRiesgo, clock: systemClock });
