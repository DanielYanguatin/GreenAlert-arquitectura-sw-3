# Verificación de la integración final

## Reducción a dos motores: MySQL y MongoDB (3 de diciembre de 2026)

Sin commits. Cassandra y Druid se sustituyen por MongoDB en Events, con la misma API HTTP. Redis sale del despliegue; el core usa una caché en memoria validada por la revisión de MySQL.

| Comprobación | Resultado |
|---|---|
| `npm test` | Backend 389, frontend 30, Assistant 11, Notifications 11: todas correctas |
| Events (Maven) | 10 pruebas correctas; SpotBugs + FindSecBugs sin hallazgos |
| Events contra MongoDB real (`python apps/events/tests/real_stack.py`) | 36 comprobaciones correctas: idempotencia, indicadores, caída y recuperación, persistencia, aislamiento del usuario |
| Validador global (`npm run test:integracion`) | 17 correctas, 0 fallidas, en dos ejecuciones |
| Arranque en dos proyectos Compose | 2 contenedores de datos y 6 de aplicaciones sanos; 41 s con imágenes en caché |
| Memoria observada tras el validador | Aproximadamente 1,1 GB entre los 8 contenedores |
| `npm run lint`, build y smoke | Correctos |

Cambios en la cobertura del validador (antes 16 comprobaciones):

- "Redis caído" se sustituye por: un cambio hecho en MySQL desde otro proceso invalida la caché, y reiniciar el core no altera el resultado.
- Se añade: los usuarios MongoDB de Analytics y Events no pueden leer la base del otro.
- El volumen de uploads del validador queda aislado. Antes montaba el del despliegue `greenalert-final`.

En la suite de Events, "reparar proyección incompleta" pasa a "reconstruir indicadores perdidos", y las caídas de Cassandra y Druid se unen en una de MongoDB. La exclusión exacta durante la reconciliación se prueba en `ReconciliationTest`, porque contra MongoDB dura milisegundos.

**No verificado en esta fase:** proveedores en la nube, móvil, `test:seguridad`, `test:cumplimiento`, la suite de Analytics y Ruff (Analytics no cambió) y el recorrido `verify-browser.cjs`. `scripts/build-academic.mjs` sigue generando el informe de la versión con cinco motores.

## Fase de microservicios, análisis estático y evaluación (rama feat/ms-asistente-ia, 1 de diciembre de 2026)

Sin commits. Cambios: microservicios Assistant y Notifications (Strangler Fig con fallback), ESLint + `eslint-plugin-security` en servicios Node y web, Ruff/Bandit en Analytics, SpotBugs/FindSecBugs en Events, y [evaluación arquitectónica](evaluacion-arquitectonica.md).

**Pruebas automatizadas:** backend 385, frontend 30, Assistant 11, Notifications 11, Analytics 35 (Docker con MongoDB real) y Events 6 (Maven): todas correctas. `npm run lint`, Ruff y SpotBugs sin hallazgos. Build y smoke correctos.

**Stack completo en dos proyectos (mismo orden que `infra:final:up`),** en un proyecto aislado `greenalert-verif` con puertos 18080/18443, eliminado al terminar:

| Comprobación | Resultado |
|---|---|
| 10 contenedores de datos y 6 de aplicaciones con healthcheck | Todos sanos |
| HTTPS → Express → MySQL; HTTP → 308; HSTS | 200, 308, HSTS presente |
| Core → Assistant y Notifications con token; sin token | 200; 401 |
| Assistant y Notifications sin puertos publicados | Solo puertos internos |
| `/api/chatbot/mensaje` atraviesa Assistant | +973 bytes recibidos por Assistant |
| Registro: el correo OTP y el de bienvenida atraviesan Notifications | +8624 bytes recibidos por Notifications |
| Assistant detenido → chatbot | 200 (fallback local) |
| Notifications detenido → registro | 201 (fallback local) |

**Validador global `scripts/validate-integration.mjs`** (un solo proyecto con ambos Compose). Primer intento: falló al construir, por la carrera `image ... already exists` de las cuatro imágenes Druid. Se corrigió construyendo primero `coordinator`, como `infra-final.mjs`. Segundo intento: **10 correctas, 6 fallidas**.

