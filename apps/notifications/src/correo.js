// Canal de correo. Mismas variables EMAIL_* y mismo comportamiento que el core
// (EMAIL_TRANSPORT=json evita envíos reales en laboratorio).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const leerConfigCorreo = (env = process.env) => {
  const config = {
    host: env.EMAIL_HOST,
    port: Number(env.EMAIL_PORT),
    user: env.EMAIL_USER,
    pass: env.EMAIL_PASS,
    from: env.EMAIL_FROM,
    transport: env.EMAIL_TRANSPORT,
  };
  const faltantes = ['host', 'port', 'user', 'pass', 'from'].filter((k) => !config[k]);
  if (faltantes.length) {
    throw new Error(`Variables no configuradas: ${faltantes.map((k) => `EMAIL_${k.toUpperCase()}`).join(', ')}`);
  }
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw new Error('EMAIL_PORT debe ser un número entre 1 y 65535');
  }
  if (!EMAIL_RE.test(config.from)) throw new Error('EMAIL_FROM debe ser un correo válido');
  return config;
};

export const esCorreoValido = (value) => typeof value === 'string' && value.length <= 254 && EMAIL_RE.test(value);

export const createCorreo = ({ config, createTransport }) => {
  const transporter = config.transport === 'json'
    ? createTransport({ jsonTransport: true })
    : createTransport({
      host: config.host,
      port: config.port,
      secure: config.port === 465,
      auth: { user: config.user, pass: config.pass },
    });

  return {
    enviar: async ({ to, subject, html }) => {
      const info = await transporter.sendMail({ from: config.from, to, subject, html });
      return { messageId: info?.messageId ?? null };
    },
    verificar: () => transporter.verify(),
  };
};
