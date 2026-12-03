# GreenAlert Events: Java y MongoDB

Servicio interno independiente, Java 17 + Spring Boot 3.5.8. No sustituye Express ni su autoridad sobre reportes/usuarios; solo acepta eventos ambientales inmutables, consulta historial y publica indicadores derivados. Toda esta entrega está bajo `apps/events`; no requiere cambios en frontend, backend principal, lockfiles npm ni Compose global. La carpeta [evidence](evidence/validacion.md) es histórica: corresponde a la versión con Cassandra y Druid.

## Arquitectura y límites

Estructura modular pequeña: `api` controla HTTP, validación y autenticación; `application/EventService` coordina concurrencia y reconciliación; `domain` define el evento, los agregados y los puertos `EventStore` e `IndicatorStore`; `adapter` los implementa con MongoDB; `config` ensambla Spring.

```mermaid
flowchart LR
  Express[Core Express: outbox y consultas] -->|Bearer de servicio + correlación| API[Spring MVC /api/v1]
  API --> APP[EventService y ejecutor acotado]
  APP --> EV[(MongoDB events: registro canónico e historial)]
  APP -->|snapshot diario, reemplazo atómico| IND[(MongoDB indicator_days: agregados por hora)]
```

El lock de lectura/escritura de Spring protege la instantánea respecto de escrituras dentro de una única réplica. **No escalar Events a varias réplicas** sin coordinación distribuida de la reconciliación.

## Inicio y variables

Requisitos: Docker Engine/Compose v2, conexión inicial a Docker Hub/Maven Central y presupuesto de memoria indicado en evidencia. Para compilar fuera de Docker: JDK 17 y Maven >=3.6.3. Python >=3.10, solo biblioteca estándar, ejecuta la suite real. No se usan MySQL80, `.env` del principal ni motores externos.

Desde `apps/events`, copiar `.env.example` a `.env` y rellenar cuatro secretos aleatorios distintos. No versionar `.env` ni mostrar `docker compose config` completo: usar `config --quiet`. Las dos claves de API deben tener 32+ caracteres y ser diferentes. `infra/mongo-init.js` crea el usuario `events`, limitado a `greenalert_events`, solo en un volumen nuevo.

```powershell
docker network create greenalert-events-net
docker compose --env-file .env -p greenalert-events -f compose.datos.yml -f compose.apps.yml config --quiet
docker compose --env-file .env -p greenalert-events -f compose.datos.yml -f compose.apps.yml up -d --build
docker compose --env-file .env -p greenalert-events -f compose.datos.yml -f compose.apps.yml ps
```

Por defecto solo se publica `127.0.0.1:18080`; MongoDB no publica puertos. `/actuator/health/liveness` es público sin detalles; readiness autentica y consulta MongoDB. Si MongoDB está ausente al arrancar, Spring termina y el orquestador lo reinicia. Las reconexiones tras una caída posterior son del driver.

| Variable | Finalidad / valor por defecto |
| --- | --- |
| `EVENTS_SERVICE_TOKEN` | Bearer exclusivo de Express; obligatorio, >=32 caracteres |
| `EVENTS_RECONCILE_TOKEN` | Bearer exclusivo del operador de proyección; obligatorio, distinto |
| `MONGO_ROOT_PASSWORD`, `EVENTS_MONGO_PASSWORD` | Credenciales del contenedor MongoDB: administrador y usuario limitado de Events |
| `EVENTS_MONGO_URI` | URI con nombre de base obligatorio. Por defecto, el contenedor `mongo`; admite `mongodb+srv://` |
| `EVENTS_NETWORK` | Nombre de red externa nueva, creada antes de Compose |
| `EVENTS_PORT`, `PORT` | Puerto host 18080 / escucha Java 8080 |
| `EVENTS_WORKERS`, `EVENTS_QUEUE_CAPACITY` | 4 hilos (1..16), 128 en cola (1..512) |

Para ejecutar solo Java contra un MongoDB indicado explícitamente en `EVENTS_MONGO_URI`: `mvn.cmd test` y `mvn.cmd spring-boot:run`. Los índices se crean al arrancar, de forma idempotente.

## Contratos internos

