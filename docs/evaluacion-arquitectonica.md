# Evaluación arquitectónica de GreenAlert 3.0

Diagnóstico, deuda técnica, refactorización y evaluación de calidad (ATAM, SAAM, árbol de utilidad).

Corte: 3 de diciembre de 2026. Alcance: el código de este repositorio (5 microservicios, web, móvil y 2 motores de datos). Las afirmaciones remiten a archivos, pruebas o evidencias del propio repositorio; lo que no se ha verificado se declara como tal.

> **Límite del método.** ATAM y SAAM se diseñaron como talleres con *stakeholders* reales. Aquí los escenarios los construyó el equipo a partir de los requisitos del curso, los roles del sistema (ciudadano, moderador, admin, entidad) y los incidentes documentados en `docs/`. Las prioridades son del equipo, no de un cliente.

## Contenido

1. [Arquitectura evaluada](#1-arquitectura-evaluada)
2. [Impulsores de negocio y atributos de calidad](#2-impulsores-de-negocio-y-atributos-de-calidad)
3. [Árbol de utilidad](#3-árbol-de-utilidad)
4. [ATAM](#4-atam-architecture-tradeoff-analysis-method)
5. [SAAM](#5-saam-software-architecture-analysis-method)
6. [Análisis de riesgos arquitectónicos](#6-análisis-de-riesgos-arquitectónicos)
7. [Deuda técnica arquitectónica](#7-deuda-técnica-arquitectónica)
8. [Refactoring arquitectónico: cuándo y cómo](#8-refactoring-arquitectónico-cuándo-y-cómo)
9. [Conclusiones y siguientes decisiones](#9-conclusiones-y-siguientes-decisiones)

---

## 1. Arquitectura evaluada

### 1.1 Vista de componentes y conectores

```mermaid
flowchart LR
  subgraph Clientes
    WEB[Web React<br/>Nginx TLS 8443]
    APK[Móvil React Native]
  end
  subgraph Servicios["5 microservicios (compose.apps.yml)"]
    CORE[Core<br/>Express / Node]
    AN[Analytics<br/>FastAPI / Python]
    EV[Events<br/>Spring / Java]
    AS[Assistant<br/>Node]
    NO[Notifications<br/>Node]
  end
  subgraph Datos["2 motores (compose.datos.yml)"]
    MY[(MySQL 8.4)]
    MO[(MongoDB 8<br/>una base por servicio)]
  end
  EXT[Groq / Gemini / SMTP / FCM]

  WEB -- "/api (cookies + CSRF)" --> CORE
  APK -- "/api (Bearer)" --> CORE
  CORE --> MY
  CORE -- "HTTP interno + token" --> AN
  CORE -- "outbox → HTTP + token" --> EV
  CORE -- "HTTP interno + token" --> AS
  CORE -- "HTTP interno + token" --> NO
  AN -- "greenalert_analytics" --> MO
  EV -- "greenalert_events" --> MO
  AS -. opcional .-> EXT
  NO -. opcional .-> EXT
```

| Servicio | Carpeta | Tecnología | Datos propios | Responsabilidad |
|---|---|---|---|---|
| Core | `apps/backend` | Node 24, Express 4 | MySQL (caché en memoria validada por revisión) | Identidad, sesiones, reportes, administración, outbox |
| Analytics | `apps/analytics` | Python, FastAPI, pool de procesos | MongoDB (`greenalert_analytics`) | Cálculo de riesgo, entrenamiento y pronóstico |
| Events | `apps/events` | Java 17, Spring Boot 3.5 | MongoDB (`greenalert_events`) | Historial de eventos e indicadores agregados |
| Assistant | `apps/assistant` | Node, sin dependencias | Ninguno (recibe contexto) | Motor conversacional, proveedores LLM |
| Notifications | `apps/notifications` | Node, nodemailer, firebase-admin | Ninguno (recibe destinatarios) | Entrega de correo y push |

### 1.2 Enfoques arquitectónicos presentes

| ID | Enfoque | Dónde |
|---|---|---|
| AA1 | Microservicios con **base de datos por servicio** | Core en MySQL; Analytics y Events comparten servidor MongoDB, pero cada uno tiene base y usuario propios y no puede leer la del otro |
| AA2 | **API Gateway / BFF**: el core es la única puerta para web y móvil | Nginx `/api` → Core; los internos no se publican |
| AA3 | **Arquitectura hexagonal** (puertos y adaptadores) en módulos del core | `apps/backend/src/modules/*`, `src/bootstrap/*` |
| AA4 | **Transactional outbox** con entrega al menos una vez e idempotencia | Migración 021, worker con `GET_LOCK`, índice único en MongoDB |
| AA5 | **Cache-aside** con invalidación por generación durable | Memoria del proceso + `cache_generation` en MySQL (TTL 300 s); Redis sigue disponible con `REDIS_URL` |
| AA6 | **Strangler Fig** con *fallback* local y conmutador por variable de entorno | `ASSISTANT_URL`, `NOTIFICATIONS_URL` |
| AA7 | **CQRS ligero**: escritura en MySQL, historial y proyección de indicadores en MongoDB | Outbox → Events → reconciliación diaria |
| AA8 | **Defensa en profundidad** | TLS/HSTS, cookies `__Host-`, CSRF, JWT corto + revocación, MFA admin, tokens de servicio, contenedores sin root, análisis estático |
| AA9 | **Concurrencia acotada** por servicio | Node async con límites; Python `ProcessPool` + semáforo (429/504); Java `ThreadPoolTaskExecutor` |

---

## 2. Impulsores de negocio y atributos de calidad

GreenAlert permite que la ciudadanía reporte riesgos ambientales con evidencia y ubicación, y que moderadores y entidades los atiendan. De ahí salen los impulsores:

| Impulsor de negocio | Atributo de calidad que exige |
|---|---|
| Un reporte ciudadano no puede perderse | Disponibilidad, integridad de datos |
| Datos personales y cuentas administrativas | Seguridad (confidencialidad, autenticación, autorización) |
| Mapa y alertas consultados con frecuencia | Rendimiento |
| Equipo académico pequeño que debe seguir evolucionando el sistema | Modificabilidad, testabilidad |
| Despliegue reproducible para evaluación y producción | Desplegabilidad, operabilidad |
| Indicadores para la toma de decisiones institucionales | Consistencia eventual aceptable y trazable |

---

## 3. Árbol de utilidad

Cada hoja es un escenario concreto (estímulo → respuesta medible). La prioridad se expresa como **(Importancia para el negocio, Dificultad técnica)**, con A = alta, M = media, B = baja. Los escenarios **(A, A)** son los que el ATAM analiza en primer lugar.

```text
Utilidad
├── Seguridad
│   ├── Autenticación
│   │   ├── S1 (A,A) Robo de contraseña de un admin → sin TOTP válido no obtiene sesión.
│   │   └── S2 (A,M) 6.º intento de login en 15 minutos desde el mismo origen → 429 (express-rate-limit).
│   ├── Sesiones
│   │   └── S3 (A,M) Un admin revoca la sesión de un usuario → la siguiente petición con ese JWT recibe 403.
│   ├── Autorización
│   │   └── S4 (A,M) Un ciudadano pide el historial de un reporte ajeno → 403/404, comprobado en servidor.
│   ├── Comunicación interna
│   │   └── S5 (A,B) Una petición a un servicio interno sin token válido → 401, en tiempo constante.
│   └── Código
│       └── S6 (M,B) Se introduce eval o una regex vulnerable (ReDoS) → la CI falla (ESLint/Ruff/SpotBugs).
├── Disponibilidad
│   ├── Fallo de servicios auxiliares
│   │   ├── D1 (A,M) Se cae Assistant → el chatbot responde con el motor local en la misma petición.
│   │   ├── D2 (A,M) Se cae Notifications → el OTP se entrega con el transporte local.
│   │   └── D3 (M,B) El core se reinicia y pierde su caché → el mapa se calcula desde MySQL (miss), sin datos obsoletos.
│   └── Fallo de la integración analítica
│       └── D4 (A,A) Events no responde 1 h → los hechos quedan en la outbox y se entregan después, sin pérdida.
├── Rendimiento
│   ├── D5 (M,M) Consulta del mapa de zonas con caché caliente → respuesta sin recalcular el agregado.
│   └── P1 (M,A) Cálculo de riesgo pesado → máximo N cálculos simultáneos; los demás reciben 429; >timeout → 504 sin persistir.
├── Integridad / consistencia
│   ├── I1 (A,M) Dos altas simultáneas con el mismo correo → una 201 y otra 409 (índice UNIQUE).
│   └── I2 (M,A) Se reenvía el mismo evento → MongoDB lo guarda una vez (event_id único).
├── Modificabilidad
│   ├── M1 (A,M) Cambiar de proveedor LLM → solo cambia apps/assistant, sin tocar web, móvil ni core.
│   ├── M2 (A,M) Cambiar de SMTP a otro proveedor de correo → solo cambia apps/notifications.
│   ├── M3 (M,A) Añadir una regla de negocio al alta de reportes → se modifica el caso de uso hexagonal; los 38 contratos siguen verdes.
│   └── M4 (M,A) Extraer moderación del core como servicio → hoy exige tocar controladores por capas (ver SAAM).
├── Testabilidad
│   └── T1 (A,B) Un cambio en el core → `npm test` ejecuta >400 pruebas sin red ni bases reales en menos de 1 min.
└── Desplegabilidad
    ├── X1 (A,M) Máquina limpia con Docker → `setup:integracion` + `infra:final:up` levanta 2 motores y 5 servicios con healthchecks.
    └── X2 (A,B) Reversión de una extracción → quitar `ASSISTANT_URL`/`NOTIFICATIONS_URL` y reiniciar el core.
```

---

## 4. ATAM (Architecture Tradeoff Analysis Method)

### 4.1 Pasos aplicados

| Paso ATAM | Cómo se aplicó |
|---|---|
| 1–2. Presentar método e impulsores | Sección 2 |
| 3. Presentar la arquitectura | Sección 1 y `docs/integracion-final.md` |
| 4. Identificar enfoques | Tabla AA1–AA9 |
| 5. Generar el árbol de utilidad | Sección 3 |
| 6. Analizar enfoques frente a escenarios | 4.2 |
| 7–8. Lluvia de escenarios y reanálisis | Escenarios SAAM (sección 5) |
| 9. Presentar resultados | 4.3 a 4.6 y sección 9 |

### 4.2 Análisis de los escenarios prioritarios

**S1 (A,A): credenciales de un administrador comprometidas**

| Elemento | Detalle |
|---|---|
| Enfoques | AA8: TOTP obligatorio para `admin` (`ADMIN_MFA_REQUIRED=true`), secreto cifrado con AES-256-GCM y clave separada del JWT; rechazo del contador reutilizado; en el login federado el callback no emite sesión a un admin hasta verificar el TOTP |
| Sensibilidad | SP1: la seguridad del factor depende de custodiar `MFA_ENCRYPTION_KEY` |
| Tradeoff | T1: seguridad frente a usabilidad, porque el enrolamiento lo hace un operador por CLI |
| Riesgo | R6: no hay recuperación de MFA de autoservicio; perder el autenticador exige intervención del operador |
| No-riesgo | NR1: la contraseña sola no basta para obtener una sesión de administrador |

**D4 (A,A): Events no disponible**

| Elemento | Detalle |
|---|---|
| Enfoques | AA4: el alta y su hecho `REPORT_CREATED` se confirman en la misma transacción MySQL; un worker cada 5 s con `GET_LOCK`, lotes de 32 y 4 envíos concurrentes; reintentos con *backoff*; idempotencia por `event_id` con índice único en MongoDB |
| Sensibilidad | SP2: la latencia de los indicadores depende del intervalo del worker y de la reconciliación diaria |
| Tradeoff | T2: disponibilidad e integridad frente a frescura. La proyección de indicadores **no** se actualiza en tiempo real; requiere reconciliación diaria explícita |
| Riesgo | R3: si nadie ejecuta la reconciliación, los indicadores quedan desactualizados sin alarma |
| No-riesgo | NR2: una caída de Events no bloquea ni pierde reportes |

**P1 (M,A): cálculo de riesgo pesado**

| Elemento | Detalle |
|---|---|
| Enfoques | AA9: Analytics usa `ProcessPoolExecutor` con semáforo; si no hay capacidad responde 429 y si excede el tiempo 504, sin guardar el resultado (`tests/test_runtime.py`) |
| Sensibilidad | SP3: `ANALYTICS_CPU_WORKERS` y `ANALYTICS_MAX_CPU_JOBS` fijan el rendimiento frente a la memoria (límite del contenedor: 1536 MB) |
| Tradeoff | T3: rechazar pronto (429) protege el servicio pero traslada el reintento al cliente |
| Riesgo | R8: la medición exploratoria mostró lecturas concurrentes más lentas (1205 ms) que secuenciales (497 ms) en un equipo cargado (`docs/evidencias-integracion/medicion.json`); no hay pruebas de carga representativas |
| No-riesgo | NR3: un cálculo desbocado no agota el servicio ni corrompe MongoDB |

**D1/D2 (A,M): caída de Assistant o Notifications**

| Elemento | Detalle |
|---|---|
| Enfoques | AA6: el core llama con token y timeout (6 s / 15 s) y, si el servicio no responde, usa su implementación local. En correo, si el servicio **respondió** que la entrega falló, no se reintenta localmente para no duplicar el mensaje |
| Sensibilidad | SP4: el timeout del cliente interno determina la latencia del peor caso del chatbot o del OTP |
| Tradeoff | T4: disponibilidad frente a mantenibilidad, porque el fallback **duplica** lógica (motor offline y transporte SMTP) en el core |
| Riesgo | R4: si la respuesta del servicio se pierde después de entregar, el fallback local puede enviar un segundo correo (duplicado, no pérdida) |
| No-riesgo | NR4: la web y el móvil no perciben la extracción; su contrato `/api/chatbot/*` no cambió |

**M1/M2 (A,M): cambio de proveedor externo**

| Elemento | Detalle |
|---|---|
| Enfoques | AA1 + AA6: las claves de Groq, Gemini, SMTP y Firebase viven solo en Assistant y Notifications |
| Sensibilidad | SP5: el contrato interno (`openapi.yaml` de cada servicio) es el punto de acoplamiento |
| Tradeoff | T5: un salto de red adicional frente al aislamiento del proveedor |
| No-riesgo | NR5: cambiar de proveedor no requiere desplegar el core, la web ni el móvil |

### 4.3 Puntos de sensibilidad

| ID | Parámetro | Atributo afectado |
|---|---|---|
| SP1 | Custodia de `MFA_ENCRYPTION_KEY` y `JWT_SECRET` | Seguridad |
| SP2 | Intervalo del worker de outbox y frecuencia de la reconciliación diaria | Frescura de indicadores |
| SP3 | Workers y trabajos máximos de Analytics | Rendimiento, memoria |
| SP4 | Timeouts de clientes internos (6 s, 15 s, 35 s) | Latencia en fallo |
| SP5 | Contratos HTTP internos | Modificabilidad |
| SP6 | TTL de la caché (300 s) y consulta de generación por lectura | Rendimiento frente a frescura del mapa |

### 4.4 Puntos de compromiso (*tradeoffs*)

| ID | Decisión | Se gana | Se paga |
|---|---|---|---|
| T1 | MFA obligatoria y enrolamiento por operador | Seguridad administrativa | Usabilidad, operación manual |
| T2 | Outbox + reconciliación diaria | Sin pérdida de eventos; Events desacoplado | Indicadores no inmediatos |
| T3 | Rechazo temprano 429/504 en Analytics | Estabilidad del servicio | Reintentos del cliente |
| T4 | Fallback local en el core | Disponibilidad durante la migración | Lógica duplicada (deuda TD2) |
| T5 | Proveedores aislados en servicios | Modificabilidad, custodia de secretos | Latencia y un punto de fallo más |
| T6 | Consultar la generación en MySQL en cada lectura de caché | Invalidación correcta entre procesos | Una consulta pequeña extra por lectura |
| T7 | El core como única puerta (BFF) | Superficie de ataque mínima, un solo modelo de sesión | El core concentra carga y cambios |

### 4.5 Riesgos y no-riesgos

Los riesgos están detallados en la [matriz de la sección 6](#6-análisis-de-riesgos-arquitectónicos). No-riesgos verificados:

| ID | No-riesgo | Evidencia |
|---|---|---|
| NR1 | Contraseña de admin sin TOTP no abre sesión | `npm run test:seguridad` (27 comprobaciones con MySQL real, 25 de noviembre; no repetida después) |
| NR2 | Caída de Events no pierde reportes | Outbox transaccional (migración 021) |
| NR3 | Cálculos pesados no tumban Analytics | `apps/analytics/tests/test_runtime.py` (35 pruebas en Docker) |
| NR4 | La extracción de servicios no cambió el contrato público | 389 pruebas del core, contratos de ruta frente a cliente real |
| NR5 | Cambiar de proveedor no despliega el core | Claves solo en `compose.apps.yml` → servicios Assistant y Notifications |
| NR6 | Altas simultáneas duplicadas | Índices UNIQUE y traducción `ER_DUP_ENTRY` → 409 |
| NR7 | Servicios internos no accesibles sin credencial | Pruebas 401 en Assistant y Notifications; puertos no publicados |

### 4.6 Temas de riesgo (*risk themes*)

1. **El core sigue concentrando responsabilidades** (T7, M4, R1). Afecta a modificabilidad y escalabilidad, impulsores "equipo pequeño que debe evolucionar" y "despliegue a producción".
2. **Observabilidad insuficiente para un sistema distribuido** (R3, R7). No hay trazas distribuidas ni alertas; las métricas son por proceso. Afecta a disponibilidad y operación.
3. **Consistencia eventual que depende de operación manual** (T2, R3). Afecta a la confianza en los indicadores.
4. **Duplicación temporal por la migración** (T4, TD2, TD3). Aceptada a propósito, pero con fecha de pago.

---

## 5. SAAM (Software Architecture Analysis Method)

### 5.1 Escenarios por stakeholder

| ID | Stakeholder | Escenario |
|---|---|---|
| E1 | Ciudadano | Crear un reporte con fotos y ubicación |
| E2 | Ciudadano | Preguntar al chatbot cuántos reportes tiene |
| E3 | Moderador | Cambiar el estado de un reporte y notificar al autor |
| E4 | Admin | Consultar indicadores de los últimos 30 días |
| E5 | Equipo | Cambiar Groq por otro proveedor LLM |
| E6 | Equipo | Enviar notificaciones también por SMS |
| E7 | Equipo | Añadir inicio de sesión con un tercer proveedor OIDC |
| E8 | Equipo | Extraer moderación como microservicio |
| E9 | Operación | Escalar el core a 3 réplicas |
| E10 | Operación | Sustituir MongoDB por otro almacén documental en Analytics |
| E11 | Entidad | Recibir por correo los reportes asignados en su jurisdicción |

### 5.2 Clasificación y evaluación

Escenario **directo**: la arquitectura lo soporta sin cambios. Escenario **indirecto**: requiere modificaciones, y se estima cuántos componentes toca.

| ID | Tipo | Componentes que cambian | Esfuerzo | Observación |
|---|---|---|---|---|
| E1 | Directo | — | — | Módulo hexagonal `reportes-creacion`; 38 contratos |
| E2 | Directo | — | — | Core arma el contexto, Assistant responde |
| E3 | Directo | — | — | Core + outbox + Notifications |
| E4 | Directo | — | — | Core → Events → MongoDB (tras reconciliación) |
| E5 | Indirecto | `apps/assistant/src/proveedores.js` | Bajo | Un solo servicio; contrato interno intacto |
| E6 | Indirecto | Notifications (nuevo canal) + core (preferencia de canal) | Medio | Dos servicios; el core decide a quién notificar |
| E7 | Indirecto | Core `modules/identidad-federada` + web | Medio | Ya existe cliente OIDC genérico (Microsoft) |
| E8 | Indirecto | Core: controladores, modelos y rutas de moderación por capas; nuevo servicio; Nginx o core como BFF | **Alto** | Moderación no es hexagonal y comparte modelos con reportes |
| E9 | Indirecto | Core: `express-rate-limit`, rate limit y caché del chatbot, estado OAuth (`oauth-state.service.js`, `oauth-callback-code.service.js`) | Medio-alto | Estado en memoria por proceso (R1) |
| E10 | Indirecto | `apps/analytics/greenalert_analytics/repository.py` | Medio | Repositorio aislado; nada fuera de Analytics cambia |
| E11 | Indirecto | Core (asignaciones por capas) + Notifications | Medio | Notifications ya entrega; el cambio está en asignaciones |

### 5.3 Interacción de escenarios

Si muchos escenarios indirectos distintos tocan el mismo componente, ese componente mezcla responsabilidades (baja cohesión).

| Componente | Escenarios indirectos que lo modifican | Lectura |
|---|---|---|
| Core: módulos por capas (moderación, asignaciones, sesiones en memoria) | E6, E8, E9, E11 | **Punto caliente**: principal candidato a refactorizar |
| Core: `identidad-federada` (hexagonal) | E7 | Cohesión adecuada |
| Assistant | E5 | Cohesión adecuada |
| Notifications | E6, E11 | Interacción esperada: ambos son "canales de entrega" |
| Analytics: repositorio | E10 | Cohesión adecuada |

**Conclusión SAAM:** los servicios extraídos y los módulos hexagonales absorben cada cambio en un solo lugar. Lo que queda por capas en el core concentra la interacción de escenarios, y coincide con el riesgo R1 y la deuda TD1.

### 5.4 Escenario comprobado: cambiar el motor de datos de Events

El cambio de Cassandra y Druid a MongoDB sirvió de prueba real de modificabilidad.

| Aspecto | Resultado |
|---|---|
| Componentes modificados | Adaptadores, configuración y pruebas de Events; caché del core (nuevo adaptador); Compose y scripts |
| Componentes sin cambios | Web, móvil, rutas y formatos JSON del core, Analytics, Assistant, Notifications |
| Lo que facilitó el cambio | Base por servicio (AA1), BFF (AA2) y outbox (AA4): nadie más conocía Cassandra ni Druid |
| Lo que lo dificultó | Events usaba el adaptador Druid directamente desde la aplicación. Se introdujo el puerto `IndicatorStore` |

| Decisión | Se gana | Se cede |
|---|---|---|
| Un motor documental para historial e indicadores | Menos contenedores (de 10 de datos a 2), arranque rápido, un respaldo menos | Escritura distribuida de Cassandra y OLAP columnar de Druid, que el volumen actual no necesita |
| Un servidor MongoDB para dos servicios | Operación simple | Punto único de fallo compartido: si cae, se detienen Analytics y Events. El core sigue creando reportes y la outbox guarda los hechos |
| Caché en memoria con revisión en MySQL | Sin otro motor, sin datos obsoletos entre réplicas | Cada réplica calienta su propia caché |

---

## 6. Análisis de riesgos arquitectónicos

Probabilidad (P) e impacto (I) de 1 a 3; exposición = P × I.

| ID | Riesgo | P | I | Exp. | Mitigación existente | Acción propuesta | Estado |
|---|---|---|---|---|---|---|---|
| R1 | Estado en memoria del core (contadores de `express-rate-limit`, rate limit del chatbot, `state` y códigos OAuth en `Map`, cachés locales) impide escalar a varias réplicas: los límites se multiplican por réplica y un callback OAuth puede llegar a otra réplica | 2 | 3 | **6** | Una réplica en Compose | Mover ese estado a un almacén compartido antes de escalar (Redis ya está soportado por el core) | Abierto |
| R2 | Dependencia `nodemailer 8.0.11` del core con aviso de severidad alta | 2 | 3 | **6** | En el stack integrado entrega Notifications (10.6.1) | Retirar el fallback de correo del core (TD3) | Mitigado parcialmente |
| R3 | Indicadores desactualizados si no se reconcilia | 3 | 2 | **6** | Endpoint de reconciliación con token de operador | Programar la reconciliación diaria y alertar si falla | Abierto |
| R4 | Correo duplicado si se pierde la respuesta del servicio tras entregar | 1 | 1 | 1 | Sin reintento cuando el servicio responde `entregado:false` | Clave de idempotencia por mensaje | Aceptado |
| R5 | Certificado TLS autofirmado | 3 | 3 | **9** en producción | Solo para laboratorio; HSTS y TLS 1.2+ listos | Certificado de una CA de confianza al desplegar | Abierto (despliegue) |
| R6 | Sin recuperación de MFA de autoservicio | 2 | 2 | 4 | Enrolamiento por operador | Procedimiento documentado de recuperación | Aceptado |
| R7 | Sin trazas ni métricas centralizadas entre servicios | 3 | 2 | **6** | `X-Correlation-ID` en outbox; healthchecks | Propagar correlationId a Assistant y Notifications; métricas Prometheus | Abierto |
| R8 | Rendimiento no validado con carga representativa | 2 | 2 | 4 | Límites de concurrencia y timeouts | Prueba de carga del mapa y del alta | Abierto |
| R9 | Altas con Cloudinary sin atomicidad global | 2 | 2 | 4 | Compensación lógica y limpieza best effort | Outbox para la limpieza remota | Aceptado |
| R10 | Proveedores remotos (OIDC Microsoft, SMTP real, FCM) sin verificar con credenciales reales | 2 | 2 | 4 | Pruebas con dobles; modos `json`/skipped | Prueba en preproducción con credenciales del equipo | Abierto |

---

## 7. Deuda técnica arquitectónica

### 7.1 Inventario

Clasificación según el cuadrante de Fowler: **deliberada/prudente** (se aceptó sabiendo el costo) o **accidental**. El *interés* es lo que cuesta cada mes no pagarla.

| ID | Deuda | Tipo | Interés (costo de no pagarla) | Principal (costo de pagarla) | Prioridad |
|---|---|---|---|---|---|
| TD1 | Módulos del core aún por capas: moderación, asignaciones, evidencias, alertas, notificaciones in-app | Accidental (heredada) | Cada cambio en esos módulos es caro y arriesgado (SAAM E8, E9, E11) | Alto: extracción hexagonal con contratos, módulo por módulo | Alta |
| TD2 | Motor offline del chatbot duplicado en core y Assistant | Deliberada/prudente | Dos lugares que mantener sincronizados | Bajo: retirar la copia del core cuando Assistant sea estable | Media |
| TD3 | Transporte de correo y push local duplicado en el core (incluye `nodemailer 8.0.11`) | Deliberada/prudente | Riesgo R2 y doble mantenimiento | Bajo | Alta (por R2) |
| TD4 | Estado en memoria por proceso en el core | Accidental | Bloquea el escalado horizontal (R1) | Medio | Alta antes de escalar |
| TD5 | `exifr` importado pero no declarado | Accidental (heredada) | La lectura EXIF nunca se ejecuta; se usa el fallback | Bajo | Media |
| TD6 | Copia histórica `apps/backend/Frontend` | Accidental (heredada) | Confusión y ruido en búsquedas | Bajo (se conserva por trazabilidad) | Baja |
| TD7 | Sin observabilidad distribuida | Deliberada (alcance académico) | Diagnóstico lento en fallos entre servicios (R7) | Medio | Media |
| TD8 | Reconciliación de indicadores manual | Deliberada/prudente | Riesgo R3 | Bajo-medio | Media |
| TD9 | Taxonomía de categorías con códigos antiguos y nuevos coexistiendo (migración 019) | Deliberada/prudente | Reglas duplicadas al clasificar | Medio | Baja |
| TD10 | Archivos demasiado grandes: `auth.controller.js` (1553 líneas), `FormularioReporte.jsx` (1473), `Dashboard.jsx` (1355), `Reports.jsx` (1016), `Profile.jsx` (1000), `reporte.controller.js` (822) | Accidental (heredada) | Cada cambio exige leer cientos de líneas; conflictos de fusión frecuentes; difícil de probar por partes | Medio: dividir por responsabilidad con pruebas previas (ver 8.4) | Media |
| TD11 | Cobertura baja del frontend: 8 archivos de prueba para 58 componentes y páginas | Accidental | Regresiones visuales y de flujo que solo se detectan a mano | Medio: priorizar formulario de reporte, autenticación y dashboard | Media |
| TD12 | Foto de perfil solo admite Cloudinary; las evidencias ya admiten disco local (`EVIDENCE_STORAGE=local`) | Deliberada/prudente | Sin credenciales de Cloudinary, el cambio de foto de perfil falla en local | Bajo: reutilizar el adaptador local | Baja |
| TD13 | Con almacenamiento local, eliminar una evidencia borra el registro pero deja el archivo en disco | Deliberada/prudente | Archivos huérfanos en `uploads/evidencias` (solo desarrollo y demo) | Bajo | Baja |

**Deuda pagada en esta fase** (evidencia en el código):

| Deuda | Cómo se pagó |
|---|---|
| `firebase-admin` usado sin declarar: push nunca funcionaba | Declarado en `apps/notifications/package.json` (14.5.1) |
| Clave de Gemini en la URL (queda en logs de proxies) | Assistant la envía en la cabecera `x-goog-api-key` |
| Sin análisis estático de seguridad en backend, Python ni Java | ESLint + `eslint-plugin-security`, Ruff (Bandit) y SpotBugs + FindSecBugs en CI |
| Código inalcanzable y funciones sin uso en el core | Eliminado tras revisión, con las pruebas en verde |
| Credenciales de proveedores repartidas en el core | Movidas a los servicios que las usan |

### 7.2 Gestión de la deuda

1. **Registro.** Cada deuda tiene un ID en esta tabla y una nota junto al código (por ejemplo, la sección "Deuda técnica registrada" de `apps/assistant/README.md` y `apps/notifications/README.md`).
2. **Priorización.** Se combina el interés con su relación con un riesgo: la deuda que alimenta un riesgo de exposición ≥ 6 se paga primero (TD3 → R2, TD4 → R1).
3. **Presupuesto.** Se reserva una parte fija de cada iteración (orientativamente, 20 %) para pagar deuda, en lugar de esperar a una "fase de limpieza".
4. **Prevención.** La CI falla ante hallazgos del análisis estático y ante regresiones de contrato. Las excepciones solo se admiten con justificación escrita en la misma línea.
5. **Criterio de cierre.** Una deuda se cierra cuando su código desaparece **y** las pruebas de contrato siguen en verde; nunca regenerando fixtures para ocultar diferencias.

---

## 8. Refactoring arquitectónico: cuándo y cómo

### 8.1 Cuándo refactorizar

Se refactoriza la arquitectura cuando aparece al menos una de estas señales, no por preferencia tecnológica:

| Señal | Ejemplo en GreenAlert |
|---|---|
| Un escenario de cambio frecuente toca muchos componentes (SAAM) | E8, E9 y E11 caen sobre el core por capas |
| Un riesgo de exposición alta depende de la estructura | R1 (estado en memoria), R2 (dependencia vulnerable duplicada) |
| Un proveedor o secreto se reparte por el sistema | Claves LLM y SMTP en el core antes de la extracción |
| El componente necesita escalar o desplegarse a otro ritmo | Cálculo de riesgo (CPU) separado en Analytics |
| El coste de las pruebas crece | Módulos hexagonales probados sin MySQL ni Express |

Y **no** se refactoriza cuando no hay pruebas que fijen el comportamiento actual, ni como efecto secundario de otra tarea.

### 8.2 Cómo: el procedimiento seguido

1. **Fijar el comportamiento antes de tocarlo.** Capturar contratos del código original: 8 de zonas de riesgo (`a79b6ba`), 33 de lectura (`6e6f5d1`) y 38 de creación (`2a4946b`). No se regeneran desde el código nuevo.
2. **Separar por puertos.** El dominio y los casos de uso no importan Express, mysql2, SDK ni `process.env`; reciben puertos por fábrica y se ensamblan en un *composition root* (`src/bootstrap/*`).
3. **Estrangular, no reescribir (Strangler Fig).** Copiar la responsabilidad a un servicio nuevo, enrutar a él por configuración, conservar la ruta antigua como *fallback* y retirarla solo cuando el nuevo camino sea estable.
4. **Conmutador y reversión.** Una variable de entorno activa el servicio nuevo; quitarla restaura el comportamiento anterior sin redesplegar los clientes.
5. **Verificar en cada paso.** Pruebas unitarias, de contrato, de integración con motores reales en Docker y análisis estático.

### 8.3 Refactorizaciones realizadas

| Refactorización | Motivo | Técnica | Evidencia |
|---|---|---|---|
| Zonas de riesgo → módulo hexagonal | Primera extracción de bajo riesgo (solo lectura) | Puertos reader/reloj/caché | 8 contratos originales |
| Lectura de reportes → hexagonal | Consultas repetidas y difíciles de probar | Puertos y adaptadores | 33 contratos |
| Creación de reportes → hexagonal | Regla de negocio central | Puertos writer/storage, compensación | 38 contratos |
| Chatbot → microservicio Assistant | Aislar proveedores LLM y escalar aparte | Strangler Fig + fallback | 11 pruebas del servicio + 4 del core; contenedor verificado |
| 5 motores → 2 (MySQL y MongoDB) | Coste operativo y arranque lento desproporcionados para el volumen real | Adaptadores sustituidos tras los puertos `EventStore` e `IndicatorStore`; API HTTP de Events sin cambios | Suite real de Events y validador global (ver [verificación](verificacion-final.md)) |
| Entrega de correo y push → microservicio Notifications | Aislar SMTP/FCM y declarar `firebase-admin` | Strangler Fig + fallback sin duplicados | 11 pruebas del servicio + 6 del core; contenedor verificado |
| Evidencias en disco local como alternativa a Cloudinary | Crear reportes con fotos sin credenciales de un proveedor externo | Nuevo adaptador del mismo puerto de almacenamiento, elegido en el *composition root* con `EVIDENCE_STORAGE=local`; el caso de uso no cambia | 3 pruebas del adaptador; los 38 contratos de creación siguen usando Cloudinary simulado |

### 8.4 Próximas refactorizaciones propuestas

| Orden | Refactorización | Paga | Precondición |
|---|---|---|---|
| 1 | Retirar los fallbacks duplicados del core | TD2, TD3, R2 | Operar Assistant y Notifications de forma estable |
| 2 | Llevar el estado en memoria del core a un almacén compartido | TD4, R1 | Pruebas con dos réplicas del core |
| 3 | Moderación → módulo hexagonal y, después, servicio | TD1 (parte), SAAM E8 | Capturar contratos de moderación antes de tocarla |
| 4 | Programar la reconciliación de indicadores y propagar `correlationId` | TD7, TD8, R3, R7 | — |
| 5 | Dividir `auth.controller.js` por flujo (registro, sesión, recuperación, OAuth/OIDC, perfil) y `FormularioReporte.jsx` en pasos y hooks | TD10 | Pruebas de los flujos de autenticación y del formulario antes de mover código (TD11) |

---

## 9. Conclusiones y siguientes decisiones

- **La arquitectura cumple los escenarios de mayor prioridad** de seguridad (S1–S5), disponibilidad (D1–D4) e integridad (I1–I2), con evidencia en pruebas automatizadas.
- **Los compromisos principales son conscientes y están documentados**: frescura de indicadores frente a resiliencia (T2), y disponibilidad durante la migración frente a duplicación (T4).
- **El punto débil es el core por capas** (tema de riesgo 1): concentra la interacción de escenarios SAAM y los riesgos R1 y R2. Es el foco de las próximas refactorizaciones.
- **Antes de producción** deben cerrarse R5 (certificado de confianza), R1 si se escala a varias réplicas, y R3/R7 (reconciliación programada y observabilidad).

### Trazabilidad

| Tema del curso | Sección |
|---|---|
| Análisis de riesgos arquitectónicos | 4.5, 4.6, 6 |
| Deuda técnica: identificación y gestión | 7 |
| Refactoring arquitectónico: cuándo y cómo | 8 |
| ATAM | 4 |
| SAAM | 5 |
| Escenarios de evaluación y árbol de utilidad | 3 |

Documentos relacionados: [arquitectura objetivo](arquitectura-objetivo.md), [decisiones](decisiones.md), [integración final](integracion-final.md), [verificación final](verificacion-final.md), [Assistant](../apps/assistant/README.md), [Notifications](../apps/notifications/README.md).
