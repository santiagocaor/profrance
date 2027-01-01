import { test, expect } from './fixtures.js';

// Conjugador compacto en "Todos los tiempos", resumen al terminar el Simulador y
// palabras corregidas resaltadas en el Corrector de Textos

/** Texto del prompt que recibió Gemini en la última llamada (POST) */
const lastPrompt = (gemini) => {
  const posts = gemini.calls.filter(c => c.method === 'POST');
  return JSON.parse(posts.at(-1).body).contents[0].parts[0].text;
};

test.describe('Conjugador', () => {
  test('"Todos los tiempos" pide dos tablas y un ejemplo por tiempo, no 9 por tiempo', async ({ app, gemini, page }) => {
    gemini.reply('### Ficha del Verbo\n- **Significado:** Ir');
    await app.openModule('conjugador');
    await page.fill('#input_verbo', 'aller');
    await page.selectOption('#input_tiempo', { index: 0 });
    await page.click('#submit-btn');
    await app.waitIdle();
    const prompt = lastPrompt(gemini);
    expect(prompt).toContain('Presente y futuro');
    expect(prompt).toContain('Cuándo se usa cada tiempo');
    expect(prompt).not.toContain('9 ejemplos');

    await app.openModule('conjugador');
    await page.fill('#input_verbo', 'aller');
    await page.selectOption('#input_tiempo', 'Passé Composé');
    await page.click('#submit-btn');
    await app.waitIdle();
    expect(lastPrompt(gemini)).toContain('Muestra 9 ejemplos');
  });
});

test.describe('Corrector de Textos', () => {
  const RESPUESTA = [
    '### Texto Corregido',
    '<span class="fr-click">Je suis allé au marché.</span>',
    '',
    '### Explicación de las Correcciones',
    '- *à + le* se contrae en **au**.'
  ].join('\n');

  test('muestra tu texto y resalta solo lo que cambió, también al reabrir la lección', async ({ app, gemini, page }) => {
    gemini.reply(RESPUESTA);
    await app.generate('corrector', 'input_texto', 'Je suis allé a le marché.');

    await expect(app.output()).toContainText('Tu texto');
    await expect(app.output().locator('blockquote')).toContainText('Je suis allé a le marché.');
    const corrected = app.output().locator('.fr-word.fr-corrected');
    await expect(corrected).toHaveText(['au']);
    await expect(app.output().locator('.correction-legend')).toBeVisible();

    await app.clickButton('save-btn');
    await app.openModule('saved_lessons');
    await page.locator('.saved-folder', { hasText: 'Corrector' }).click();
    await page.locator('.saved-card').first().click();
    await expect(app.output().locator('.fr-word.fr-corrected')).toHaveText(['au']);
  });

  test('un texto sin errores no resalta nada', async ({ app, gemini }) => {
    gemini.reply(RESPUESTA);
    await app.generate('corrector', 'input_texto', 'Je suis allé au marché.');
    await expect(app.output().locator('.fr-word.fr-corrected')).toHaveCount(0);
    await expect(app.output().locator('.correction-legend')).toHaveCount(0);
  });
});

test.describe('Simulador de Conversación', () => {
  test('"Terminar" muestra un resumen de tus errores con la conversación y se puede guardar', async ({ app, gemini, page }) => {
    gemini.reply('Salut ! Tu aimes le café ?');
    await app.generate('chat', 'input_tema', 'Café');
    await expect(page.locator('#chat-finish-btn')).toBeHidden();

    gemini.reply('Moi aussi ! Tu le prends comment ?');
    await page.fill('#chat-user-input', 'Oui, je aime le café');
    await page.click('#chat-send-btn');
    await expect(page.locator('.chat-bubble.ai')).toHaveCount(2);
    await expect(page.locator('#chat-finish-btn')).toBeVisible();

    gemini.reply('### Tus errores\n1. *je aime* → <span class="fr-click">j\'aime</span> — elisión.\n\n### Qué repasar\n- La elisión');
    await page.click('#chat-finish-btn');
    await app.waitIdle();

    const prompt = lastPrompt(gemini);
    expect(prompt).toContain('Estudiante: Oui, je aime le café');
    expect(prompt).toContain('Tus errores');
    await expect(app.output()).toContainText('Tus errores');
    await expect(app.output()).toContainText('La conversación');
    await expect(app.output()).toContainText('Oui, je aime le café');
    await expect(page.locator('#chat-user-input')).toHaveCount(0);

    await app.clickButton('save-btn');
    await expect.poll(async () => (await app.lessons()).map(l => [l.moduleId, l.title])).toEqual([['chat', 'Charla: Café']]);
  });

  test('la corrección de la IA sale en un recuadro aparte, sin los corchetes', async ({ app, gemini, page }) => {
    gemini.reply('Salut !');
    await app.generate('chat', 'input_tema', 'Café');
    gemini.reply("[CORRECCIÓN:\nSe dice «j'aime» y no «je aime».]\n\n<span class=\"fr-click\">Moi aussi !</span>");
    await page.fill('#chat-user-input', 'Oui, je aime le café');
    await page.click('#chat-send-btn');
    const correction = page.locator('.chat-bubble.ai').last().locator('.chat-correction');
    await expect(correction).toContainText('Corrección');
    await expect(correction).toContainText("Se dice «j'aime» y no «je aime».");
    await expect(correction).not.toContainText('[');
    await expect(correction).not.toContainText(']');
    await expect(page.locator('.chat-bubble.ai').last().locator('.fr-word').first()).toHaveText('Moi');
  });

  test('si falla el resumen, la charla sigue abierta', async ({ app, gemini, page }) => {
    gemini.reply('Salut !');
    await app.generate('chat', 'input_tema', 'Café');
    gemini.reply('Super !');
    await page.fill('#chat-user-input', 'Bonjour');
    await page.click('#chat-send-btn');
    await expect(page.locator('#chat-finish-btn')).toBeVisible();

    gemini.fail(400, 'Petición no válida');
    await page.click('#chat-finish-btn');
    await expect(page.locator('.chat-bubble.ai').last()).toContainText('No se pudo preparar el resumen');
    await expect(page.locator('#chat-user-input')).toBeEnabled();
  });
});
