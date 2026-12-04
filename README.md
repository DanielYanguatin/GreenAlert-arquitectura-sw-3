# GreenAlert 3.0

Plataforma de reportes ambientales para el departamento del Putumayo. La ciudadanía reporta riesgos (deslizamientos, contaminación, incendios, tala); moderadores y entidades (Bomberos, Corpoamazonia, Alcaldía) los atienden; el sistema calcula zonas de riesgo e indicadores.

Proyecto de la materia **Arquitectura de Software**. La evaluación arquitectónica (ATAM, SAAM, árbol de utilidad, riesgos, deuda técnica y refactoring) está en **[docs/evaluacion-arquitectonica.md](docs/evaluacion-arquitectonica.md)**; el índice de toda la documentación, en **[docs/README.md](docs/README.md)**.

## Arquitectura

Cinco microservicios independientes, dos motores de datos y dos clientes. El core es la única puerta de entrada (BFF) para web y móvil.

| Servicio | Carpeta | Tecnología | Datos | Puerto local |
|---|---|---|---|---|
| Core (BFF) | `apps/backend` | Node 24, Express 4 | MySQL | 3000 |
| Analytics | `apps/analytics` | Python 3.12, FastAPI | MongoDB `greenalert_analytics` | 8000 |
| Events | `apps/events` | Java 17, Spring Boot 3.5 | MongoDB `greenalert_events` | 8085 |
| Assistant (chatbot) | `apps/assistant` | Node | — | 8092 |
| Notifications (correo y push) | `apps/notifications` | Node | — | 8091 |
| Web | `apps/frontend` | React 18, Vite 5, Tailwind | — | 5173 |
| Móvil | `apps/mobile` | React Native, Expo | — | — |