- Correctas: HTTPS/proxy, registro concurrente y revocación, outbox transaccional, FastAPI/MongoDB, Redis cache-aside, Redis caído, concurrencia E/S, logout, auditoría, límites de sesión.
- Seis fallidas. Cassandra superó el tiempo de espera de arranque (sin OOM ni reinicios) y el contenedor `schema` agotó su timeout CQL. Es la causa probable de los fallos de historial, reconciliación, permisos y caída de Spring, pero no se demostró para todos: en el reinicio global fue `backend-prod` el que quedó unhealthy. El equipo tenía además otro proyecto Compose de ~10 contenedores en ejecución y 12 GB asignados a Docker.
- Al estabilizarse, Cassandra y Events quedaron sanos y la outbox entregó 4/4 eventos.
- No se repitió con cinco motores: la fase siguiente los reduce a dos y el validador pasa completo. En la verificación de dos proyectos, Cassandra y Events sí arrancaron sanos.

## Fase de cumplimiento del instructivo (rama feat/cumplimiento-docente, 25 de noviembre de 2026)

Commits locales firmados a74b986 (jerarquía, Compose en dos proyectos, APK en Linux) y 268b639 (HTTPS, cookies y CSRF, OIDC de Microsoft con MFA federada). No se hizo push. Matriz completa: [cumplimiento-docente.md](cumplimiento-docente.md).

| Verificación | Resultado | Evidencia |
| --- | --- | --- |
| Backend unitarias (`npm test`) | 375/375 | node:test, incluye administracion, OIDC simulado con RSA real y cookies |
| Frontend (`npm test`) | 30/30 y lint sin advertencias | Vitest: cookies, CSRF y ausencia de tokens en localStorage |
| Móvil (`apps/mobile`) | 58/58 | Jest, incluye el selector de servidor |
| Seguridad con MySQL real (`npm run test:seguridad`) | 27/27 | 5 nuevas: inicialización del superadmin, límites de ámbito, auditoría inmutable, último superadmin con concurrencia |
| Stack real en dos proyectos (`npm run test:cumplimiento`) | 11/11 | [evidencias-integracion/cumplimiento.json](evidencias-integracion/cumplimiento.json) |
| APK Android | Compilada en Linux/Docker, firma V2 verificada | [evidencias-integracion/apk.json](evidencias-integracion/apk.json) |

Límites vigentes: el login con cuentas reales de Microsoft y Google requiere registrar las aplicaciones en cada proveedor; la APK falta instalarla en un teléfono físico (no había dispositivo con adb). El certificado TLS es autofirmado para laboratorio. La suite de 16 comprobaciones (`test:integracion`) se adaptó a TLS y al superadministrador, pero no se volvió a ejecutar en esta fase: la sección siguiente conserva su resultado sobre b21e47e.

## Integración original (b21e47e)

Entrega preparada el 25 de noviembre de 2026, America/Bogota, con comprobaciones iniciadas el 24 y sus timestamps originales conservados. Rama local feat/integracion-final; el SHA definitivo se obtiene del VERSION.txt y MANIFIESTO.json del paquete. No se hizo push, force push ni merge sobre main. Se usó un worktree independiente y no se modificaron los cuatro worktrees de origen.

## Resultado funcional

Los tres backends y los cinco motores se ejecutaron mediante los dos Compose globales. La aceptación terminó con **16 comprobaciones correctas y cero fallidas**, seguida por **tres recorridos reales de React en Edge headless**. Los JSON saneados y las capturas se incluyen en evidencias-integracion.

| Componente | Operación real comprobada |
| --- | --- |
| Express / MySQL | Registro, unicidad concurrente, login, alta/lectura/cambios, propiedad, sesión y auditoría |
| FastAPI / MongoDB | Snapshot mínimo de reportes MySQL validados, cálculo de riesgo y documento de ejecución conservado |
| Spring / Cassandra | Entrega de hechos de reportes, historial por UUID, replay simultáneo idempotente, caída y recuperación |
| Spring / Druid | Snapshot Cassandra, tarea de ingesta completada e indicadores agregados consultados |
| Express / Redis | Escritura/lectura de caché, hit, métricas, caída, modificación MySQL, invalidación y recuperación |
| React / Nginx | Login mediante formulario, botones de riesgo/indicadores e historial desde detalle contra APIs reales |
| React Native | Lint, validación de configuración JS, 57 tests, dependencias SDK alineadas y bundle Android; APK según desenlace documentado abajo |

