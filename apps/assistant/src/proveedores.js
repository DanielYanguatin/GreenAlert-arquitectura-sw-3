// Proveedores LLM remotos (opcionales). Sin clave configurada se omiten y el motor offline responde.
// Las claves solo viven en este servicio: el core ya no necesita GROQ_API_KEY ni GEMINI_API_KEY.

const fetchJson = async (fetchImpl, url, options) => {
  const response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(4000) });
  if (!response.ok) return null;
  return response.json();
};

export const createProveedores = ({ env = process.env, fetchImpl = fetch } = {}) => {
  const tryGroq = async ({ mensaje, contexto }) => {
    if (!env.GROQ_API_KEY) return null;
    const json = await fetchJson(fetchImpl, 'https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env.GROQ_MODEL || 'llama-3.1-8b-instant',
        messages: [
          { role: 'system', content: 'Responde como asistente ambiental de Green Alert. Mantén formato breve y accionable.' },
          { role: 'user', content: JSON.stringify({ mensaje, contexto }) },
        ],
        temperature: 0.2,
      }),
    }).catch(() => null);
    const respuesta = json?.choices?.[0]?.message?.content?.trim();
    return respuesta ? { respuesta, fuente: 'groq' } : null;
  };

  const tryGemini = async ({ mensaje, contexto }) => {
    if (!env.GEMINI_API_KEY) return null;
    const model = encodeURIComponent(env.GEMINI_MODEL || 'gemini-1.5-flash');
    const json = await fetchJson(
      fetchImpl,
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ parts: [{ text: JSON.stringify({ mensaje, contexto }) }] }] }),
      }
    ).catch(() => null);
    const respuesta = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return respuesta ? { respuesta, fuente: 'gemini' } : null;
  };

  return { generar: async (input) => (await tryGroq(input)) || (await tryGemini(input)) };
};
