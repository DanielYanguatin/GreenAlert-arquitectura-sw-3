// Composition root del microservicio de Notificaciones.
import nodemailer from 'nodemailer';
import { createApp } from './app.js';
import { createCorreo, leerConfigCorreo } from './correo.js';
import { createPush, crearMessagingFirebase, leerCredencialesFirebase } from './push.js';

const port = Number(process.env.PORT) || 8091;

let correo = null;
try {
  correo = createCorreo({ config: leerConfigCorreo(), createTransport: nodemailer.createTransport });
} catch (error) {
  console.warn(`[notifications] correo deshabilitado: ${error.message}`);
}

let messaging = null;
try {
  messaging = await crearMessagingFirebase(leerCredencialesFirebase());
} catch (error) {
  console.warn(`[notifications] push deshabilitado: ${error.message}`);
}

const server = createApp({ correo, push: createPush({ messaging }), token: process.env.NOTIFICATIONS_INTERNAL_TOKEN });
server.listen(port, () => console.log(`[notifications] escuchando en el puerto ${port}`));

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
