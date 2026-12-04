// Datos ficticios para la demostración. Se ejecuta con `npm run infra:final:demo` (dentro de backend-prod).
// - Solo inserta: se niega si la base ya tiene reportes o cuentas demo. No borra ni modifica datos ajenos.
// - Los reportes pasan por el caso de uso real (validación, asignación a entidades, alertas y outbox).
// - No envía correos: las cuentas se crean ya verificadas y usan el dominio reservado .test.
// La última línea de stdout es un JSON con las cuentas; scripts/infra-final.mjs lo guarda en .local/demo.
import { randomUUID } from 'node:crypto';
import pool from '../src/config/database.js';
import { hashPassword } from '../src/modules/identidad/adapters/outbound/passwords.js';
import { adminMfa } from '../src/bootstrap/admin-mfa.js';
import { crearReporte } from '../src/bootstrap/reportes-creacion.js';
import { outbox, reconcile } from '../src/bootstrap/integracion.js';
import { ReporteModel } from '../src/models/reporte.model.js';
import { crearNotificacion } from '../src/controllers/notificacion.controller.js';
import { LikeModel } from '../src/models/like.model.js';

const password = process.env.DEMO_PASSWORD ?? '';
if (password.length < 15) throw new Error('DEMO_PASSWORD debe tener al menos 15 caracteres. Usa npm run infra:final:demo.');

// [alias, nombre, apellido, rol, código de entidad]
const USUARIOS = [
  ['ciudadana', 'Laura', 'Demo', 'ciudadano'],
  ['ciudadano', 'Andres', 'Demo', 'ciudadano'],
  ['vecina', 'Marta', 'Demo', 'ciudadano'],
  ['moderador', 'Camilo', 'Demo', 'moderador'],
  ['admin', 'Sofia', 'Demo', 'admin'],
  ['bomberos', 'Equipo', 'Bomberos', 'entidad', 'bomberos'],
  ['corpoamazonia', 'Equipo', 'Corpoamazonia', 'entidad', 'corpoamazonia'],
  ['alcaldia', 'Equipo', 'Alcaldia', 'entidad', 'alcaldia_servicios_publicos'],
];

const MUNICIPIOS = {
  Mocoa: [1.1466, -76.6464],
  'Puerto Asís': [0.5133, -76.4958],
  Villagarzón: [1.0289, -76.6164],
  Orito: [0.6667, -76.8731],
  Sibundoy: [1.2033, -76.9192],
};

