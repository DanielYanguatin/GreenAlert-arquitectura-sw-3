import test from 'node:test';
import assert from 'node:assert/strict';
import { createRevisionCache } from '../../src/modules/zonas-riesgo/adapters/outbound/revision-cache.js';

const crear = (opciones = {}) => {
  const estado = { revision: 1, ahora: 0 };
  const cache = createRevisionCache({ pool: { execute: async () => [[{ revision: estado.revision }]] },
    clock: { now: () => estado.ahora }, ...opciones });
  return { estado, cache };
};

test('caché en memoria acierta dentro de la revisión y descarta al cambiar MySQL', async () => {
  const { estado, cache } = crear();
  const revision = await cache.getRevision();
  assert.equal(cache.get('zonas', revision), null);
  cache.set('zonas', { value: 1 }, revision);
  assert.deepEqual(cache.get('zonas', await cache.getRevision()), { value: 1 });
  estado.revision++;
  assert.equal(cache.get('zonas', await cache.getRevision()), null);
  assert.deepEqual([cache.metrics().hits, cache.metrics().misses, cache.metrics().ready], [1, 2, true]);
});

test('un cálculo iniciado antes del cambio no se sirve con la revisión nueva', async () => {
  const { estado, cache } = crear();
  const anterior = await cache.getRevision();
  estado.revision++;
  const nueva = await cache.getRevision();
  cache.set('zonas', { obsoleto: true }, anterior);
  assert.equal(cache.get('zonas', nueva), null);
});

test('caché en memoria respeta TTL, límite de entradas e invalidación explícita', async () => {
  const { estado, cache } = crear({ ttlMs: 100, maxEntries: 2 });
  const revision = await cache.getRevision();
  for (const clave of ['a', 'b', 'c']) cache.set(clave, { clave }, revision);
  assert.equal(cache.size(), 2);
  assert.equal(cache.get('a', revision), null);
  assert.deepEqual(cache.get('c', revision), { clave: 'c' });
  estado.ahora = 100;
  assert.equal(cache.get('c', revision), null);
  cache.clear();
  assert.equal(cache.size(), 0);
});

test('un fallo de MySQL al leer la revisión se propaga: nunca se responde con una copia sin verificar', async () => {
  const cache = createRevisionCache({ pool: { execute: async () => { throw new Error('caída'); } }, clock: { now: () => 0 } });
  await assert.rejects(cache.getRevision(), /caída/);
});
