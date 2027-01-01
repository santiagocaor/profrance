import { test, expect } from './fixtures.js';

const LECTURA_RESPONSE = '### Texto en Francés\n<span class="fr-click">Bonjour.</span>\n\n### Traducción al Español\nHola.';

/** Texto del prompt enviado a Gemini en la petición n */
const promptOf = (gemini, n = 0) => JSON.parse(gemini.calls[n].body).contents[0].parts[0].text;

test.describe('Opciones de cada módulo', () => {
  test('Lectura incluye la guía del nivel MCER y usa la vista bilingüe', async ({ app, gemini, page }) => {
    gemini.reply(LECTURA_RESPONSE);
    await app.openModule('lectura');
    await page.selectOption('#input_nivel', 'B1');
    await page.fill('#input_tema', 'Montréal');
    await page.click('#submit-btn');
    await app.waitIdle();

    expect(promptOf(gemini)).toContain('Niveau B1 — Cadre de référence');
    await expect(app.output().locator('.lectura-paragraph-group')).toHaveCount(1);
  });

  test('el Analizador usa la vista bilingüe pero no la guía de nivel', async ({ app, gemini }) => {
    gemini.reply(LECTURA_RESPONSE);
    await app.generate('analizador', 'input_texto', 'Bonjour.');

    expect(promptOf(gemini)).not.toContain('Cadre de référence');
    await expect(app.output().locator('.lectura-paragraph-group')).toHaveCount(1);
  });

  test('el panel de entrada se contrae tras una respuesta, también al empezar el chat', async ({ app, gemini, page }) => {
    gemini.reply('### Traducción\nBonjour');
    await app.generate('traductor', 'input_texto', 'hola');
    await expect(page.locator('#input-panel')).toHaveClass(/collapsed/);

    gemini.reply('Salut!');
    await app.generate('chat', 'input_tema', 'café');
    await expect(page.locator('#input-panel')).toHaveClass(/collapsed/);
    await expect(page.locator('#input-panel-summary-text')).toContainText('Charla:');
    await expect(page.locator('#input-panel-summary-text')).toContainText('café');

    // Se puede volver a abrir para cambiar de tema
    await page.locator('#input-panel-toggle').click();
    await expect(page.locator('#input-panel')).not.toHaveClass(/collapsed/);
  });

  test('en una ventana baja (1355x630) los mensajes del chat se leen bien', async ({ app, gemini, page }) => {
    await page.setViewportSize({ width: 1355, height: 630 });
    gemini.reply("Salut ! Qu'est-ce que tu aimes faire la fin de semaine ?");
    await app.generate('chat', 'input_tema', 'Pasatiempos');
    const messages = await page.locator('#chat-messages-box').boundingBox();
    expect(messages.height).toBeGreaterThanOrEqual(150);
    await expect(page.locator('.chat-bubble.ai')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#chat-user-input')).toBeInViewport({ ratio: 1 });
  });
});

test.describe('Diseño en el ordenador (1366x768)', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('el Pronunciador muestra las velocidades y Exportar sin recortarlos', async ({ app, page }) => {
    await app.openModule('pronunciador');
    await page.fill('#pronunciador-simple-text', 'Bonjour');
    await expect(page.locator('.btn-speed-pill[data-rate="0.25"]')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#pronunciador-export-btn')).toBeInViewport({ ratio: 1 });
  });

  test('en el chat el campo para responder se ve sin desplazar', async ({ app, gemini, page }) => {
    gemini.reply("Salut ! Qu'est-ce que tu aimes faire ?");
    await app.generate('chat', 'input_tema', 'Pasatiempos');
    await expect(page.locator('#chat-user-input')).toBeInViewport({ ratio: 1 });
  });
});

test.describe('Ventana baja del ordenador (1353x640)', () => {
  test.use({ viewport: { width: 1353, height: 640 } });

  test('el formulario no tiene barra de desplazamiento propia y el botón de enviar se ve', async ({ app, page }) => {
    for (const [id, variant] of [['flashcards'], ['flashcards', 'flashcards_frases'], ['lectura', 'dialogo'], ['conjugador']]) {
      await app.openModule(id);
      if (variant) await page.click(`.variant-btn[data-id="${variant}"]`);
      const panel = page.locator('#input-panel');
      expect(await panel.evaluate(el => el.scrollHeight <= el.clientHeight + 1), `${variant || id}: sin desplazamiento interno`).toBe(true);
      await expect(page.locator('#submit-btn')).toBeInViewport({ ratio: 1 });
    }
  });

  test('los campos cortos comparten fila', async ({ app, page }) => {
    await app.openModule('lectura');
    const nivel = await page.locator('#input_nivel').boundingBox();
    const tema = await page.locator('#input_tema').boundingBox();
    expect(Math.abs(nivel.y - tema.y)).toBeLessThan(4);
  });
});

test.describe('Formularios compactos', () => {
  test('el cuadro de texto empieza con una línea y crece al escribir', async ({ app, page }) => {
    await app.openModule('traductor');
    const box = page.locator('#input_texto');
    const h0 = (await box.boundingBox()).height;
    expect(h0).toBeLessThan(56);
    await box.fill('Una línea\notra\ny otra más\ny la cuarta');
    const h1 = (await box.boundingBox()).height;
    expect(h1).toBeGreaterThan(h0 + 40);
    await page.click('#input_texto ~ .clear-input-btn');
    expect((await box.boundingBox()).height).toBeLessThan(56);
  });

  for (const viewport of [{ width: 390, height: 844 }, { width: 1353, height: 640 }]) {
    test(`el botón de enviar va junto al último campo (${viewport.width}px)`, async ({ app, page }) => {
      await page.setViewportSize(viewport);
      for (const [id, last] of [['traductor', '#input_texto'], ['lectura', '#input_longitud'], ['conjugador', '#input_tiempo']]) {
        if (viewport.width < 769 && !(await page.locator('.sidebar.open').count())) await page.click('#mobile-menu-btn');
        await app.openModule(id);
        const btn = await page.locator('#submit-btn').boundingBox();
        const field = await page.locator(last).boundingBox();
        expect(Math.abs((btn.y + btn.height) - (field.y + field.height)), `${id}: misma fila`).toBeLessThan(6);
        expect(btn.x).toBeGreaterThan(field.x + field.width - 1);
      }
    });
  }

  test('Lectura sin tema pide a la IA que sugiera uno', async ({ app, gemini, page }) => {
    gemini.reply('### Texto\n\nBonjour.');
    await app.openModule('lectura');
    await page.click('#submit-btn');
    await expect(page.locator('#output-content')).toContainText('Bonjour');
    const body = gemini.calls.filter(c => c.method === 'POST').at(-1).body;
    expect(body).toContain('Sugiéreme uno');
  });
});
