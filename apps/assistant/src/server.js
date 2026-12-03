// Composition root del microservicio Asistente IA.
import { createApp } from './app.js';
import { createAsistente } from './asistente.js';
import { createProveedores } from './proveedores.js';

const port = Number(process.env.PORT) || 8090;
const asistente = createAsistente({
  proveedores: createProveedores(),
  ttlMs: Number(process.env.ASSISTANT_CACHE_TTL_MS) || 30_000,
});
const server = createApp({ asistente, token: process.env.ASSISTANT_INTERNAL_TOKEN });

server.listen(port, () => console.log(`[assistant] escuchando en el puerto ${port}`));

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
