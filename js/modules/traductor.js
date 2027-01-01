import { userText } from '../prompts.js';

export const traductorModule = {
  id: 'traductor',
  flashcardType: 'phrase',
  title: 'Traductor',
  icon: 'translate',
  description: 'Traducción natural entre español y francés con explicaciones contextuales y notas de Quebec.',
  inputs: [
    { id: 'input_texto', label: 'Texto en español o francés', type: 'textarea', placeholder: 'Escribe o pega el texto…' }
  ],
  adaptsToLevel: true,
  generatePrompt: (data) => `Traduce el siguiente texto entre español y francés:
${userText('texto_usuario', data.input_texto)}

Primero detecta el idioma del texto (español o francés). Si mezcla ambos, tradúcelo al idioma que falte.
Escribe obligatoriamente al inicio como título: ### <span class="material-symbols-outlined">translate</span> Traducción
1. Si el texto está en español: justo debajo del título, escribe la traducción al francés envuelta estrictamente en <span class="fr-click">...</span>. Debe sonar natural, como lo diría un nativo, no palabra por palabra. Si el texto es muy corto o ambiguo (o cambia según tu/vous o el contexto), da como máximo 2 traducciones, cada una en su propio párrafo, empezando por la más común, con una aclaración de pocas palabras en español (ej.: "(informal)", "(formal, con vous)").
2. Si el texto está en francés: justo debajo del título, escribe primero el texto original en francés envuelto en <span class="fr-click">...</span>; luego, en un párrafo aparte, la traducción natural al español.
Separa siempre el francés y el español con una línea en blanco para que no queden en la misma línea. No añadas saludos ni introducciones antes de la traducción.

Luego, genera la sección '### <span class="material-symbols-outlined">lightbulb</span> Consejos del Profesor' con 1 a 3 viñetas cortas, solo con lo que realmente aporte a ESTE texto: giros idiomáticos, falsos amigos, diferencias gramaticales con el español o el registro.
REGLA ESTRICTA DE FORMATO: En Consejos del Profesor, NUNCA uses comillas invertidas (\` \`) para resaltar palabras o frases en francés. En su lugar, usa negritas y envuélvelas estrictamente en <span class="fr-click">...</span> para que el usuario pueda hacer clic y escucharlas.`
};
