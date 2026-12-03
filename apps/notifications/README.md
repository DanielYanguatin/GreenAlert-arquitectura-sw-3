# Notificaciones (microservicio)

Microservicio extraído del backend principal con el patrón **Strangler Fig**. Es dueño de los **canales de entrega**: correo (SMTP con nodemailer) y push (Firebase Cloud Messaging). Custodia las credenciales SMTP y Firebase.

## Responsabilidades y límites

| Lo hace este servicio | Lo sigue haciendo el core (Express) |
|---|---|
| Entregar correos (OTP, recuperación, bienvenida) | Construir las plantillas HTML y decidir cuándo enviar |
| Entregar push FCM e informar tokens inválidos | Guardar/desactivar tokens FCM en MySQL |
| Custodiar `EMAIL_*` y credenciales Firebase | Bandeja in-app (`/api/notificaciones/*`) y preferencias del usuario |

No accede a ninguna base de datos: el core envía destinatario/tokens en cada petición y desactiva los tokens que el servicio reporta como inválidos.

```text
Core Express ──POST /internal/v1/correos (Bearer)──▶ Notificaciones ──▶ SMTP
             ──POST /internal/v1/push    (Bearer)──▶ Notificaciones ──▶ FCM
             ◀── { invalidTokens } ── el core los desactiva en MySQL
             └─ si el servicio no responde: entrega local (mismo resultado)
```

## Semántica de fallos (sin correos duplicados)

| Situación | Resultado en el core |
|---|---|
| Servicio entrega | Devuelve `{ messageId }` |
| Servicio responde `entregado: false` (SMTP falló o no configurado) | Error, **sin reintento local** (evita duplicados) |
| Servicio caído o timeout | Entrega con el transporte local (comportamiento anterior) |
| Push sin Firebase configurado | `{ sent: 0, skipped: true }`, igual que antes |

## API interna

Rutas `/internal/v1/*` con `Authorization: Bearer <NOTIFICATIONS_INTERNAL_TOKEN>` (comparación en tiempo constante). Contrato: [openapi.yaml](openapi.yaml).

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health/live` | Liveness y canales habilitados (sin token) |
| POST | `/internal/v1/correos` | `{ to, subject, html }` → `{ entregado, messageId?, motivo? }` |
| POST | `/internal/v1/push` | `{ tokens[], titulo, mensaje, data? }` → `{ sent, failed, skipped, invalidTokens }` |

Límites: cuerpo 512 KiB, HTML 256 KiB, asunto 200 caracteres, 500 tokens por petición.

## Ejecutar

```sh
npm ci
npm test                       # 11 pruebas; usa EMAIL_TRANSPORT=json, sin envíos reales
npm start                      # puerto 8091; ver .env.example
```

En el stack integrado se levanta desde [compose.apps.yml](../../compose.apps.yml) y el core recibe `NOTIFICATIONS_URL=http://notifications:8091`. Si ya tenías `.env.integracion`, ejecuta de nuevo `npm run setup:integracion` para añadir `NOTIFICATIONS_INTERNAL_TOKEN`.

## Rollback

Quitar `NOTIFICATIONS_URL` del core devuelve la entrega local sin redeplegar web ni móvil.

## Deuda técnica resuelta y registrada

- **Resuelta:** `firebase-admin` ahora está declarado (antes el core lo importaba sin declararlo y push nunca funcionaba). `nodemailer` usa 10.6.1; la 8.0.11 del core tiene un aviso de severidad alta (`npm audit`).
- **Registrada:** el core conserva temporalmente su transporte local y `nodemailer 8.0.11` para el fallback. Cuando el servicio opere de forma estable, se retira esa copia (y con ella la dependencia vulnerable del core).
