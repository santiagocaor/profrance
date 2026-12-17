import { userText } from '../prompts.js';

export const gramaticaModule = {
  id: 'gramatica',
  title: 'Decodificador de Gramática',
  icon: 'auto_fix_high',
  adaptsToLevel: true,
  practice: true,
  description: 'Explicación profunda de reglas gramaticales, falsos amigos y errores comunes.',
  inputs: [
    { id: 'input_regla', label: 'Regla o duda', type: 'text', placeholder: 'Ej: Diferencia entre POUR y PAR' }
  ],
  generatePrompt: (data) => `Explica de forma AMPLIA Y DETALLADA (este módulo es la excepción a la regla general de brevedad) la siguiente regla o duda del francés:
${userText('duda_usuario', data.input_regla)}
Regla estricta: Tu explicación debe ser exhaustiva, profunda, llena de ejemplos variados en diferentes contextos, y TODOS los ejemplos deben incluir su traducción al español.
Divide la explicación en: 
### <span class="material-symbols-outlined">psychology</span> Análisis Gramatical Profundo
1. **Explicación Detallada:** Explica la regla paso a paso con abundantes ejemplos.
2. **Comparación:** ¿Cómo expresaríamos esta misma lógica o idea en español?
3. **Alerta de Error:** ¿Cuál es el error típico que comete un hispanohablante al intentar usar esta regla?

### <span class="material-symbols-outlined">edit_note</span> Práctica
Dame 3 frases en español, numeradas y de dificultad creciente, para que yo las traduzca al francés aplicando la regla. NO escribas aquí las soluciones.

### <span class="material-symbols-outlined">check_circle</span> Respuestas
Las soluciones de la Práctica, numeradas igual: la traducción correcta envuelta en <span class="fr-click">...</span> y, en una línea, por qué se aplica la regla. Esta sección debe ser la última de la respuesta.`
};
