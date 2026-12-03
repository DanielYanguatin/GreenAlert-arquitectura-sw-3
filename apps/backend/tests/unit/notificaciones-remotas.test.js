import test from 'node:test';
import assert from 'node:assert/strict';
import { configurarCorreoRemoto, enviarCorreo } from '../../src/services/email.service.js';
import { configurarPushRemoto, enviarPush } from '../../src/services/fcm.service.js';
import { FcmTokenModel } from '../../src/models/fcm-token.model.js';

const silenciarConsola = (t) => t.mock.method(console, 'error', () => {});

test('correo: delega al microservicio y devuelve messageId', async (t) => {
  t.after(() => configurarCorreoRemoto(null));
  const calls = [];
  configurarCorreoRemoto({ request: async (path, options) => { calls.push({ path, options }); return { entregado: true, messageId: 'm-1' }; } });

  const info = await enviarCorreo('ana@example.com', 'Asunto', '<p>x</p>');

  assert.deepEqual(info, { messageId: 'm-1' });
  assert.equal(calls[0].path, '/internal/v1/correos');
  assert.deepEqual(calls[0].options.body, { to: 'ana@example.com', subject: 'Asunto', html: '<p>x</p>' });
});

test('correo: si el servicio respondió que no entregó, falla sin reintentar localmente', async (t) => {
  t.after(() => configurarCorreoRemoto(null));
  silenciarConsola(t);
  let llamadas = 0;
  configurarCorreoRemoto({ request: async () => { llamadas += 1; return { entregado: false, motivo: 'fallo_entrega' }; } });

  await assert.rejects(enviarCorreo('ana@example.com', 'Asunto', 'x'), /fallo_entrega/);
  assert.equal(llamadas, 1);
});

test('correo: si el servicio no responde, usa el transporte local', async (t) => {
  t.after(() => configurarCorreoRemoto(null));
  configurarCorreoRemoto({ request: async () => { throw Object.assign(new Error('caido'), { statusCode: 503 }); } });
  const previo = { ...process.env };
  t.after(() => { process.env = previo; });
  Object.assign(process.env, {
    EMAIL_TRANSPORT: 'json', EMAIL_HOST: 'localhost', EMAIL_PORT: '1025',
    EMAIL_USER: 'lab', EMAIL_PASS: 'lab', EMAIL_FROM: 'no-reply@greenalert.test',
  });

  const info = await enviarCorreo('ana@example.com', 'Asunto', '<p>x</p>');
  assert.ok(info.messageId, 'el transporte json local entregó');
});

test('push: delega tokens del usuario y desactiva los inválidos que reporta el servicio', async (t) => {
  t.after(() => configurarPushRemoto(null));
  t.mock.method(FcmTokenModel, 'findActivosByUsuario', async () => ([{ token: 'tok-1' }, { token: 'tok-2' }]));
  t.mock.method(FcmTokenModel, 'desactivar', async () => true);
  const calls = [];
  configurarPushRemoto({
    request: async (path, options) => { calls.push({ path, options }); return { sent: 1, failed: 1, skipped: false, invalidTokens: ['tok-2'] }; },
  });

  const result = await enviarPush({ id_usuario: 7, titulo: 'T', mensaje: 'M', data: { tipo: 'reporte_estado' } });

  assert.deepEqual(result, { sent: 1, failed: 1, skipped: false });
  assert.equal(calls[0].path, '/internal/v1/push');
  assert.deepEqual(calls[0].options.body.tokens, ['tok-1', 'tok-2']);
  assert.equal(FcmTokenModel.desactivar.mock.callCount(), 1);
  assert.equal(FcmTokenModel.desactivar.mock.calls[0].arguments[0], 'tok-2');
});

test('push: sin tokens no llama al servicio; con servicio sin Firebase queda skipped', async (t) => {
  t.after(() => configurarPushRemoto(null));
  let llamadas = 0;
  configurarPushRemoto({ request: async () => { llamadas += 1; return { sent: 0, failed: 0, skipped: true, invalidTokens: [] }; } });

  const tokensMock = t.mock.method(FcmTokenModel, 'findActivosByUsuario', async () => []);
  assert.deepEqual(await enviarPush({ id_usuario: 7, titulo: 'T', mensaje: 'M' }), { sent: 0, skipped: true });
  assert.equal(llamadas, 0);

  tokensMock.mock.mockImplementation(async () => [{ token: 'tok-1' }]);
  assert.deepEqual(await enviarPush({ id_usuario: 7, titulo: 'T', mensaje: 'M' }), { sent: 0, skipped: true });
  assert.equal(llamadas, 1);
});

test('push: si el servicio no responde, usa el envío local (sin Firebase en test: skipped)', async (t) => {
  t.after(() => configurarPushRemoto(null));
  t.mock.method(FcmTokenModel, 'findActivosByUsuario', async () => [{ token: 'tok-1' }]);
  configurarPushRemoto({ request: async () => { throw new Error('caido'); } });

  assert.deepEqual(await enviarPush({ id_usuario: 7, titulo: 'T', mensaje: 'M' }), { sent: 0, skipped: true });
});