OpenAPI generado en `/v3/api-docs`, interfaz `/docs` (ambos protegidos). La copia de `evidence/openapi.json` es de la versión anterior; rutas y formatos se conservan. En navegador, acceder mediante un proxy interno que añada Bearer; no se introduce token en URLs ni se sirve documentación pública. `X-Correlation-ID` es opcional (ASCII `[a-zA-Z0-9_.-]`, 1..64), se devuelve en todas las respuestas autenticadas; si falta se genera UUID. La correlación de entrega no forma parte del contenido inmutable del evento.

| Método / endpoint | Credencial | Resultado |
| --- | --- | --- |
| `POST /api/v1/events` | Servicio | 201 nuevo, 200 mismo evento reintentado, 409 contenido distinto bajo el mismo ID |
| `POST /api/v1/events/batches?mode=concurrent` | Servicio | 200 receipts, máximo 64 eventos; `mode=sequential` permite medir el mismo trabajo |
| `GET /api/v1/reports/{reportId}/events?from=...&to=...&limit=100` | Servicio | Historial ascendente, rangos UTC semiabiertos, máximo 366 días y 500 resultados |
| `POST /api/v1/reconciliation/{YYYY-MM-DD}` | Operador | Reemplaza el día y devuelve taskId, estado, intervalo y cantidad fuente |
| `GET /api/v1/indicators?from=...&to=...&category=agua&severity=3&zone=zona-1` | Servicio | Agregados horarios filtrados; filtros opcionales, rango obligatorio con límites de hora UTC |
| `GET /actuator/health/readiness`, `/actuator/metrics/...` | Servicio | Disponibilidad y métricas internas |

```json
{
  "eventId": "d0000000-0000-4000-8000-000000000001",
  "reportId": "a0000000-0000-4000-8000-000000000001",
  "schemaVersion": 1,
  "type": "REPORT_CREATED",
  "occurredAt": "2026-01-15T12:00:00.000Z",
  "sourceRevision": 0,
  "category": "agua",
  "severity": 3,
  "zone": "zona-1"
}
```

Respuesta habitual `{status:"success",message,data}`; error `{status:"error",message,correlationId}` (el filtro de seguridad omite correlationId en el body y conserva header si es válido). No se exponen mensajes del driver. Códigos: 400 contrato inválido, 401 credencial ausente/incorrecta o de otro propósito, 409 colisión de ID, 413 >256 KiB incluso chunked, 429 capacidad/reconciliación ocupada (`Retry-After:5`), 503 dependencia/timeout. En lotes 429/503/409 pueden ocurrir después de efectos parciales: repetir el lote con los mismos IDs, sin suponer rollback.

El servicio confía exclusivamente en Express como identidad técnica global. No acepta tokens de usuario ni roles enviados en el body. Express debe comprobar propiedad, rol y ámbito **antes** de pedir historial o indicadores; Events no conoce usuarios y no verifica la existencia de un UUID en MySQL. No entregar la clave a web/móvil. El token de operador no permite registrar/consultar eventos. Rotar claves mediante secreto de despliegue y recrear Events; la suite prueba invalidez de la clave anterior. Para salida de la red local se requiere TLS/mTLS o proxy HTTPS y una política de secretos; este sandbox no acredita TLS ni introspección de usuarios del principal.

## Diccionario y MongoDB

| Campo | Tipo / regla | Semántica |
| --- | --- | --- |
| eventId | UUID obligatorio | ID estable de una ocurrencia; globalmente inmutable |
| reportId | UUID obligatorio | Referencia compartida al reporte, no FK entre motores |
| schemaVersion | entero, exactamente 1 | Contrato de contenido; sin coerción de versiones |
| type | enum obligatorio | REPORT_CREATED, REPORT_STATUS_CHANGED, ENVIRONMENTAL_OBSERVATION |
| occurredAt | Instant UTC, precisión <= milisegundo | Tiempo del hecho; entre 2000-01-01 y ahora+5 min |
| sourceRevision | long >=0 | Revisión de origen informativa; no es orden global ni control CAS de MySQL |
| category / zone | código opcional, 1..64 caracteres alfanuméricos, `_` o `-` | Códigos de catálogo/agrupación, sin dirección ni descripción personal |
| severity | entero opcional, 0..5 | Severidad ambiental del hecho |

Se rechazan propiedades desconocidas, revisiones fraccionarias y números enviados como strings; no se truncan ni se convierten silenciosamente. No hay nombre de usuario, correo, coordenada precisa, texto libre, evidencia, contraseña ni token en el evento. Los códigos deben proceder de catálogos; la forma del código no puede detectar PII encubierta por un productor confiable.

