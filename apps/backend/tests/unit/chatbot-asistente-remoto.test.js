import test from 'node:test';
import assert from 'node:assert/strict';
import { ReporteModel } from '../../src/models/reporte.model.js';
import {
  clearChatbotCache,
  configurarAsistenteRemoto,
  generarRespuestaChatbot,
  obtenerFaqsRemotas,
} from '../../src/services/chatbot.service.js';

const mockContext = (t) => {
  t.mock.method(ReporteModel, 'getStats', async () => ({ total_reportes: 7, municipios_activos: 2 }));
  t.mock.method(ReporteModel, 'findByUsuario', async () => []);
  t.mock.method(ReporteModel, 'countByUsuario', async () => 0);
  t.mock.method(ReporteModel, 'findParaPrediccion', async () => []);
};

const reset = () => {
  configurarAsistenteRemoto(null);
  clearChatbotCache();
};

test('delega al microservicio y le envía el contexto armado por el core', async (t) => {
  t.after(reset);
  mockContext(t);
  const calls = [];
  configurarAsistenteRemoto({
    request: async (path, options) => {
      calls.push({ path, options });
      return { respuesta: 'desde assistant', intent: 'reportes', fuente: 'offline', sugerencias: [], cards: [], estadoAmbiental: 'optimo' };
    },
  });

  const result = await generarRespuestaChatbot({ mensaje: 'como creo un reporte?', sessionId: 's1' });

  assert.equal(result.respuesta, 'desde assistant');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/internal/v1/respuestas');
  assert.equal(calls[0].options.body.mensaje, 'como creo un reporte?');
  assert.equal(calls[0].options.body.contexto.global.total_reportes, 7);
  assert.equal(typeof calls[0].options.body.cacheKey, 'string');
});

test('si el microservicio falla, responde el motor local (sin cambio funcional)', async (t) => {
  t.after(reset);
  mockContext(t);
  configurarAsistenteRemoto({ request: async () => { throw Object.assign(new Error('caido'), { statusCode: 503 }); } });

  const result = await generarRespuestaChatbot({ mensaje: 'como creo un reporte?', sessionId: 's2' });

  assert.equal(result.intent, 'reportes');
  assert.equal(result.fuente, 'offline');
  assert.match(result.respuesta, /Nuevo reporte/);
});

test('respuesta remota malformada usa el motor local', async (t) => {
  t.after(reset);
  mockContext(t);
  configurarAsistenteRemoto({ request: async () => ({ otra: 'cosa' }) });

  const result = await generarRespuestaChatbot({ mensaje: 'recuperar password', sessionId: 's3' });
  assert.equal(result.intent, 'recuperacion');
});

test('faqs remotas: null sin servicio o con error, grupos si responde', async (t) => {
  t.after(reset);
  assert.equal(await obtenerFaqsRemotas(), null);
  configurarAsistenteRemoto({ request: async () => { throw new Error('caido'); } });
  assert.equal(await obtenerFaqsRemotas(), null);
  configurarAsistenteRemoto({ request: async () => ({ grupos: [{ titulo: 'X', items: [] }] }) });
  assert.deepEqual(await obtenerFaqsRemotas(), [{ titulo: 'X', items: [] }]);
});
