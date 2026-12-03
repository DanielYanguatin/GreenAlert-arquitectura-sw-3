import test from 'node:test';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import { createApp } from '../src/app.js';
import { createCorreo, leerConfigCorreo } from '../src/correo.js';
import { createPush, leerCredencialesFirebase } from '../src/push.js';

const TOKEN = 'n'.repeat(48);
const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
const emailEnv = {
  EMAIL_TRANSPORT: 'json', EMAIL_HOST: 'localhost', EMAIL_PORT: '1025',
  EMAIL_USER: 'lab', EMAIL_PASS: 'lab', EMAIL_FROM: 'no-reply@greenalert.test',
};
const correoJson = () => createCorreo({ config: leerConfigCorreo(emailEnv), createTransport: nodemailer.createTransport });
const pushOff = createPush({ messaging: null });

const start = async ({ correo = correoJson(), push = pushOff } = {}) => {
  const server = createApp({ correo, push, token: TOKEN, logger: { error() {} } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) => fetch(`${base}${path}`, { method: 'POST', headers: auth, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { base, post, close: () => new Promise((resolve) => server.close(resolve)) };
};

test('rechaza token corto al iniciar', () => {
  assert.throws(() => createApp({ correo: null, push: pushOff, token: 'corto' }));
});

test('health/live informa canales sin requerir token', async (t) => {
  const app = await start();
  t.after(app.close);
  const { data } = await (await fetch(`${app.base}/health/live`)).json();
  assert.deepEqual(data, { estado: 'ok', correo: true, push: false });
});

test('API interna exige token de servicio', async (t) => {
  const app = await start();
  t.after(app.close);
  const res = await fetch(`${app.base}/internal/v1/correos`, { method: 'POST', body: '{}' });
  assert.equal(res.status, 401);
});

test('envía correo con transporte json (sin envío real)', async (t) => {
  const app = await start();
  t.after(app.close);
  const res = await app.post('/internal/v1/correos', { to: 'ana@example.com', subject: 'Hola', html: '<p>Hola</p>' });
  const { data } = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.entregado, true);
  assert.ok(data.messageId);
});

test('valida destinatario, asunto, html y JSON', async (t) => {
  const app = await start();
  t.after(app.close);
  assert.equal((await app.post('/internal/v1/correos', { to: 'no-es-correo', subject: 'x', html: 'x' })).status, 400);
  assert.equal((await app.post('/internal/v1/correos', { to: 'a@b.co', subject: '', html: 'x' })).status, 400);
  assert.equal((await app.post('/internal/v1/correos', { to: 'a@b.co', subject: 'x', html: '' })).status, 400);
  assert.equal((await app.post('/internal/v1/correos', '{mal')).status, 400);
  assert.equal((await app.post('/internal/v1/correos', { to: 'a@b.co', subject: 'x', html: 'x'.repeat(600_000) })).status, 413);
});

test('fallo SMTP responde entregado:false (el core no reintenta)', async (t) => {
  const app = await start({ correo: { enviar: async () => { throw new Error('smtp caído'); } } });
  t.after(app.close);
  const { data } = await (await app.post('/internal/v1/correos', { to: 'a@b.co', subject: 'x', html: 'x' })).json();
  assert.deepEqual(data, { entregado: false, motivo: 'fallo_entrega' });
});

test('sin configuración de correo responde entregado:false', async (t) => {
  const app = await start({ correo: null });
  t.after(app.close);
  const { data } = await (await app.post('/internal/v1/correos', { to: 'a@b.co', subject: 'x', html: 'x' })).json();
  assert.equal(data.motivo, 'correo_no_configurado');
});

test('push sin Firebase queda skipped', async (t) => {
  const app = await start();
  t.after(app.close);
  const { data } = await (await app.post('/internal/v1/push', { tokens: ['t'.repeat(30)], titulo: 'T', mensaje: 'M' })).json();
  assert.deepEqual(data, { sent: 0, failed: 0, skipped: true, invalidTokens: [] });
});

test('push entrega, normaliza data y reporta tokens inválidos', async (t) => {
  const enviados = [];
  const messaging = {
    send: async (message) => {
      if (message.token === 'malo-'.padEnd(30, 'x')) {
        throw Object.assign(new Error('invalido'), { code: 'messaging/registration-token-not-registered' });
      }
      enviados.push(message);
    },
  };
  const app = await start({ push: createPush({ messaging }) });
  t.after(app.close);
  const res = await app.post('/internal/v1/push', {
    tokens: ['bueno-'.padEnd(30, 'x'), 'malo-'.padEnd(30, 'x')],
    titulo: 'Cambio de estado', mensaje: 'Tu reporte fue verificado',
    data: { tipo: 'reporte_estado', id: 5, vacio: null },
  });
  const { data } = await res.json();
  assert.equal(data.sent, 1);
  assert.equal(data.failed, 1);
  assert.deepEqual(data.invalidTokens, ['malo-'.padEnd(30, 'x')]);
  assert.deepEqual(enviados[0].data, { tipo: 'reporte_estado', id: '5' });
  assert.equal(enviados[0].notification.title, 'Cambio de estado');
});

test('push valida tokens y payload', async (t) => {
  const app = await start();
  t.after(app.close);
  assert.equal((await app.post('/internal/v1/push', { tokens: 'x', titulo: 'T', mensaje: 'M' })).status, 400);
  assert.equal((await app.post('/internal/v1/push', { tokens: ['con espacio'], titulo: 'T', mensaje: 'M' })).status, 400);
  assert.equal((await app.post('/internal/v1/push', { tokens: [], titulo: 'T', mensaje: 'M', data: [] })).status, 400);
});

test('configuración: correo exige EMAIL_*, Firebase es opcional', () => {
  assert.throws(() => leerConfigCorreo({}), /EMAIL_HOST/);
  assert.throws(() => leerConfigCorreo({ ...emailEnv, EMAIL_FROM: 'malo' }), /EMAIL_FROM/);
  assert.equal(leerCredencialesFirebase({}), null);
  assert.equal(leerCredencialesFirebase({ FIREBASE_SERVICE_ACCOUNT_JSON: '{no' }), null);
  assert.equal(leerCredencialesFirebase({
    FIREBASE_PROJECT_ID: 'p', FIREBASE_CLIENT_EMAIL: 'c@p.iam', FIREBASE_PRIVATE_KEY: 'a\\nb',
  }).privateKey, 'a\nb');
});
