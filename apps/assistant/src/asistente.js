// Caso de uso: generar la respuesta del asistente a partir del mensaje y del contexto que envía el core.
// El servicio no accede a MySQL: el contexto (estadísticas, reportes del usuario, alertas) llega en la petición.
import { buildOfflineResponse, FAQ_GROUPS } from './motor-offline.js';

export const MAX_MESSAGE_LENGTH = 500;

export const createAsistente = ({ proveedores, ttlMs = 30_000, maxEntries = 1000, now = Date.now }) => {
  const cache = new Map();

  const getCached = (key) => {
    const entry = cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now()) { cache.delete(key); return null; }
    return entry.value;
  };

  const setCached = (key, value) => {
    if (cache.size >= maxEntries) cache.delete(cache.keys().next().value);
    cache.set(key, { value, expiresAt: now() + ttlMs });
  };

  const responder = async ({ mensaje, contexto = {}, cacheKey }) => {
    const key = typeof cacheKey === 'string' && cacheKey ? cacheKey : null;
    const cached = key ? getCached(key) : null;
    if (cached) return { ...cached, cache: true };

    const offline = buildOfflineResponse({ mensaje, contexto });
    const external = await proveedores.generar({ mensaje, contexto }).catch(() => null);
    const result = {
      ...offline,
      ...(external ? { respuesta: external.respuesta, fuente: external.fuente } : {}),
      cache: false,
    };
    if (key) setCached(key, result);
    return result;
  };

  return {
    responder,
    faqs: () => ({ grupos: FAQ_GROUPS }),
    cacheSize: () => cache.size,
  };
};