El reinicio de MySQL, MongoDB, Cassandra y Redis conservó reportes, ejecución analítica e historial. La outbox mantuvo una entrega durante la caída de Spring y la confirmó después de recuperar el servicio. Druid se actualiza por reconciliación explícita; no se promete actualización instantánea ni atomicidad distribuida.

## Comandos ejecutados

| Comando | Resultado observado |
| --- | --- |
| npm.cmd run install:apps | Instalaciones independientes desde lockfiles |
| npm.cmd run build | Sintaxis backend y bundle web correctos |
| npm.cmd run lint | Cero errores/warnings ESLint |
| npm.cmd test | 345 backend + 28 frontend correctas; pruebas con dobles y contratos unitarios, no 373 E2E |
| node --test ...frontend-api-contract ...integracion ...admin-mfa | 10 correctas tras añadir el acceso de historial web |
| npm.cmd run test:seguridad | 22 comprobaciones con MySQL real, cero fallos |
| npm.cmd run test:reportes:lectura | 33/33 contratos HTTP/MySQL equivalentes al fixture original |
| npm.cmd run test:reportes:creacion | 38 escenarios: 37 equivalencias y un rechazo anticipado por seguridad ya documentado en la rama original; no se regeneraron fixtures |
| npm.cmd run test:mysql:docker | 61 correctas, cero fallidas, incluidas migraciones 020/021/022/023 en sandbox |
| node scripts/validate-integration.mjs --reuse-session-sandbox | 16/16 en el proyecto sintético creado por esta sesión; uso ordinario npm run test:integracion crea otro proyecto propio |
| scripts/verify-browser.cjs con runtime de artefactos | 3/3 recorridos reales, sin perfiles personales ni datos de usuario |
| apps/mobile: lint, typecheck, test -- --testTimeout=30000, check | Lint/configuración correctos, 57/57 tests y dependencias alineadas |
| apps/mobile: bundle:android y prebuild:android | Bundle y generación nativa correctos; no sustituyen APK ni instalación |
| adb devices -l | Ningún dispositivo conectado observado |
| git diff --check | Comprobado antes de los commits |
| Parseo YAML de OpenAPI y conteo de operaciones | 84 operaciones; se entrecomilló un mensaje heredado con dos puntos sin cambiar su valor |

El timeout de 30 segundos de Jest se usó ante la carga concurrente del stack y Gradle; no se cambió ninguna aserción. El primer intento de móvil con timeout por defecto terminó en 54 correctas/1 timeout de pantalla; la repetición con margen temporal terminó en 57/57, incluidas las dos pruebas nuevas de rechazo de sesión y permiso de objeto.

Las evidencias originales FastAPI y Spring se conservan con sus fechas y SHA. El Dockerfile Spring incluye sus seis unitarias; la evidencia FastAPI previa contiene 35 Python y tres pruebas del cliente Node. No se presentan estas cifras heredadas como suites recién repetidas en la integración. El flujo real integrado sí utiliza los dos servicios y sus motores.

## Seguridad observada

La aceptación ejercitó MFA administrativa con rechazo sin código, aceptación del factor enrolado y rechazo del mismo código reutilizado. Los vectores SHA1 RFC 6238 pasan, incluidos contadores posteriores a 2038. La auditoría registra autor y operaciones críticas. Caducidad por 31 minutos de inactividad y familia con ocho días producen rechazo, además de revocación de refresh y JWT.

No se verificaron proveedores externos ni se inventaron credenciales. Continúan pendientes la jerarquía general superadministrador/administrador de ámbito, el segundo OIDC real, challenge federado con MFA, HTTPS/cookies seguras y protección CSRF de una futura sesión por cookies. La web mantiene su almacenamiento heredado; no se cambió silenciosamente.

La MFA es obligatoria en el Compose final. Al usar el backend fuera de ese Compose hay que configurar las variables correspondientes; los entornos legacy de pruebas mantienen opt-in para preservar sus contratos.

## Mediciones y recursos