Colección `events` (registro canónico e historial, un documento por hecho):

* `_id` es el `eventId`. Su índice único adjudica el contenido: un reintento idéntico devuelve 200 y un contenido distinto, 409. Cambiar fecha o reporte también da conflicto.
* Índices `(reportId, occurredAt, _id)` para el historial y `(occurredAt, _id)` para el snapshot diario. Las fechas tienen precisión de milisegundos.
* Escritura con `w: majority`. Un alta es un único documento: no quedan proyecciones a medias. `limit` trunca resultados; para más de 500 haría falta un cursor compuesto.
* El snapshot diario admite 10.000 eventos; un día mayor se rechaza sin publicar una proyección parcial. No hay TTL ni borrado de eventos por API.

## Indicadores y reconciliación

Colección `indicator_days`: un documento por día UTC (`_id` = `AAAA-MM-DD`) con `taskId`, `sourceEvents`, `projectedAt` y `rows` agregadas por hora, categoría, severidad y zona. `events` cuenta hechos y `reportsCreated` solo REPORT_CREATED. No son reportes activos, severidad vigente ni usuarios distintos. Los límites de consulta deben coincidir con horas UTC completas (400 en otro caso).

Reconciliar lee **todo el día** y reemplaza su documento de forma atómica: repetirlo conserva las sumas y nunca se observa un día a medias. Un día vacío devuelve EMPTY sin modificar nada. Si la publicación no se confirma, la respuesta 503 incluye `taskId` y `projectionState=UNKNOWN`; repetir el intervalo es seguro. Los eventos tardíos se reflejan al reconciliar su día de occurredAt. No hay proyección automática programada.

## Concurrencia, errores y cierre

El lote reparte la E/S en `ThreadPoolTaskExecutor`: 4 workers fijos, cola 128, rechazo abort/429. Un lote tiene hasta 64 tareas y espera un presupuesto total de 30 s. El driver MongoDB limita la selección de servidor y la conexión a 5 s, y cada lectura de socket a 10 s. Se cancelan futures pendientes al error/timeout/interrupción; eso **no revierte una petición que MongoDB ya recibió**. El pool es administrado por Spring y espera hasta 25 s al apagar; servidor graceful 30 s, Compose concede 40 s.

Tomcat limita las solicitudes a 32 hilos. Las altas HTTP individuales se ejecutan en esos hilos; el pool de 4 se usa para tareas de lote. El pico `events.processing.peak` cuenta operaciones globales, incluidas solicitudes individuales simultáneas, y no representa el tamaño del pool.

Un semáforo admite una sola reconciliación. Su lock exclusivo espera escrituras hasta 10 s; mientras publica devuelve 429 a registros nuevos, para no publicar snapshots incompletos. Es una restricción deliberada y visible para este servicio pequeño. Las lecturas no toman ese lock. Métricas: `events.processing.active`, `events.processing.peak`, `events.persistence`, `events.accepted{result=created|replayed}` y métricas estándar del ejecutor. El benchmark usa escrituras reales, cuatro muestras por modo, primera como calentamiento, alterna el orden y valida los mismos conteos por reporte. No exige una aceleración artificial.

## Integración posterior con Express

No se modificó Express ni se declara probado un recorrido web→Express→Events. La referencia de cliente [examples/express-events-client.mjs](examples/express-events-client.mjs) implementa timeout, correlación y reintentos HTTP; no está instalada en Express. El adaptador futuro debe:

Mapeo que deberá mantener el adaptador del principal (sin modificar su contrato público):

| Origen actual | Evento v1 | Regla de integración |
| --- | --- | --- |
| `reporte.uuid` | `reportId` | Usar UUID del reporte, no `id_reporte` numérico |
| ID durable del hecho/outbox futura | `eventId` | Asignar una vez y persistir antes de intentar HTTP |
| `nivel_severidad` | `severity` | `bajo=1`, `medio=2`, `alto=3`, `critico=4`, igual al rank de zonas existente; desconocido/ausente se envía null, sin inventar un nivel |
| `tipo_contaminacion` / catálogo | `category` | Código estable ASCII validado; si requiere traducción desde un nombre, tabla versionada explícita |
| Zona de catálogo/cuadrícula versionada | `zone` | Código estable opcional, sin copiar dirección ni coordenadas exactas; null si no existe asociación fiable |
| Fecha del hecho confirmado | `occurredAt` | Convertir a UTC con zona de origen conocida; no volver a fechar un reintento |
| Revisión durable del origen | `sourceRevision` | 0 para alta inicial; el productor futuro debe definir la secuencia para cambios, no se supone que esa columna ya exista en MySQL |

