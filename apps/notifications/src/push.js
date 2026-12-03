// Canal push (Firebase Cloud Messaging). El core resuelve los tokens del usuario (MySQL) y los envía;
// este servicio entrega y devuelve qué tokens son inválidos para que el core los desactive.

const normalizePrivateKey = (value) => (value ? String(value).replace(/\\n/g, '\n') : value);

export const leerCredencialesFirebase = (env = process.env) => {
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      const parsed = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
      return { projectId: parsed.project_id, clientEmail: parsed.client_email, privateKey: normalizePrivateKey(parsed.private_key) };
    } catch {
      return null;
    }
  }
  if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) return null;
  return {
    projectId: env.FIREBASE_PROJECT_ID,
    clientEmail: env.FIREBASE_CLIENT_EMAIL,
    privateKey: normalizePrivateKey(env.FIREBASE_PRIVATE_KEY),
  };
};

// Carga firebase-admin solo si hay credenciales. Sin ellas el canal queda deshabilitado (skipped).
export const crearMessagingFirebase = async (credentials) => {
  if (!credentials) return null;
  const { initializeApp, getApps, cert } = await import('firebase-admin/app');
  const { getMessaging } = await import('firebase-admin/messaging');
  const app = getApps().length ? getApps()[0] : initializeApp({ credential: cert(credentials) });
  return getMessaging(app);
};

const INVALID_TOKEN_CODES = new Set([
  'messaging/invalid-registration-token',
  'messaging/registration-token-not-registered',
  'messaging/invalid-argument',
]);
const isInvalidTokenError = (error) => INVALID_TOKEN_CODES.has(error?.code || error?.errorInfo?.code || '');

const toStringData = (data = {}) => Object.fromEntries(
  Object.entries(data)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([key, value]) => [key, String(value)])
);

export const createPush = ({ messaging }) => ({
  habilitado: () => Boolean(messaging),
  enviar: async ({ tokens, titulo, mensaje, data }) => {
    if (!messaging || tokens.length === 0) return { sent: 0, failed: 0, skipped: true, invalidTokens: [] };
    let sent = 0;
    let failed = 0;
    const invalidTokens = [];
    for (const token of tokens) {
      try {
        await messaging.send({ token, notification: { title: titulo, body: mensaje }, data: toStringData(data) });
        sent += 1;
      } catch (error) {
        failed += 1;
        if (isInvalidTokenError(error)) invalidTokens.push(token);
      }
    }
    return { sent, failed, skipped: false, invalidTokens };
  },
});
