import { userText } from '../prompts.js';

export const chatModule = {
  id: 'chat',
  usesLevelGuide: true,
  fixedInputPanel: true,
  title: 'Simulador de Conversación',
  icon: 'forum',
  description: 'Chat interactivo con corrección en tiempo real.',
  inputs: [
    { id: 'input_nivel', label: 'Nivel', type: 'select', options: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] },
    { id: 'input_tema', label: 'Tema de la charla', type: 'text', placeholder: 'Ej: Hablar sobre pasatiempos' }
  ],
  generatePrompt: (data) => `Actúa como un hablante nativo de francés de Quebec y entabla un diálogo conmigo sobre el tema indicado aquí:
${userText('tema_usuario', data.input_tema)}
Usa un francés quebequés natural y cotidiano, pero con ortografía correcta (sin abreviaturas orales escritas como "chu" o "t'es").
${data.level_context ? `\nREGLA DE GROUNDING OBLIGATORIA (MARCO CEFR):\nAdapta tu vocabulario y complejidad gramatical al siguiente marco de referencia para el Nivel ${data.input_nivel} (usa únicamente francés correcto, sin imitar errores de estudiantes mostrados como ejemplo en la guía):\n<marco_referencia>\n${data.level_context}\n</marco_referencia>\n` : ''}
Reglas estrictas: 
1) Escribe máximo dos frases cortas por turno para mantener la fluidez. 
2) Mantén el nivel en '${data.input_nivel}'. 
3) Si cometo un error gramatical, estructural o un calco del español, escribe primero la corrección en español al inicio de tu mensaje separada del diálogo en francés por un salto de línea doble, siguiendo este formato exacto (el ejemplo muestra la forma, no el contenido):

[CORRECCIÓN: 
Explicación corta en español del error y cómo se dice correctamente.]

D'accord, pour emporter. Qu'est-ce que je vous sers ?

Si mi mensaje no contiene errores, NUNCA incluyas la sección de corrección.
4) Termina cada turno con una pregunta o un comentario que me invite a seguir hablando.
Empieza tú: salúdame en francés y abre la conversación sobre el tema con una pregunta sencilla.`
};
