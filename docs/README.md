# Documentación de GreenAlert 3.0

Índice de la documentación vigente, ordenado por lo que evalúa la materia de Arquitectura de Software. Para instalar y ejecutar el sistema, empezar por el [README principal](../README.md).

## 1. Arquitectura y evaluación

| Documento | Contenido |
|---|---|
| **[Evaluación arquitectónica](evaluacion-arquitectonica.md)** | Documento central: vista de componentes, atributos de calidad, árbol de utilidad, ATAM, SAAM, riesgos, deuda técnica y refactoring |
| [Decisiones técnicas](decisiones.md) | Decisiones tomadas, motivo y consecuencias |
| [Arquitectura objetivo](arquitectura-objetivo.md) | Hacia dónde evoluciona el core y qué falta extraer |
| [Plan de migración por fases](plan-migracion.md) | Etapas de la extracción hexagonal y su estado |
| [Diagrama hexagonal](hexagonal-integracion.mmd) | Puertos y adaptadores del core (Mermaid) |

## 2. Microservicios

Cada servicio documenta su API, configuración y deuda propia en su carpeta:

| Servicio | Tecnología | Documentación |
|---|---|---|
| Core (BFF) | Node, Express, MySQL | [apps/backend/README.md](../apps/backend/README.md) y [OpenAPI](../apps/backend/docs/openapi.yaml) |
| Analytics | Python, FastAPI, MongoDB | [apps/analytics/README.md](../apps/analytics/README.md) |
| Events | Java, Spring Boot, MongoDB | [apps/events/README.md](../apps/events/README.md) |
| Assistant | Node | [apps/assistant/README.md](../apps/assistant/README.md) |
| Notifications | Node | [apps/notifications/README.md](../apps/notifications/README.md) |
| Web | React, Vite | [apps/frontend/README.md](../apps/frontend/README.md) |
| Móvil | React Native, Expo | [apps/mobile/README.md](../apps/mobile/README.md) y [compilación Android](compilacion-android-local.md) |

## 3. Módulos hexagonales y contratos

Cada extracción tiene dos documentos: el contrato capturado **antes** del refactor y la descripción de la estructura resultante.

| Módulo | Contrato previo | Implementación |
|---|---|---|
| Zonas de riesgo | [contrato-zonas-riesgo.md](contrato-zonas-riesgo.md) | [piloto-hexagonal-zonas-riesgo.md](piloto-hexagonal-zonas-riesgo.md) |
| Lectura de reportes | [contrato-consulta-reportes.md](contrato-consulta-reportes.md) | [hexagonal-reportes-lectura.md](hexagonal-reportes-lectura.md) |
| Creación de reportes | [contrato-creacion-reportes.md](contrato-creacion-reportes.md) | [hexagonal-reportes-creacion.md](hexagonal-reportes-creacion.md) |
| Autenticación | [contrato-autenticacion-seguridad.md](contrato-autenticacion-seguridad.md) | [seguridad-critica.md](seguridad-critica.md) |

## 4. API, configuración y dependencias

- [Inventario de endpoints](endpoints.md): generado con `npm run docs:inventory`.
- [Variables de entorno](variables-entorno.md): nombres por servicio, sin valores.
- [Dependencias y versiones](dependencias.md).
- [Integración final](integracion-final.md): manual del stack con Docker, migraciones y MFA administrativa.

## 5. Calidad, pruebas y verificación

- [Verificación final](verificacion-final.md): resultados más recientes, incluida la reducción a dos motores.
- [Validación real de MySQL](validacion-mysql.md): 51 comprobaciones por motor y stack completo.
- [evidencias-integracion/](evidencias-integracion/): salidas de los validadores (JSON y texto).
- Análisis estático de seguridad: tabla de herramientas en el [README principal](../README.md#análisis-estático-de-seguridad).

## 6. Historia del proyecto

Documentos de fases anteriores, útiles para entender cómo llegó el proyecto a su estado actual. Sus datos describen el momento en que se escribieron.

- [Procedencia](procedencia.md): consolidación de los repositorios originales de backend y frontend.
- [Auditoría inicial](estado-actual.md), [inventario funcional inicial](funcionalidades.md) e [informe de verificación de esa fase](verificacion.md).
- El historial completo de commits (aprox. 385) está en el repositorio anterior del equipo, `Akczul/Green-Alert-3.0`; este repositorio parte de un primer commit con el estado consolidado.

## 7. Entregables

- [entrega/](entrega/): informe (HTML, PDF y Word) y presentación de la sustentación.

## Archivo histórico

[historico/](historico/) guarda documentos de la **materia anterior** (instructivo de Programación Avanzada con cinco motores: MySQL, MongoDB, Cassandra, Redis y Druid). **No describen la versión actual**, que usa solo MySQL y MongoDB, y no forman parte de la evaluación de esta materia:

- `auditoria-cumplimiento-oficial.md` y `plan-cumplimiento-final.md`: auditoría y plan frente al instructivo anterior.
- `cumplimiento-docente.md` y `trazabilidad-integracion.md`: matrices de cumplimiento de ese instructivo.
- `diccionario-cinco-motores.md`: modelo de datos de los cinco motores.
- `diagramas-integracion.mmd`: diagrama con Cassandra, Redis y Druid.
