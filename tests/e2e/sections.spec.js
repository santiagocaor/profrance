import { test, expect } from './fixtures.js';

// Secciones unidas (Lectura + Diálogo, Tarjetas de palabras + frases) y retiradas
// (Evaluador de Producción, Taller de Inmersión): las lecciones guardadas con ellas se siguen abriendo.

/** Texto del prompt que recibió Gemini en la última llamada (POST) */
const lastPrompt = (gemini) => {
  const posts = gemini.calls.filter(c => c.method === 'POST');
  return JSON.parse(posts.at(-1).body).contents[0].parts[0].text;
};

async function seedLessons(page, lessons) {
  await page.evaluate((l) => localStorage.setItem('savedLessons', JSON.stringify(l)), lessons);
}

async function openSaved(app, page, folder, title) {
  await app.openModule('saved_lessons');
  await page.locator('.saved-folder', { hasText: folder }).click();
  await page.locator('.saved-card', { hasText: title }).click();
}

const ANALISIS = [
  '### Nivel Detectado',
  '**Nivel CEFR:** A2 — frases cortas.',
  '',
  '### Texto en Francés y Fragmentación',
  '<span class="fr-click">Marie habite à Québec.</span>',
  '',
  '### Traducción al Español',
  'Marie vive en Quebec.',
  '',
  '### Explicación del Texto',
  '* **Verbos**:',
  '  - <span class="fr-click">habite</span> : vive | verbo: habiter',
  '',
  '### Preguntas de comprensión',
  '1. <span class="fr-click">Où habite Marie ?</span>',
  '',
  '### Respuestas',
  '1. <span class="fr-click">Elle habite à Québec.</span> (primera frase)'
].join('\n');

test.describe('Menú de secciones', () => {
  test('el Evaluador y el Taller de Inmersión ya no están, y cada grupo sale una vez', async ({ app, page }) => {
    await expect(page.locator('.nav-item')).toHaveCount(11);
    const titles = await page.locator('.nav-item').allTextContents();
    expect(titles.join('|')).not.toMatch(/Evaluador|Inmersión|Práctica de Diálogo|Tarjetas de Frases/);
    expect(titles.filter(t => t.includes('Práctica de Lectura'))).toHaveLength(1);
    expect(titles.filter(t => t.includes('Tarjetas de Memoria'))).toHaveLength(1);
  });

  test('las carpetas de mazos usan los nombres nuevos y las lecciones antiguas siguen en su sitio', async ({ app, page }) => {
    await seedLessons(page, [
      { id: '1700000004000', title: 'Mazo viejo', module: 'Tarjetas de Frases', content: '<div class="flashcard-container flashcard-phrase-container"><div class="flashcard-inner"><div class="flashcard-front"><div class="flashcard-phrase-es">Hola</div></div><div class="flashcard-back"><div class="flashcard-phrase"><span class="fr-click">Salut</span></div></div></div></div>' },
      { id: '1700000005000', title: 'Palabras viejas', module: 'Tarjetas de Memoria', moduleId: 'flashcards', content: 'x' }
    ]);
    await app.openModule('saved_lessons');
    const folders = await page.locator('.saved-folder strong').allTextContents();
    expect(folders).toEqual(expect.arrayContaining(['Mazos de frases', 'Mazos de palabras']));
    expect(folders.join('|')).not.toMatch(/Tarjetas de/);
  });

  test('en Práctica de Lectura se elige Texto o Diálogo y se conserva el tema', async ({ app, gemini, page }) => {
    await app.openModule('lectura');
    await expect(page.locator('.variant-btn.active')).toHaveText('Texto');
    await page.fill('#input_tema', 'Pedir un café');

    await page.locator('.variant-btn', { hasText: 'Diálogo' }).click();
    await expect(page.locator('.variant-btn.active')).toHaveText('Diálogo');
    await expect(page.locator('#input_tema')).toHaveValue('Pedir un café');
    await expect(page.locator('.nav-item.active')).toContainText('Práctica de Lectura');

    gemini.reply('### Diálogo en Francés\n**Marie**: <span class="fr-click">Bonjour !</span>\n\n### Traducción al Español\n**Marie**: ¡Hola!');
    await page.click('#submit-btn');
    await app.waitIdle();
    expect(lastPrompt(gemini)).toContain('Genera un diálogo realista');
    await expect(app.output().locator('.lectura-paragraph-group')).toHaveCount(1);
  });

  test('en Tarjetas de Memoria se elige Palabras o Frases, cada una con su mazo', async ({ app, page }) => {
    await app.openModule('flashcards');
    await expect(page.locator('#input_lista')).toBeVisible();
    await expect(page.locator('#input_etiqueta')).toHaveCount(0);

    await page.locator('.variant-btn', { hasText: 'Frases' }).click();
    await expect(page.locator('#input_frases')).toBeVisible();
    await expect(page.locator('#input_etiqueta')).toBeVisible();
    await expect(page.locator('.deck-section')).toContainText('Mis frases sueltas (0)');
  });
});

