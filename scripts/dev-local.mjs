// Ejecución local SIN Docker (Windows): abre una consola por servicio para ver sus registros.
// Cada servicio lee su propio apps/<servicio>/.env. Las bases (MySQL y MongoDB) deben estar encendidas.
// Un servicio cuyo puerto ya está ocupado no se abre de nuevo. Para detener uno: Ctrl+C en su ventana.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') throw new Error('dev:local abre ventanas de Windows; en otro sistema inicia cada servicio a mano.');
const apps = fileURLToPath(new URL('../apps/', import.meta.url));

const bases = [['MySQL', 3306], ['MongoDB', 27017]];
const servicios = [
  ['notifications', 8091, 'node --env-file=.env src/server.js'],
  ['assistant', 8092, 'node --env-file=.env src/server.js'],
  ['analytics', 8000, '.venv\\Scripts\\python -m uvicorn greenalert_analytics.main:create_app --factory --port 8000 --env-file .env'],
  ['events', 8085, 'mvn spring-boot:run'],
  ['backend', 3000, 'npm run dev'],
  ['frontend', 5173, 'npm run dev'],
];

const escucha = (port, host) => new Promise((resolve) => {
  const socket = connect({ port, host, timeout: 1500 });
  const fin = (ok) => { socket.destroy(); resolve(ok); };
  socket.on('connect', () => fin(true)).on('error', () => fin(false)).on('timeout', () => fin(false));
});
// Vite escucha solo en IPv6; los demás, en IPv4.
const ocupado = async (port) => (await Promise.all([escucha(port, '127.0.0.1'), escucha(port, '::1')])).some(Boolean);

for (const [nombre, port] of bases) {
  if (!await ocupado(port)) throw new Error(`${nombre} no responde en localhost:${port}. Enciéndelo antes de continuar.`);
  console.log(`${nombre}: encendido en localhost:${port}`);
}

for (const [app, port, comando] of servicios) {
  const cwd = path.join(apps, app);
  if (await ocupado(port)) { console.log(`${app}: el puerto ${port} ya está en uso; no se abre otra vez`); continue; }
  if (app === 'analytics' && !existsSync(path.join(cwd, '.venv'))) {
    console.log('analytics: falta instalar apps/analytics/.venv; se omite');
    continue;
  }
  spawn('cmd.exe', ['/d', '/c', `start "GreenAlert ${app} :${port}" cmd /k ${comando}`], {
    cwd, stdio: 'ignore', windowsVerbatimArguments: true,
    env: { ...process.env, ...(app === 'events' && { SPRING_CONFIG_IMPORT: 'optional:file:.env[.properties]' }) },
  });
  console.log(`${app}: abriendo consola en el puerto ${port}`);
}
console.log('\nWeb: http://localhost:5173');