El core habla con los demás servicios por HTTP interno con token. Los hechos de negocio salen por una *outbox* en MySQL hacia Events. Consulta de zonas, lectura y creación de reportes son módulos hexagonales; el resto del core sigue por capas. Diagrama y justificación: [sección 1 de la evaluación](docs/evaluacion-arquitectonica.md#1-arquitectura-evaluada).

## Requisitos

- Node.js 24 (`.nvmrc`), Python 3.12, Java 17 o superior y Maven.
- MySQL 8 en `localhost:3306` y MongoDB en `localhost:27017`, **o** Docker Desktop para levantarlos en contenedores.
- En PowerShell, usar `npm.cmd` en lugar de `npm` si la política de ejecución bloquea `npm.ps1`.

## Ejecutar sin Docker

### Primera vez

```powershell
npm run install:apps     # npm ci en cada aplicación
npm run setup            # crea .env de la raíz, backend y frontend; no sobrescribe
```

1. Para Analytics, Events, Assistant y Notifications, copiar `apps/<servicio>/.env.example` a `apps/<servicio>/.env`. Los tokens internos (`*_INTERNAL_TOKEN`, `EVENTS_SERVICE_TOKEN`) deben coincidir con los de `apps/backend/.env`.
2. Crear el entorno de Analytics:

   ```powershell
   cd apps\analytics
   py -3.12 -m venv .venv
   .venv\Scripts\pip install --require-hashes -r requirements.lock
   ```

3. Inicializar una base MySQL **vacía** con `apps/backend/DATABASE_SCHEMA_COMPLETE.sql` y configurar `DB_*` en `apps/backend/.env`.

Cada servicio lee **su propio** `apps/<servicio>/.env`. Los `.env` de la raíz (`.env`, `.env.integracion`) solo los usa Docker Compose.

### Cada vez

Encender MySQL y MongoDB. Después, una consola por servicio desde la raíz del proyecto, en este orden:

| # | Servicio | Comandos |
|---|---|---|
| 1 | Events | `cd apps\events`<br>`$env:SPRING_CONFIG_IMPORT='optional:file:.env[.properties]'`<br>`mvn spring-boot:run` |
| 2 | Analytics | `cd apps\analytics`<br>`.venv\Scripts\python -m uvicorn greenalert_analytics.main:create_app --factory --port 8000 --env-file .env` |
| 3 | Notifications | `cd apps\notifications`<br>`node --env-file=.env src/server.js` |
| 4 | Assistant | `cd apps\assistant`<br>`node --env-file=.env src/server.js` |
| 5 | Core | `cd apps\backend`<br>`npm run dev` |
| 6 | Web | `cd apps\frontend`<br>`npm run dev` |

Abrir <http://localhost:5173>. La salud del core está en <http://localhost:3000/api/health> (200 con MySQL disponible, 503 sin base).

- `npm run dev:local` abre esas seis consolas automáticamente (Windows) y omite las que ya están corriendo.
- Assistant y Notifications son opcionales: si `ASSISTANT_URL` o `NOTIFICATIONS_URL` están vacías en `apps/backend/.env`, el core usa su implementación interna (Strangler Fig).
- Sin Cloudinary, poner `EVIDENCE_STORAGE=local` en `apps/backend/.env`: las fotos de los reportes se guardan en `apps/backend/uploads/evidencias`.
- Sin Events, los hechos esperan en la outbox de MySQL y se entregan cuando el servicio vuelve.

## Datos de demostración

`apps/backend/scripts/datos-demo.mjs` crea 8 cuentas (3 ciudadanos, moderador, admin y 3 entidades) y 26 reportes en 5 municipios, con todos los estados. Los reportes pasan por el caso de uso real: validación, asignación a entidades, alertas, eventos e indicadores. Solo inserta; se niega si la base ya tiene reportes o cuentas demo. Las cuentas usan el dominio reservado `@demo.greenalert.test` y no envían correos.

Sin Docker, con el core configurado y Events encendido:

```powershell
cd apps\backend
$env:DEMO_PASSWORD = '<contraseña de 15 caracteres o más>'
node scripts/datos-demo.mjs
```

La última línea de la salida es un JSON con las cuentas creadas. Con Docker: `npm run infra:final:demo`, que guarda las credenciales en `.local/demo/` (fuera de Git).

## Ejecutar con Docker

```powershell
npm run install:apps
npm run setup:integracion    # genera .env.integracion con secretos aleatorios
npm run infra:final:config   # valida Compose sin imprimir variables
npm run infra:final:up       # MySQL, MongoDB, cinco servicios y la web
npm run infra:final:demo     # opcional: datos de demostración
```

Abrir <https://localhost:8443> (certificado autofirmado). `npm run infra:final:down` detiene todo y conserva los volúmenes. El rol admin exige TOTP. Manual completo, migraciones y MFA: [integración final](docs/integracion-final.md).

## Calidad

### Análisis estático de seguridad

Cada servicio tiene un analizador que detecta patrones vulnerables; la CI ([ci.yml](.github/workflows/ci.yml)) falla ante cualquier hallazgo.

| Servicio | Herramienta | Comando |
|---|---|---|
| Core, Assistant, Notifications y scripts | ESLint + `eslint-plugin-security` ([eslint.config.js](eslint.config.js)) | `npm run lint:node` |
| Web | ESLint + `eslint-plugin-security` + reglas XSS de React | `npm run lint:frontend` |
| Analytics | Ruff con reglas Bandit `S` ([ruff.toml](apps/analytics/ruff.toml)) | `npm run lint:python` (requiere `pip install -r apps/analytics/requirements-dev.txt`) |
| Events | SpotBugs + FindSecBugs ([exclusiones justificadas](apps/events/spotbugs-exclude.xml)) | `npm run lint:java` |

`npm run lint` ejecuta los dos de JavaScript; `npm run lint:all`, los cuatro. Las excepciones se justifican en la misma línea (`eslint-disable-next-line ... -- motivo`).

### Pruebas

| Comando | Qué comprueba |
|---|---|
| `npm run build` | Sintaxis del core y bundle de la web |
| `npm test` | Unitarias del core (`node:test`), web (Vitest), Assistant y Notifications |
| `npm run test:smoke` | HTTP y proxy reales, sin persistencia |
| `npm run test:mysql:docker` | Suite de integración contra un MySQL 8.4 temporal |
| `npm run test:reportes:lectura` / `test:reportes:creacion` | 33 y 38 contratos capturados antes de los refactors hexagonales |
| `npm run test:stack` | Stack Compose completo y aislado |

Los runners de MySQL crean su propia instancia y base; nunca tocan la base configurada en tu `.env`. Resultados y límites: [verificación final](docs/verificacion-final.md) y [validación de MySQL](docs/validacion-mysql.md).

## Precauciones

- `DATABASE_SCHEMA_COMPLETE.sql` solo inicializa una base **nueva**: contiene semillas y procedimientos, no es idempotente. Las migraciones de `apps/backend/migrations` no se ejecutan solas; revisar cuáles están aplicadas antes de usarlas sobre una base existente.
- El cliente web usa `baseURL: '/api'` y el core se configura con `API_PREFIX=/api`. Sin esa variable el core monta las rutas sin prefijo. No quitar el prefijo en un solo extremo.
- No versionar `.env`, credenciales, `uploads/` ni volcados de datos.

## Estructura del repositorio

```text
├── apps/
│   ├── backend/        # Core: API, módulos hexagonales, migraciones y pruebas
│   ├── frontend/       # Web React
│   ├── analytics/      # FastAPI: cálculo de riesgo
│   ├── events/         # Spring: historial de eventos e indicadores
│   ├── assistant/      # Chatbot (extraído con Strangler Fig)
│   ├── notifications/  # Correo y push (extraído con Strangler Fig)
│   └── mobile/         # React Native y compilación Android local
├── docs/               # Documentación (índice en docs/README.md)
├── scripts/            # Ejecución, configuración, validadores e inventarios
├── infra/              # Guía de infraestructura
├── compose.datos.yml   # MySQL y MongoDB
├── compose.apps.yml    # Cinco servicios y web con Nginx
└── docker-compose.yml  # Stack anterior (MySQL, core y web), conservado
```

Cada aplicación tiene su instalación y su lockfile; no hay workspaces compartidos, para conservar las resoluciones de dependencias de cada una.

## Historial

Este repositorio parte de un primer commit con el estado consolidado del proyecto. El historial completo (aprox. 385 commits de backend, frontend e integración) está en el repositorio anterior del equipo, `Akczul/Green-Alert-3.0`. La [procedencia](docs/procedencia.md) documenta cómo se unieron los repositorios originales.
