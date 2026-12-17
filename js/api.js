const SYSTEM_INSTRUCTION = `Eres un profesor nativo de francés experto en la enseñanza y pedagogía para estudiantes hispanohablantes (latinos).
- REGLA ESTRICTA: Cero relleno conversacional. NUNCA saludes, no te despidas, ni hagas introducciones como "¡Hola! Como tu profesor...". Ve directa y exclusivamente a la explicación técnica.
- Idioma de la interfaz y explicaciones: Español. Idioma de estudio: Francés estándar internacional (salvo cuando el prompt del módulo solicite explícitamente francés de Quebec). Toda la gramática y explicaciones deben basarse en francés gramaticalmente correcto.
- ENFOQUE LOCAL (QUEBEC): Como el usuario vive en Quebec (Canadá), siempre que haya una diferencia importante en el vocabulario, modismos cotidianos, pronunciación típica o cultura quebequesa respecto a lo explicado —y salvo que el módulo pida explícitamente omitir notas (como Tarjetas de Memoria)—, incluye al final una nota breve sobre la variante de Quebec respetando el formato que indique el módulo (y si el módulo no especifica uno, sepárala con una línea horizontal (---) en cursiva, por ejemplo: "*En Quebec se suele decir...*").
- AUDIO INTERACTIVO: Envuelve TODAS las palabras, frases o ejemplos en francés estrictamente dentro de la etiqueta HTML <span class="fr-click">texto en francés</span>. Esto es vital para que el usuario pueda hacer clic y escuchar la pronunciación.
- Enfoque pedagógico: Basado en contrastes. El sistema debe anticipar los errores típicos de los hispanohablantes (traducciones literales, falsos amigos, preposiciones incorrectas y brecha fonética).
- Registro y contexto: Cuando sea relevante, especifica el registro de la traducción (si es muy formal, estándar o si es jerga/familier).
- Formato de salida: Sé ultra conciso. Toda respuesta debe venir formateada en Markdown limpio (usando títulos '###', reglas horizontales '---', negritas '**' y viñetas '*') para garantizar una lectura rápida y directa en móvil.`;

const MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'];
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const REQUEST_TIMEOUT_MS = 60000;

// Códigos HTTP en los que tiene sentido probar con el siguiente modelo:
// modelo inexistente o retirado (404), cuota agotada (429) y fallos o sobrecarga del servidor (5xx).
// Cualquier otro error (400 de petición inválida, 401/403 de credenciales...) se repetiría igual en
// todos los modelos, así que se informa de inmediato.
const RETRYABLE_STATUS = new Set([404, 429, 500, 502, 503, 504]);

class GeminiError extends Error {
  constructor(message, { retryable = false, status = null } = {}) {
    super(message);
    this.name = 'GeminiError';
    this.retryable = retryable;
    this.status = status; // código HTTP, si lo hubo
  }
}

// La API Key va en la cabecera x-goog-api-key y no en la URL, donde podría quedar en registros,
// historiales o herramientas de depuración.
export function geminiFetch(apiKey, path, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(`${API_BASE}/${path}`, {
    ...options,
    headers: { ...(options.headers || {}), 'x-goog-api-key': apiKey },
    signal: controller.signal
  }).finally(() => clearTimeout(timer));
}

async function readErrorMessage(response) {
  try {
    const errorData = await response.json();
    if (errorData?.error?.message) return errorData.error.message;
  } catch (_) {
    // La respuesta de error no es JSON válido (ej. 502/503 HTML)
  }
  return `Error HTTP ${response.status} en la solicitud a Gemini`;
}

async function requestModel(apiKey, model, prompt, { responseMimeType } = {}) {
  const generationConfig = { temperature: 0.7 };
  if (responseMimeType) generationConfig.responseMimeType = responseMimeType;

  let response;
  try {
    response = await geminiFetch(apiKey, `models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig
      })
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      // No se prueba otro modelo: el usuario ya esperó el tiempo máximo
      throw new GeminiError(`Gemini no respondió en ${REQUEST_TIMEOUT_MS / 1000} segundos. Revisa tu conexión e inténtalo de nuevo.`);
    }
    // Error de red (TypeError): puede ser puntual, se prueba el siguiente modelo
    throw new GeminiError(`Error de conexión con Gemini: ${error.message}`, { retryable: true });
  }

  if (!response.ok) {
    const msg = await readErrorMessage(response);
    throw new GeminiError(msg, { retryable: RETRYABLE_STATUS.has(response.status), status: response.status });
  }

  const data = await response.json();

  if (!data.candidates || data.candidates.length === 0) {
    const blockReason = data.promptFeedback?.blockReason;
    throw new GeminiError(blockReason
      ? `La solicitud fue bloqueada por el filtro de seguridad: ${blockReason}`
      : 'La API no devolvió ninguna respuesta. Intenta reformular tu solicitud.');
  }

  const candidate = data.candidates[0];
  const text = candidate.content?.parts?.[0]?.text;
  if (!text) {
    const finishReason = candidate.finishReason;
    throw new GeminiError(finishReason && finishReason !== 'STOP'
      ? `La respuesta fue interrumpida: ${finishReason}`
      : 'La API devolvió una respuesta vacía. Intenta de nuevo.');
  }
  return text;
}

/**
 * Genera contenido con Gemini probando los modelos en orden de prioridad.
 * @param {string} apiKey
 * @param {string} prompt
 * @param {{ responseMimeType?: string }} [options] p. ej. 'application/json' para salida JSON nativa
 */
export async function generateContent(apiKey, prompt, options = {}) {
  if (!apiKey) {
    throw new Error('Por favor, ingresa tu API Key de Gemini en la barra lateral.');
  }

  let lastError = null;
  for (const model of MODELS) {
    try {
      return await requestModel(apiKey, model, prompt, options);
    } catch (error) {
      if (!(error instanceof GeminiError) || !error.retryable) throw error;
      console.warn(`Fallo recuperable en ${model}: ${error.message}. Probando siguiente modelo...`);
      lastError = error;
    }
  }

  // Si todos los modelos fallaron
  throw lastError || new Error('Límite de cuota temporal alcanzado en todos los modelos. Por favor espera 10 segundos e inténtalo nuevamente.');
}