Doce lecturas reales por HTTP/proxy: **496.93 ms secuencial y 1205.26 ms concurrente**, con resultados consistentes. La muestra se tomó durante compilación y pruebas en el mismo equipo; no demuestra aceleración. Se conserva el resultado desfavorable. Docker stats registra memoria/CPU por contenedor. El mecanismo concurrente sigue siendo útil para solapar E/S, pero su beneficio de latencia debe medirse con carga controlada antes de afirmarlo.

Los benchmarks existentes de FastAPI y Spring usan procesos/cálculos de riesgo y escrituras CQL pertinentes, con métricas y límites en sus carpetas evidence. No se crearon tareas de cómputo artificiales ni se entrenó un modelo nuevo para acreditar concurrencia.

Host: Windows/PowerShell, Node 26.13.0. Backend Docker: Node 24.22.3. Docker Engine 29.8.2 con contenedores Linux. MySQL se verificó aquí con 8.4.11; no se repitió MySQL nativo 8.0.46 en esta integración.

## Incidencias corregidas

- La carrera de registro podía devolver 500 pese a UNIQUE: ahora traduce ER_DUP_ENTRY a 409 sin eliminar la restricción.
- Nginx conservaba una IP antigua al recrear Express: ahora resuelve el servicio mediante el DNS Docker.
- La prueba de rechazo omitía comentario y luego intentaba reabrir un rechazado: se corrigió el recorrido de prueba conservando las reglas.
- La repetición del sandbox acumulaba intentos de login del runner anterior: su modo interno reinicia el proceso sintético antes del recorrido, igual que un proyecto nuevo. El rate limit productivo conserva cinco intentos.
- Se espera la disponibilidad de segmentos/servicios tras reinicios mediante lecturas acotadas; no se repiten ciegamente escrituras de negocio.
- El cliente móvil reconoce el 403 específico de sesión revocada y conserva una sesión ante un 403 de permisos.

## Android y entrega física

**APK no generada.** La primera compilación nativa falló con manifest build.ninja still dirty after 100 tries en react-native-screens. Se preparó una copia corta D:\ga-final-build con npm ci, sin enlaces ni .git. Se comprobó igualdad de los 43 archivos fuente frente al proyecto integrado. El segundo intento llegó a compilar módulos nativos y falló en :app:buildCMakeRelWithDebInfo[arm64-v8a]: Ninja rechazó un objeto RNGestureHandlerDetectorShadowNode.cpp.o por superar 260 caracteres. Duración reportada: 10 min 35 s.

El tercer intento probó CMAKE_OBJECT_PATH_MAX=128 mediante un config plugin Expo, sin editar el proyecto generado a mano. Terminó en 2 min 8 s con el mismo límite Win32; el prefijo ya excedía 128 caracteres y CMake no pudo acortarlo. Se retiró ese ajuste experimental del código entregado. Se conservan evidencias saneadas de los errores. No se habilitaron cambios globales del registro, no se publicaron fuentes en EAS y no se afirmó una compilación exitosa.

Herramientas descargadas y disponibles: Java 17, Gradle 9.4.1, Android SDK 37.0, build-tools 37.0.0, NDK 27.1.12297006, CMake 3.22.1 y adb. El bloqueo observado es la compilación nativa en este entorno Windows, no ausencia de pantallas, bundle o SDK. Se deja un procedimiento pendiente para Linux en compilacion-android-local.md; no se presenta como verificado.

Ningún dispositivo apareció en adb devices -l. Instalación, cámara, GPS, Keystore, red de teléfono y aceptación física permanecen no verificadas. La guía exacta de compilación/instalación está en compilacion-android-local.md.

## Entregables y límites académicos

El informe editable HTML y su PDF contienen los once componentes docentes, con diccionario de los cinco motores, diagramas fuente, contratos, seguridad, resultados, manual y referencias. La matriz complementaria conserva parciales y ausencias; no se recalculó un porcentaje sobre las 227 filas históricas.

El ZIP se produce desde el árbol Git del SHA final y excluye secretos, dependencias, SDK, uploads y cachés. APK e informes se empaquetan por separado con hashes. El archivo VERSION.txt identifica repositorio, rama y SHA; MANIFIESTO.json relaciona artefactos. Moodle, push de la rama y validación de aportes personales corresponden al titular y no se realizaron.
