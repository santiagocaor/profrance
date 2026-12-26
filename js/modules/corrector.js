import { userText } from '../prompts.js';

export const correctorModule = {
  id: 'corrector',
  title: 'Corrector de Textos',
  icon: 'spellcheck',
  adaptsToLevel: true,
  description: 'Revisa y corrige tus textos en francés con explicaciones detalladas y audición.',
  inputs: [
    { id: 'input_texto', label: 'Texto en Francés a corregir', type: 'textarea', placeholder: 'Escribe o pega aquí tu texto o párrafo en francés para que sea revisado y corregido...' }
  ],
  generatePrompt: (data) => `Revisa exhaustivamente y corrige el siguiente texto escrito en francés por un alumno hispanohablante. Conserva su mensaje y su estilo: corrige los errores y cambia solo lo que suene poco natural, sin reescribirlo entero.

${userText('texto_usuario', data.input_texto)}

Estructura estrictamente la salida en las siguientes secciones:

### <span class="material-symbols-outlined">spellcheck</span> Texto Corregido
[Escribe el texto en francés completamente corregido, natural y fluido. REGLA ESTRICTA DE AUDIO: Envuelve CADA oración o frase independiente del texto corregido dentro de la etiqueta <span class="fr-click">...</span> (ejemplo: <span class="fr-click">Je suis allé au marché hier matin.</span>) para que el usuario pueda hacer clic en cualquier palabra o en el altavoz para reproducir el audio de cada frase con el control de velocidad].

### <span class="material-symbols-outlined">fact_check</span> Explicación de las Correcciones
[Si el texto tenía errores gramaticales, ortográficos, de concordancia, de puntuación o calcos estructurales del español, detállalos en una lista clara de viñetas, explicando la razón gramatical o de uso en español de forma comprensible y pedagógica. Si el texto original no tenía ningún error, felicita al estudiante y proporciona 2 o 3 sugerencias avanzadas de reformulación o vocabulario alternativo para enriquecer su expresión escrita].

[NOTA DE QUEBEC OPCIONAL: solo si el texto tiene vocabulario, modismos o usos que en Quebec se dicen o entienden de forma distinta y útil para el estudiante, termina la respuesta con una línea horizontal (---) y debajo **Nota en Quebec**: seguida de la explicación breve. Esta nota va SIEMPRE al final, debajo de todo lo anterior. Si no hay nada relevante, NO escribas la línea horizontal ni la nota.]`
};
