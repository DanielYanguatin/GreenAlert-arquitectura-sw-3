// Adaptador HTTP del microservicio Asistente IA (node:http, sin dependencias de terceros).
// API interna: solo el core la consume, autenticado con token de servicio (Bearer).
import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { MAX_MESSAGE_LENGTH } from './asistente.js';

const MAX_BODY_BYTES = 64 * 1024;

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

export const createApp = ({ asistente, token, logger = console }) => {
  if (!token || token.length < 32) throw new Error('ASSISTANT_INTERNAL_TOKEN debe tener al menos 32 caracteres');

  return createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://assistant');
    try {
      if (req.method === 'GET' && pathname === '/health/live') return ok(res, { estado: 'ok' });
      if (!pathname.startsWith('/internal/v1/')) return fail(res, 404, 'Ruta no encontrada.');
      if (!tokenValido(req.headers.authorization, token)) return fail(res, 401, 'No autorizado.');

      if (req.method === 'GET' && pathname === '/internal/v1/faqs') return ok(res, asistente.faqs());

      if (req.method === 'POST' && pathname === '/internal/v1/respuestas') {
        const body = await readJson(req);
        const mensaje = typeof body.mensaje === 'string' ? body.mensaje.trim() : '';
        if (!mensaje || mensaje.length > MAX_MESSAGE_LENGTH) return fail(res, 400, 'Mensaje inválido.');
        const contexto = body.contexto && typeof body.contexto === 'object' ? body.contexto : {};
        return ok(res, await asistente.responder({ mensaje, contexto, cacheKey: body.cacheKey }));
      }
      return fail(res, 404, 'Ruta no encontrada.');
    } catch (error) {
      if (error.status) return fail(res, error.status, 'Solicitud inválida.');
      logger.error?.('[assistant] error interno', error.message);
      return fail(res, 500, 'Error interno.');
    }
  });
};
