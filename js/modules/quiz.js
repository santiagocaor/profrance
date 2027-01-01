import { userText } from '../prompts.js';

// Retirado del menú (enero 2027): se conserva solo para abrir las lecciones guardadas con él.
export const quizModule = {
  id: 'quiz',
  retired: true,
  title: 'Evaluador de Producción',
  icon: 'quiz',
  adaptsToLevel: true,
  practice: true,
  description: 'Quiz semanal basado en lo que has estudiado.',
  inputs: [
    { id: 'input_estudio', label: 'Resumen de estudio', type: 'textarea', placeholder: '¿Qué estudiaste esta semana?' }
  ],
  generatePrompt: (data) => `Prepárame un quiz personalizado de 5 preguntas basado en lo que estudié:
${userText('estudio_usuario', data.input_estudio)}
No uses opciones múltiples. En su lugar, dame situaciones o frases en español para que yo las traduzca al francés.
Estructura estrictamente la salida en las siguientes secciones:
### <span class="material-symbols-outlined">quiz</span> Preguntas
Presenta las 5 preguntas numeradas, de dificultad creciente. Cada una debe ser una situación o frase en español que el estudiante debe traducir al francés. Cubre gramática, vocabulario y ortografía del tema de estudio, y al menos una trampa típica de hispanohablantes (falso amigo, preposición o calco). NO escribas soluciones ni pistas en esta sección.

### <span class="material-symbols-outlined">check_circle</span> Respuestas y Evaluación
Para cada pregunta, muestra:
1. La traducción correcta al francés envuelta en <span class="fr-click">...</span>.
2. Una explicación breve de los puntos gramaticales clave y errores comunes que un hispanohablante podría cometer.
3. Variantes aceptables si las hay.
Esta sección debe ser la última de la respuesta.`
};