El rango numérico 0..5 admite observaciones ambientales externas; para los reportes actuales se usa la correspondencia 1..4 anterior. Esta correspondencia está documentada para la integración posterior y no cambia las severidades string de Express.

1. Generar/conservar UUID de evento por **hecho confirmado**, junto a reportId y sourceRevision. No generar UUID al reintentar HTTP. Mapear códigos de categoría/zona y severidad real; no enviar el reporte completo ni secretos.
2. Autorizar en el principal con la sesión actual y el ámbito del usuario. Usar credencial técnica, correlación por entrega, pool HTTP y timeout de partida de 10 s (lotes 35 s). Reconciliación es tarea operativa con timeout mayor al configurado en Events.
3. Reintentar errores de transporte/429/503 con los mismos IDs, máximo 3 intentos por ciclo, backoff exponencial con jitter (por ejemplo 200/400/800 ms y respetar Retry-After). Un 409 requiere investigar contenido, un 400 corregir el productor; no reintentar indefinidamente en la solicitud del usuario.
4. Diseñar entrega durable en origen (outbox MySQL u otro registro revisado) antes de afirmar que no se pierden eventos entre commits de MySQL y HTTP. No hay atomicidad MySQL/MongoDB ni rollback global. La presente entrega **no crea una outbox ni cambia las transacciones existentes**. Un timeout no demuestra ausencia de escritura.
5. Tras confirmar/reintentar eventos, registrar el día pendiente de reconciliar; ejecutar snapshot por día después de resolver entregas pendientes. Registrar último task/intervalo y hora de publicación en la capa operativa. Consultar indicadores con rangos/filtros y distinguir proyección pendiente de ausencia real.
6. Al integrar el Compose global, asignar propietario a los archivos compartidos; incorporar estos servicios de datos y app en los dos Compose globales con red externa y secretos, sin enlazar a la base real para pruebas. Actualizar el inventario de endpoints y OpenAPI global durante esa integración. No exponer motores al cliente.

## Pruebas y operación

```powershell
mvn.cmd test
python tests/real_stack.py
```

La suite real no acepta destinos arbitrarios: genera proyecto `ga-events-test-<aleatorio>`, claves, volúmenes y puerto efímero propios; construye imagen, inserta fixtures deterministas, reconcilia y consulta indicadores, prueba duplicados/fallos/recuperación, benchmark y reinicio completo. Siempre intenta retirar **solo su proyecto**, incluso ante fallo, y deja `.local/<proyecto>/result.json`, OpenAPI y log saneado. Los resultados relevantes se copian sin secretos a `evidence/`. No se atribuyen pruebas remotas, TLS, alta disponibilidad ni recorridos Express a esta suite.

Operación normal: `stop`/`start` o `down` sin `--volumes` preservan datos. No usar `down -v`, `docker volume prune` ni comandos globales en un entorno compartido. Los volúmenes pertenecen al proyecto elegido: solo los datos de MongoDB. El Dockerfile Java es multietapa y ejecuta como UID/GID 10001.

Backup de demostración en frío: detener **este** proyecto completo, identificar sus volúmenes por labels de Compose y archivar cada uno; conservar también la versión de imágenes/configuración y los cuatro secretos fuera de Git. Restaurar únicamente en volúmenes nuevos de otro proyecto con mismas versiones/propietarios; arrancar motores, después Events, verificar historial e indicadores, y recién entonces habilitar productores. También puede usarse `mongodump` con el usuario de la base. La suite acredita persistencia al reiniciar; **no acredita restauración desde backup ni disaster recovery**.

## Referencias técnicas

La unicidad, los índices y el reemplazo atómico de un documento siguen el [manual de MongoDB](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/). La gestión del pool usa [Task Execution de Spring](https://docs.spring.io/spring-framework/reference/integration/scheduling.html). Versiones seleccionadas se comprueban con los motores de la suite, no solo por estas referencias.
