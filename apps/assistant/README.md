# Asistente IA (microservicio)

Microservicio extraído del backend principal con el patrón **Strangler Fig**. Es dueño del motor conversacional de GreenAlert: detección de intención offline, sugerencias, tarjetas de alerta, proveedores LLM opcionales (Groq y Gemini) y caché con TTL.

## Responsabilidades y límites

| Lo hace este servicio | Lo sigue haciendo el core (Express) |
|---|---|
| Generar la respuesta (offline o LLM) | Autenticación opcional del usuario (JWT/cookies) |
| Custodiar `GROQ_API_KEY` / `GEMINI_API_KEY` | Límite de 20 mensajes/min y validación de 500 caracteres |
| Caché de respuestas (TTL 30 s, máx. 1000 entradas) | Armar el contexto desde MySQL (estadísticas, reportes propios, alertas) |
| Servir las FAQ | Exponer `/api/chatbot/*` a la web y al móvil (contrato sin cambios) |

No accede a ninguna base de datos: el contexto llega en cada petición. Así no comparte esquema con el core y puede desplegarse, escalarse o caerse de forma independiente.

```text
Web / Móvil ──/api/chatbot/mensaje──▶ Core Express ──contexto MySQL──┐
                                          │                          │
                                          └─POST /internal/v1/respuestas (Bearer)──▶ Asistente IA ──▶ Groq / Gemini (opcional)
                                          └─si falla o no está configurado: motor local (mismo resultado)
```

## API interna

Todas las rutas `/internal/v1/*` exigen `Authorization: Bearer <ASSISTANT_INTERNAL_TOKEN>` (comparación en tiempo constante). Respuestas con sobre `{ status, data }`. Contrato: [openapi.yaml](openapi.yaml).

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health/live` | Liveness (sin token) |
| GET | `/internal/v1/faqs` | Grupos de preguntas frecuentes |
| POST | `/internal/v1/respuestas` | `{ mensaje, contexto, cacheKey? }` → respuesta del asistente |

## Ejecutar

```sh
npm test                                      # 11 pruebas, sin dependencias externas
ASSISTANT_INTERNAL_TOKEN=<32+ caracteres> npm start   # puerto 8090
```

En el stack integrado (`npm run infra:final:up`) el servicio `assistant` se levanta desde [compose.apps.yml](../../compose.apps.yml) y el core recibe `ASSISTANT_URL=http://assistant:8090`. **Si ya tenías `.env.integracion`, ejecuta de nuevo `npm run setup:integracion`**: añade `ASSISTANT_INTERNAL_TOKEN` sin tocar los demás valores.

## Rollback

Quitar `ASSISTANT_URL` del core devuelve el comportamiento anterior sin redeplegar la web ni el móvil. Si el servicio falla o devuelve algo inválido, el core responde con su motor local en esa misma petición.

## Deuda técnica registrada

El motor offline (`src/motor-offline.js`) está duplicado temporalmente en `apps/backend/src/services/chatbot-offline.js` para el fallback. Cuando el servicio se haya operado de forma estable, se elimina la copia del core y el fallback se reduce a una respuesta mínima.
