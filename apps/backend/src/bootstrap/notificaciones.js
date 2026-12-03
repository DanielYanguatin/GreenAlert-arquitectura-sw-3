// Composition root del cliente hacia el microservicio de Notificaciones (apps/notifications).
// Sin NOTIFICATIONS_URL el core entrega correo y push con su código local (modo heredado / rollback).
import { createInternalClient } from '../modules/integracion/adapters/outbound/http-clients.js';
import { configurarCorreoRemoto } from '../services/email.service.js';
import { configurarPushRemoto } from '../services/fcm.service.js';

if (process.env.NOTIFICATIONS_URL) {
  const client = createInternalClient({
    baseUrl: process.env.NOTIFICATIONS_URL,
    token: process.env.NOTIFICATIONS_INTERNAL_TOKEN,
    timeoutMs: Number(process.env.NOTIFICATIONS_TIMEOUT_MS) || 15000,
  });
  configurarCorreoRemoto(client);
  configurarPushRemoto(client);
}
