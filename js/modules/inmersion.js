import { userText } from '../prompts.js';

// Retirado del menú (enero 2027): el Analizador de Texto hace ahora sus preguntas de comprensión.
// Se conserva solo para abrir las lecciones guardadas con él.
export const inmersionModule = {
  id: 'inmersion',
  retired: true,
  title: 'Taller de Inmersión Textual',
  icon: 'article',
  adaptsToLevel: true,
  practice: true,
  description: 'Análisis de artículos y textos reales.',
  inputs: [
    { id: 'input_texto', label: 'Artículo o Texto en Francés', type: 'textarea', placeholder: 'Pega un artículo aquí...' }
  ],
  generatePrompt: (data) => `Analiza el siguiente texto en francés:
${userText('texto_usuario', data.input_texto)}
No lo traduzcas completo. Devuelve:
### <span class="material-symbols-outlined">auto_stories</span> Desglose de Inmersión
1. Las 5 expresiones idiomáticas o verbos compuestos más útiles del texto, cada uno envuelto en <span class="fr-click">...</span> y explicado en español en una línea.
2. Alerta de 'Falsos Amigos' presentes en el texto. Si no hay, omite este punto.

### <span class="material-symbols-outlined">help</span> Preguntas de comprensión
3 preguntas numeradas, formuladas en francés (envueltas en <span class="fr-click">...</span>), para que yo las responda en francés. NO escribas aquí las respuestas.

### <span class="material-symbols-outlined">check_circle</span> Respuestas
Una respuesta modelo breve en francés para cada pregunta, numeradas igual y envueltas en <span class="fr-click">...</span>, indicando en español la parte del texto que la justifica. Esta sección debe ser la última de la respuesta.`
};