test.describe('Analizador de Texto con preguntas de comprensión', () => {
  test('pide las preguntas, oculta las respuestas y permite corregir', async ({ app, gemini, page }) => {
    gemini.reply(ANALISIS);
    await app.generate('analizador', 'input_texto', 'Marie habite à Québec.');

    expect(lastPrompt(gemini)).toContain('Preguntas de comprensión');
    await expect(app.output().locator('.lectura-paragraph-group')).toHaveCount(1);
    await expect(page.getByText('Où habite Marie ?')).toBeVisible();
    await expect(page.getByText('Elle habite à Québec.')).toBeHidden();
    await expect(page.locator('#practice-box')).toBeVisible();

    await app.output().locator('details.answer-reveal summary').click();
    await expect(page.getByText('Elle habite à Québec.')).toBeVisible();
  });

  test('un análisis guardado antes, sin preguntas, no muestra la caja de respuestas', async ({ app, page }) => {
    await seedLessons(page, [{
      id: '1700000000000', title: 'Análisis viejo', module: 'Analizador de Texto', moduleId: 'analizador',
      content: ANALISIS.split('\n### Preguntas')[0]
    }]);
    await openSaved(app, page, 'Analizador', 'Análisis viejo');
    await expect(app.output().locator('.lectura-paragraph-group')).toHaveCount(1);
    await expect(page.locator('#practice-box')).toBeHidden();
  });
});

test.describe('Lecciones guardadas de secciones unidas o retiradas', () => {
  test('se siguen abriendo las del Evaluador, el Taller de Inmersión y Práctica de Diálogo', async ({ app, page }) => {
    await seedLessons(page, [
      { id: '1700000001000', title: 'Quiz viejo', module: 'Evaluador de Producción', moduleId: 'quiz',
        content: '### Preguntas\n1. Quiero un café.\n\n### Respuestas y Evaluación\n1. <span class="fr-click">Je veux un café.</span>' },
      { id: '1700000002000', title: 'Inmersión vieja', module: 'Taller de Inmersión Textual', moduleId: 'inmersion',
        content: '### Preguntas de comprensión\n1. Qui parle ?\n\n### Respuestas\n1. <span class="fr-click">Marie.</span>' },
      { id: '1700000003000', title: 'Diálogo viejo', module: 'Práctica de Diálogo', moduleId: 'dialogo',
        content: '### Diálogo en Francés\n**Luc**: <span class="fr-click">Salut !</span>\n\n### Traducción al Español\n**Luc**: ¡Hola!' }
    ]);

    await openSaved(app, page, 'Evaluador de Producción', 'Quiz viejo');
    await expect(app.output()).toContainText('Quiero un café.');
    await expect(app.output().locator('details.answer-reveal')).toHaveCount(1);
    await expect(page.locator('#practice-box')).toBeVisible();

    await openSaved(app, page, 'Taller de Inmersión Textual', 'Inmersión vieja');
    await expect(app.output()).toContainText('Qui parle ?');
    await expect(page.locator('#practice-box')).toBeVisible();

    await openSaved(app, page, 'Práctica de Diálogo', 'Diálogo viejo');
    await expect(app.output().locator('.lectura-paragraph-group')).toHaveCount(1);
  });
});