// [días de antigüedad, municipio, categoría, subcategoría, severidad, estado, título, descripción]
const REPORTES = [
  [1, 'Mocoa', 'avalanchas_fluviotorrenciales', 'Creciente súbita', 'critico', 'en_proceso', 'Creciente súbita cerca del barrio', 'El nivel del río subió rápidamente tras la lluvia y arrastra troncos.'],
  [2, 'Mocoa', 'avalanchas_fluviotorrenciales', 'Deslizamiento de tierra', 'alto', 'en_proceso', 'Deslizamiento sobre la vía', 'Tierra y rocas ocupan un carril de la vía de acceso.'],
  [3, 'Mocoa', 'avalanchas_fluviotorrenciales', 'Derrumbe de talud', 'alto', 'en_proceso', 'Talud inestable junto a viviendas', 'Se observan grietas nuevas en la parte alta del talud.'],
  [4, 'Mocoa', 'residuos', 'Basura en vía pública', 'medio', 'pendiente', 'Basura acumulada en la esquina', 'Las bolsas llevan varios días sin recolección.'],
  [6, 'Mocoa', 'agua', 'Aguas residuales', 'alto', 'en_proceso', 'Aguas residuales en la quebrada', 'Una tubería rota descarga directamente en la quebrada.'],
  [9, 'Mocoa', 'ruido', null, 'bajo', 'resuelto', 'Ruido nocturno constante', 'Maquinaria en funcionamiento después de las diez de la noche.'],
  [38, 'Mocoa', 'avalanchas_fluviotorrenciales', 'Represamiento de río', 'alto', 'resuelto', 'Represamiento por palizada', 'Troncos y ramas bloquean parte del cauce.'],
  [45, 'Mocoa', 'residuos', 'Escombros', 'bajo', 'resuelto', 'Escombros en el andén', 'Restos de construcción impiden el paso peatonal.'],
  [1, 'Puerto Asís', 'suelo', 'Derrame de combustible', 'critico', 'pendiente', 'Derrame de combustible en la carretera', 'Mancha extensa de combustible con olor fuerte.'],
  [5, 'Puerto Asís', 'agua', 'Vertimiento industrial', 'alto', 'en_proceso', 'Agua con espuma en el caño', 'El agua presenta espuma y cambio de color desde la mañana.'],
  [7, 'Puerto Asís', 'deforestacion', 'Tala ilegal', 'alto', 'en_proceso', 'Tala reciente en zona boscosa', 'Se escuchan motosierras y hay árboles cortados junto al camino.'],
  [12, 'Puerto Asís', 'residuos', 'Vertedero ilegal', 'medio', 'resuelto', 'Vertedero a cielo abierto', 'Se arrojan residuos en un lote sin cerramiento.'],
  [41, 'Puerto Asís', 'aire', 'Olores ofensivos', 'medio', 'resuelto', 'Olores ofensivos en la tarde', 'El olor se intensifica después del mediodía.'],
  [50, 'Puerto Asís', 'deforestacion', 'Tala ilegal', 'medio', 'resuelto', 'Claro nuevo en el bosque', 'Se abrió un claro de tamaño considerable.'],
  [2, 'Villagarzón', 'aire', 'Quema a cielo abierto', 'alto', 'en_proceso', 'Quema a cielo abierto', 'Humo denso visible desde el casco urbano.'],
  [8, 'Villagarzón', 'incendios_forestales', null, 'critico', 'resuelto', 'Incendio forestal activo en ladera', 'Llamas avanzando por la ladera con viento.'],
  [10, 'Villagarzón', 'agua', 'Microplásticos', 'bajo', 'pendiente', 'Plásticos en la orilla del río', 'Fragmentos de plástico acumulados en la orilla.'],
  [36, 'Villagarzón', 'aire', 'Material particulado', 'medio', 'resuelto', 'Polvo constante por obra', 'El polvo entra a las viviendas cercanas.'],
  [3, 'Orito', 'suelo', 'Derrame de químicos', 'alto', 'en_proceso', 'Líquido desconocido en el suelo', 'Recipientes abiertos con un líquido de olor penetrante.'],
  [11, 'Orito', 'suelo', 'Contaminación por minería', 'alto', 'en_proceso', 'Remoción de suelo junto al río', 'Maquinaria remueve material en la ribera.'],
  [15, 'Orito', 'residuos', 'Residuos peligrosos', 'alto', 'resuelto', 'Residuos peligrosos abandonados', 'Canecas sin rotular abandonadas junto a la vía.'],
  [55, 'Orito', 'suelo', 'Erosión severa', 'medio', 'resuelto', 'Erosión en el borde del camino', 'El borde del camino perdió cerca de un metro.'],
  [4, 'Sibundoy', 'agua', 'Algas nocivas', 'medio', 'pendiente', 'Capa verde en la laguna', 'La superficie está cubierta por una capa verde con mal olor.'],
  [13, 'Sibundoy', 'luminica', null, 'bajo', 'rechazado', 'Luz intensa en la calle', 'Un reflector apunta hacia las ventanas.'],
  [18, 'Sibundoy', 'residuos', 'Basura en vía pública', 'medio', 'resuelto', 'Contenedor desbordado', 'El contenedor de la plaza está desbordado.'],
  [22, 'Sibundoy', 'deforestacion', 'Tala ilegal', 'medio', 'en_proceso', 'Árboles marcados para corte', 'Varios árboles nativos aparecen marcados con pintura.'],
];

