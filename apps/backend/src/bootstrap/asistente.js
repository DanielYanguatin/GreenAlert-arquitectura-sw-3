// Composition root del cliente hacia el microservicio Asistente IA (apps/assistant).
// Sin ASSISTANT_URL el chatbot sigue funcionando con el motor local (modo heredado / rollback).
import { createInternalClient } from '../modules/integracion/adapters/outbound/http-clients.js';
import { configurarAsistenteRemoto } from '../services/chatbot.service.js';

if (process.env.ASSISTANT_URL) {
  configurarAsistenteRemoto(createInternalClient({
    baseUrl: process.env.ASSISTANT_URL,
    token: process.env.ASSISTANT_INTERNAL_TOKEN,
    timeoutMs: Number(process.env.ASSISTANT_TIMEOUT_MS) || 6000,
  }));
}
