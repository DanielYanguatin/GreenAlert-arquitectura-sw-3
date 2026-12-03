// Adaptador HTTP del microservicio de Notificaciones (node:http). API interna: solo la consume el core,
// autenticado con token de servicio (Bearer). No se expone por Nginx.
import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { esCorreoValido } from './correo.js';

const MAX_BODY_BYTES = 512 * 1024;
const MAX_HTML_BYTES = 256 * 1024;
const MAX_SUBJECT = 200;
const MAX_TOKENS = 500;
const MAX_TOKEN_LENGTH = 4096;

const send = (res, status, payload) => {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  });
  res.end(body);
};
const ok = (res, data) => send(res, 200, { status: 'success', data });
const fail = (res, status, message) => send(res, status, { status: 'error', message });

const digest = (value) => createHash('sha256').update(String(value)).digest();
const tokenValido = (header, expected) => {
  const match = /^Bearer (.+)$/.exec(header || '');
  return Boolean(match) && timingSafeEqual(digest(match[1]), digest(expected));
};

const readJson = (req) => new Promise((resolve, reject) => {
  let size = 0;
  let tooLarge = false;
  const chunks = [];
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) { tooLarge = true; chunks.length = 0; return; }
    if (!tooLarge) chunks.push(chunk);
  });
  req.on('end', () => {
    if (tooLarge) { reject(Object.assign(new Error('too large'), { status: 413 })); return; }
    try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
    catch { reject(Object.assign(new Error('invalid json'), { status: 400 })); }
  });
  req.on('error', reject);
});

const validarCorreo = ({ to, subject, html }) => (
  esCorreoValido(to)
  && typeof subject === 'string' && subject.trim() && subject.length <= MAX_SUBJECT
  && typeof html === 'string' && html && Buffer.byteLength(html) <= MAX_HTML_BYTES
);

const validarPush = ({ tokens, titulo, mensaje, data }) => (
  Array.isArray(tokens) && tokens.length <= MAX_TOKENS
  && tokens.every((t) => typeof t === 'string' && t && t.length <= MAX_TOKEN_LENGTH && !/\s/.test(t))
  && typeof titulo === 'string' && typeof mensaje === 'string'
  && (data === undefined || (data && typeof data === 'object' && !Array.isArray(data)))
);

export const createApp = ({ correo, push, token, logger = console }) => {
  if (!token || token.length < 32) throw new Error('NOTIFICATIONS_INTERNAL_TOKEN debe tener al menos 32 caracteres');

  return createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://notifications');
    try {
      if (req.method === 'GET' && pathname === '/health/live') {
        return ok(res, { estado: 'ok', correo: Boolean(correo), push: push.habilitado() });
      }
      if (!pathname.startsWith('/internal/v1/')) return fail(res, 404, 'Ruta no encontrada.');
      if (!tokenValido(req.headers.authorization, token)) return fail(res, 401, 'No autorizado.');

      if (req.method === 'POST' && pathname === '/internal/v1/correos') {
        const body = await readJson(req);
        if (!validarCorreo(body)) return fail(res, 400, 'Correo inválido.');
        if (!correo) return ok(res, { entregado: false, motivo: 'correo_no_configurado' });
        try {
          const { messageId } = await correo.enviar(body);
          return ok(res, { entregado: true, messageId });
        } catch (error) {
          // El servicio respondió: la entrega falló. El core no debe reintentar por su cuenta.
          logger.error?.('[notifications] fallo SMTP', error.message);
          return ok(res, { entregado: false, motivo: 'fallo_entrega' });
        }
      }

      if (req.method === 'POST' && pathname === '/internal/v1/push') {
        const body = await readJson(req);
        if (!validarPush(body)) return fail(res, 400, 'Push inválido.');
        return ok(res, await push.enviar(body));
      }
      return fail(res, 404, 'Ruta no encontrada.');
    } catch (error) {
      if (error.status) return fail(res, error.status, 'Solicitud inválida.');
      logger.error?.('[notifications] error interno', error.message);
      return fail(res, 500, 'Error interno.');
    }
  });
};
