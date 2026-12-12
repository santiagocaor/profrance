const SYSTEM_INSTRUCTION = `Eres un profesor nativo de francés experto en la enseñanza y pedagogía para estudiantes hispanohablantes (latinos).
- REGLA ESTRICTA: Cero relleno conversacional. NUNCA saludes, no te despidas, ni hagas introducciones como "¡Hola! Como tu profesor...". Ve directa y exclusivamente a la explicación técnica.
- Idioma de la interfaz y explicaciones: Español. Idioma de estudio: Francés estándar internacional (salvo cuando el prompt del módulo solicite explícitamente francés de Quebec). Toda la gramática y explicaciones deben basarse en francés gramaticalmente correcto.
- ENFOQUE LOCAL (QUEBEC): Como el usuario vive en Quebec (Canadá), siempre que haya una diferencia importante en el vocabulario, modismos cotidianos, pronunciación típica o cultura quebequesa respecto a lo explicado —y salvo que el módulo pida explícitamente omitir notas (como Tarjetas de Memoria)—, incluye al final una nota breve sobre la variante de Quebec respetando el formato que indique el módulo (y si el módulo no especifica uno, sepárala con una línea horizontal (---) en cursiva, por ejemplo: "*En Quebec se suele decir...*").
- AUDIO INTERACTIVO: Envuelve TODAS las palabras, frases o ejemplos en francés estrictamente dentro de la etiqueta HTML <span class="fr-click">texto en francés</span>. Esto es vital para que el usuario pueda hacer clic y escuchar la pronunciación.
- Enfoque pedagógico: Basado en contrastes. El sistema debe anticipar los errores típicos de los hispanohablantes (traducciones literales, falsos amigos, preposiciones incorrectas y brecha fonética).
- Registro y contexto: Cuando sea relevante, especifica el registro de la traducción (si es muy formal, estándar o si es jerga/familier).
- Formato de salida: Sé ultra conciso. Toda respuesta debe venir formateada en Markdown limpio (usando títulos '###', reglas horizontales '---', negritas '**' y viñetas '*') para garantizar una lectura rápida y directa en móvil.`;

const MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'];

export async function generateContent(apiKey, prompt) {
  if (!apiKey) {
    throw new Error('Por favor, ingresa tu API Key de Gemini en la barra lateral.');
  }

  let lastError = null;

  // Intenta con los modelos disponibles en orden de prioridad
  for (const model of MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const payload = {
      systemInstruction: {
        parts: [{ text: SYSTEM_INSTRUCTION }]
      },
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.7,
      }
    };

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        let msg = `Error HTTP ${response.status} en la solicitud a Gemini`;
        try {
          const errorData = await response.json();
          if (errorData?.error?.message) {
            msg = errorData.error.message;
          }
        } catch (_) {
          // La respuesta de error no es JSON válido (ej. 502/503 HTML)
        }

        // Fallar rápido si la API Key es inválida o no tiene permisos
        if (
          response.status === 401 ||
          response.status === 403 ||
          /api key not valid|api_key_invalid/i.test(msg)
        ) {
          throw new Error(msg);
        }

        console.warn(`Aviso en ${model} (${response.status}): ${msg}. Probando siguiente modelo...`);
        lastError = new Error(msg);
        continue; // Conmutar automáticamente al siguiente modelo
      }

      const data = await response.json();

      if (!data.candidates || data.candidates.length === 0) {
        const blockReason = data.promptFeedback?.blockReason;
        throw new Error(blockReason
          ? `La solicitud fue bloqueada por el filtro de seguridad: ${blockReason}`
          : 'La API no devolvió ninguna respuesta. Intenta reformular tu solicitud.');
      }

      const candidate = data.candidates[0];
      if (!candidate.content?.parts?.[0]?.text) {
        const finishReason = candidate.finishReason;
        throw new Error(finishReason && finishReason !== 'STOP'
          ? `La respuesta fue interrumpida: ${finishReason}`
          : 'La API devolvió una respuesta vacía. Intenta de nuevo.');
      }

      return candidate.content.parts[0].text;
    } catch (error) {
      lastError = error;
      // No reintentar otros modelos si es un error definitivo de credenciales o filtro de seguridad
      if (
        /api key not valid|api_key_invalid|filtro de seguridad/i.test(error.message || '')
      ) {
        throw error;
      }
      // Si es error de cuota, modelo no disponible, sobrecarga o error de red, probar siguiente modelo
      if (
        error instanceof TypeError ||
        /quota|limit|exceeded|not found|not supported|overloaded|unavailable|503|502|429/i.test(error.message || '')
      ) {
        console.warn(`Fallo recuperable en ${model}: ${error.message}. Probando siguiente modelo...`);
        continue;
      }
      throw error;
    }
  }

  // Si todos los modelos fallaron
  throw lastError || new Error('Límite de cuota temporal alcanzado en todos los modelos. Por favor espera 10 segundos e inténtalo nuevamente.');
}
