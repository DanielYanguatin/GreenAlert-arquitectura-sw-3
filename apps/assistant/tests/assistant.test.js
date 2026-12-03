import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createAsistente } from '../src/asistente.js';
import { createProveedores } from '../src/proveedores.js';

const TOKEN = 'a'.repeat(48);
const sinProveedores = { generar: async () => null };
const contexto = {
  global: { total_reportes: 12, municipios_activos: 3 },
  usuario: { total_reportes: 2, reportes: [] },
  alertasZona: [{ tipo_dominante: 'Incendio', nivel: 'critico', n_reportes: 4, score: 0.9 }],
};

const start = async (asistente = createAsistente({ proveedores: sinProveedores })) => {
  const server = createApp({ asistente, token: TOKEN, logger: { error() {} } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((resolve) => server.close(resolve)) };
};
const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };

test('rechaza token corto al iniciar', () => {
  assert.throws(() => createApp({ asistente: {}, token: 'corto' }));
});

test('health/live no requiere token', async (t) => {
  const app = await start();
  t.after(app.close);
  const res = await fetch(`${app.base}/health/live`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).data.estado, 'ok');
});

test('API interna exige token de servicio', async (t) => {
  const app = await start();
  t.after(app.close);
  assert.equal((await fetch(`${app.base}/internal/v1/faqs`)).status, 401);
  const wrong = await fetch(`${app.base}/internal/v1/faqs`, { headers: { Authorization: 'Bearer otro' } });
  assert.equal(wrong.status, 401);
});

test('faqs devuelve los grupos', async (t) => {
  const app = await start();
  t.after(app.close);
  const body = await (await fetch(`${app.base}/internal/v1/faqs`, { headers: auth })).json();
  assert.equal(body.status, 'success');
  assert.ok(body.data.grupos.length >= 3);
});

test('respuestas usa el contexto recibido (motor offline)', async (t) => {
  const app = await start();
  t.after(app.close);
  const res = await fetch(`${app.base}/internal/v1/respuestas`, {
    method: 'POST', headers: auth, body: JSON.stringify({ mensaje: 'cuantos reportes tengo?', contexto }),
  });
  const { data } = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.intent, 'mis_reportes');
  assert.match(data.respuesta, /Tienes 2 reporte/);
  assert.equal(data.fuente, 'offline');
  assert.equal(data.estadoAmbiental, 'alerta');
  assert.equal(data.cards.length, 1);
});

test('respuestas valida mensaje y JSON', async (t) => {
  const app = await start();
  t.after(app.close);
  const post = (body) => fetch(`${app.base}/internal/v1/respuestas`, { method: 'POST', headers: auth, body });
  assert.equal((await post(JSON.stringify({ mensaje: '' }))).status, 400);
  assert.equal((await post(JSON.stringify({ mensaje: 'x'.repeat(501) }))).status, 400);
  assert.equal((await post('{no-json')).status, 400);
  assert.equal((await post(JSON.stringify({ mensaje: 'hola', relleno: 'x'.repeat(70_000) }))).status, 413);
});

test('usa proveedor externo cuando responde y cachea por cacheKey', async () => {
  let llamadas = 0;
  const asistente = createAsistente({
    proveedores: { generar: async () => { llamadas += 1; return { respuesta: 'remota', fuente: 'groq' }; } },
  });
  const first = await asistente.responder({ mensaje: 'hola', contexto, cacheKey: 'k1' });
  const second = await asistente.responder({ mensaje: 'hola', contexto, cacheKey: 'k1' });
  assert.equal(first.fuente, 'groq');
  assert.equal(first.respuesta, 'remota');
  assert.equal(second.cache, true);
  assert.equal(llamadas, 1);
});

test('si el proveedor falla responde offline', async () => {
  const asistente = createAsistente({ proveedores: { generar: async () => { throw new Error('caido'); } } });
  const result = await asistente.responder({ mensaje: 'como creo un reporte?', contexto });
  assert.equal(result.fuente, 'offline');
  assert.equal(result.intent, 'reportes');
});

test('la caché expira según TTL y tiene tamaño acotado', async () => {
  let reloj = 0;
  const asistente = createAsistente({ proveedores: sinProveedores, ttlMs: 10, maxEntries: 2, now: () => reloj });
  await asistente.responder({ mensaje: 'a', cacheKey: 'a' });
  await asistente.responder({ mensaje: 'b', cacheKey: 'b' });
  await asistente.responder({ mensaje: 'c', cacheKey: 'c' });
  assert.equal(asistente.cacheSize(), 2);
  reloj = 100;
  assert.equal((await asistente.responder({ mensaje: 'c', cacheKey: 'c' })).cache, false);
});

test('proveedores sin claves no hacen llamadas de red', async () => {
  let llamadas = 0;
  const proveedores = createProveedores({ env: {}, fetchImpl: async () => { llamadas += 1; } });
  assert.equal(await proveedores.generar({ mensaje: 'hola', contexto: {} }), null);
  assert.equal(llamadas, 0);
});

test('Gemini envía la clave en cabecera, no en la URL', async () => {
  let captured;
  const proveedores = createProveedores({
    env: { GEMINI_API_KEY: 'secreta' },
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'hola' }] } }] }) };
    },
  });
  const result = await proveedores.generar({ mensaje: 'hola', contexto: {} });
  assert.equal(result.fuente, 'gemini');
  assert.ok(!captured.url.includes('secreta'));
  assert.equal(captured.options.headers['x-goog-api-key'], 'secreta');
});