const COMENTARIOS = {
  resuelto: 'La entidad atendió el caso y se verificó la solución.',
  rechazado: 'No corresponde a un riesgo ambiental según la información enviada.',
};
// Transiciones posteriores al alta: todo reporte resuelto pasó antes por en_proceso.
const TRANSICIONES = { pendiente: [], en_proceso: ['en_proceso'], resuelto: ['en_proceso', 'resuelto'], rechazado: ['rechazado'] };
const ATENCION = { en_proceso: 'en_atencion', resuelto: 'atendido' };

const lock = await pool.getConnection();
try {
  // Admite cuentas previas (p. ej. el superadministrador local), pero no reportes ni cuentas demo ya cargadas.
  const [[previo]] = await lock.query(
    "SELECT (SELECT COUNT(*) FROM usuarios WHERE email LIKE '%@demo.greenalert.test') AS demo, (SELECT COUNT(*) FROM reportes) AS reportes");
  if (Number(previo.demo) || Number(previo.reportes)) {
    throw new Error(`La base ya contiene ${previo.demo} cuentas demo y ${previo.reportes} reportes; los datos de demo solo se cargan una vez sobre una base sin reportes.`);
  }
  // Mismo bloqueo que el worker de la outbox: nada se publica hasta repartir las fechas de los hechos.
  const [[adquirido]] = await lock.query("SELECT GET_LOCK(CONCAT(DATABASE(), ':outbox'), 30) AS ok");
  if (Number(adquirido.ok) !== 1) throw new Error('La outbox está ocupada; reintenta.');

  const passwordHash = await hashPassword(password);
  const cuentas = {};
  for (const [alias, nombre, apellido, rol, entidad = null] of USUARIOS) {
    const email = `${alias}@demo.greenalert.test`;
    // El administrador queda en nivel «ámbito»: el superadministrador conserva su inicialización controlada.
    const [alta] = await pool.execute(
      `INSERT INTO usuarios (uuid, nombre, apellido, email, password_hash, rol, nivel_admin, id_entidad, activo, email_verificado)
       VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT id_entidad FROM entidades WHERE codigo = ?), 1, 1)`,
      [randomUUID(), nombre, apellido, email, passwordHash, rol, rol === 'admin' ? 'ambito' : null, entidad]);
    cuentas[alias] = { id: alta.insertId, email, rol };
  }
  if (adminMfa) {
    const { secret, uri } = await adminMfa.provision(cuentas.admin.id);
    Object.assign(cuentas.admin, { totpSecret: secret, totpUri: uri });
  }

  const ciudadanos = [cuentas.ciudadana, cuentas.ciudadano, cuentas.vecina];
  const dias = new Set();
  const fecharHecho = async (uuid, minutos) => {
    const fecha = new Date(Date.now() - minutos * 60000).toISOString();
    dias.add(fecha.slice(0, 10));
    await pool.execute(
      "UPDATE integration_outbox SET payload = JSON_SET(payload, '$.occurredAt', ?) WHERE report_uuid = ? ORDER BY id DESC LIMIT 1",
      [fecha, uuid]);
  };

  for (const [i, [diasAtras, municipio, categoria, subcategoria, severidad, estado, titulo, descripcion]] of REPORTES.entries()) {
    const autor = ciudadanos[i % ciudadanos.length];
    const [lat, lng] = MUNICIPIOS[municipio];
    // Desplazamiento determinista (hasta ~1 km) para que los marcadores no se superpongan.
    const { reporte } = await crearReporte({
      user: { sub: autor.id, rol: 'ciudadano' },
      body: {
        tipo_contaminacion: categoria, subcategoria, nivel_severidad: severidad, titulo, descripcion,
        direccion: `Sector de demostración ${i + 1}`, municipio, departamento: 'Putumayo',
        latitud: lat + ((i % 5) - 2) * 0.004, longitud: lng + ((i % 3) - 1) * 0.005,
      },
    });
    const minutos = diasAtras * 1440 + i * 17;
    await fecharHecho(reporte.uuid, minutos);

    const transiciones = TRANSICIONES[estado];
    let ultimo = minutos;
    for (const [paso, siguiente] of transiciones.entries()) {
      ultimo = Math.round(minutos * (1 - (paso + 1) / (transiciones.length + 1)));
      await ReporteModel.update(reporte.id_reporte, {
        estado: siguiente, ...(COMENTARIOS[siguiente] && { comentario_moderacion: COMENTARIOS[siguiente] }),
      });
      await fecharHecho(reporte.uuid, ultimo);
    }
    if (ATENCION[estado]) {
      await pool.execute("UPDATE reporte_entidades SET estado_atencion = ? WHERE id_reporte = ? AND tipo_asignacion = 'principal'",
        [ATENCION[estado], reporte.id_reporte]);
    }
    await pool.execute('UPDATE reporte_entidades SET asignado_at = DATE_SUB(NOW(), INTERVAL ? MINUTE) WHERE id_reporte = ?', [minutos, reporte.id_reporte]);
    await pool.execute('UPDATE alertas_entidad SET created_at = DATE_SUB(NOW(), INTERVAL ? MINUTE) WHERE id_reporte = ?', [minutos, reporte.id_reporte]);
    await pool.execute('UPDATE notificaciones SET created_at = DATE_SUB(NOW(), INTERVAL ? MINUTE) WHERE referencia_uuid = ?', [minutos, reporte.uuid]);
    for (const usuario of ciudadanos.slice(0, i % 3)) {
      await LikeModel.toggle(reporte.id_reporte, usuario.id);
    }
    // Al final: las operaciones anteriores actualizan updated_at.
    await pool.execute(
      `UPDATE reportes SET created_at = DATE_SUB(NOW(), INTERVAL ? MINUTE), updated_at = DATE_SUB(NOW(), INTERVAL ? MINUTE),
       vistas = ? WHERE id_reporte = ?`, [minutos, ultimo, 5 + (i * 7) % 40, reporte.id_reporte]);
  }
  // Aviso al autor, con el mismo contenido que genera la moderación al cambiar el estado.
  const [moderados] = await pool.query("SELECT uuid, id_usuario, titulo, estado, updated_at FROM reportes WHERE estado <> 'pendiente'");
  for (const reporte of moderados) {
    const aviso = await crearNotificacion({
      id_usuario: reporte.id_usuario, tipo: 'reporte_estado',
      titulo: `Tu reporte cambio a "${reporte.estado}"`,
      mensaje: `El reporte "${reporte.titulo}" ahora esta en estado: ${reporte.estado}.`,
      referencia_tipo: 'reporte', referencia_uuid: reporte.uuid, link: `/reports/${reporte.uuid}`,
    });
    if (aviso) await pool.execute('UPDATE notificaciones SET created_at = ? WHERE uuid = ?', [reporte.updated_at, aviso.uuid]);
  }
  await lock.query("SELECT RELEASE_LOCK(CONCAT(DATABASE(), ':outbox'))");

  // Publicar los hechos y reconstruir los indicadores de los días afectados.
  let pendientes = 1;
  for (let intento = 0; intento < 30 && pendientes; intento++) {
    await outbox.drain().catch(() => {});
    const [[fila]] = await pool.query('SELECT COUNT(*) AS n FROM integration_outbox WHERE delivered_at IS NULL');
    pendientes = Number(fila.n);
    if (pendientes) await new Promise((resolve) => { setTimeout(resolve, 1000); });
  }
  if (pendientes) {
    console.error(`Quedan ${pendientes} hechos en la outbox: el core los reintentará. Los indicadores no se reconciliaron.`);
  } else {
    for (const dia of [...dias].sort()) await reconcile(dia);
  }
  console.error(`Creados ${USUARIOS.length} usuarios y ${REPORTES.length} reportes; ${dias.size} días de indicadores.`);
  console.log(JSON.stringify(cuentas));
} finally {
  await lock.query("SELECT RELEASE_LOCK(CONCAT(DATABASE(), ':outbox'))").catch(() => {});
  lock.release();
  await pool.end();
}
