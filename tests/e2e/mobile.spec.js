import { test, expect } from './fixtures.js';

// iPhone de tamaño medio: 390 px de ancho, pantalla táctil
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const CONJUGACION = '### Conjugación de *aller*\n| Pronombre | Présent | Passé composé | Imparfait | Futur simple | Conditionnel |\n|---|---|---|---|---|---|\n| je | vais | suis allé(e) | allais | irai | irais |\n| tu | vas | es allé(e) | allais | iras | irais |';

/** En el móvil los módulos se eligen desde el menú lateral */
async function openModule(page, id) {
  await page.click('#mobile-menu-btn');
  await page.click(`.nav-item[data-variants~="${id}"]`);
  const variant = page.locator(`.variant-btn[data-id="${id}"]`);
  if (await variant.count() && !(await variant.getAttribute('class')).includes('active')) await variant.click();
}

async function generate(app, page, moduleId, inputId, value) {
  await openModule(page, moduleId);
  await page.fill(`#${inputId}`, value);
  await page.click('#submit-btn');
  await app.waitIdle();
}

const box = (locator) => locator.boundingBox();

test.describe('Móvil (390 px)', () => {
  test('el final de una respuesta larga se puede ver entero al desplazar', async ({ app, gemini, page }) => {
    const parrafos = Array.from({ length: 40 }, (_, i) => `Párrafo ${i + 1} de la explicación.`).join('\n\n');
    gemini.reply(`### Traducción\n<span class="fr-click">Bonjour</span>\n\n${parrafos}\n\nÚLTIMA LÍNEA`);
    await generate(app, page, 'traductor', 'input_texto', 'Hola');

    await page.locator('.workspace').evaluate(el => { el.scrollTop = el.scrollHeight; });
    const last = await box(page.getByText('ÚLTIMA LÍNEA'));
    const visibleHeight = await page.evaluate(() => window.innerHeight);
    expect(last.y + last.height).toBeLessThanOrEqual(visibleHeight - 8);
  });

  test('la altura de la página es la visible (dvh), no la que tapan las barras del navegador', async ({ app, page }) => {
    // En Chrome para Android, 100vh incluye la zona bajo las barras del navegador y cortaba el final
    const heights = await page.evaluate(() => {
      const found = {};
      for (const sheet of document.styleSheets) {
        let rules;
        try { rules = sheet.cssRules; } catch { continue; } // hojas de otro origen (fuentes)
        for (const rule of rules) {
          if (rule.selectorText === 'body' || rule.selectorText === '.app-container') {
            if (rule.style.height) found[rule.selectorText] = rule.style.height;
          }
        }
      }
      return found;
    });
    expect(heights).toEqual({ body: '100dvh', '.app-container': '100dvh' });
  });

  test('el botón del menú tiene un área táctil de al menos 44 px', async ({ app, page }) => {
    const b = await box(page.locator('#mobile-menu-btn'));
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
  });

  test('los campos de texto usan 16 px para que Safari no amplíe la página', async ({ app, page }) => {
    await page.click('#mobile-menu-btn');
    const sizes = await page.locator('input, textarea, select').evaluateAll(els =>
      els.filter(e => e.getBoundingClientRect().width > 0).map(e => [e.id, parseFloat(getComputedStyle(e).fontSize)]));
    expect(sizes.length).toBeGreaterThan(0);
    for (const [id, size] of sizes) expect(size, id).toBeGreaterThanOrEqual(16);
  });

  test('en el chat, el botón Enviar cabe dentro de la tarjeta', async ({ app, gemini, page }) => {
    gemini.reply('Salut !');
    await generate(app, page, 'chat', 'input_tema', 'café');

    const bar = await box(page.locator('.chat-input-bar'));
    const send = page.getByRole('button', { name: 'Enviar' });
    const btn = await box(send);
    expect(btn.x + btn.width).toBeLessThanOrEqual(bar.x + bar.width + 1);
    expect(btn.width).toBeGreaterThanOrEqual(44);
  });

  test('una tabla ancha se desplaza en horizontal en vez de quedar cortada', async ({ app, gemini, page }) => {
    gemini.reply(CONJUGACION);
    await generate(app, page, 'conjugador', 'input_verbo', 'aller');

    const table = app.output().locator('table');
    const output = await box(app.output());
    const t = await box(table);
    expect(t.x + t.width).toBeLessThanOrEqual(output.x + output.width + 1);

    // La última columna se alcanza desplazando la tabla
    const scroll = await table.evaluate(e => ({ sw: e.scrollWidth, cw: e.clientWidth, ox: getComputedStyle(e).overflowX }));
    expect(scroll.ox).toBe('auto');
    expect(scroll.sw).toBeGreaterThan(scroll.cw);
    await table.evaluate(e => { e.scrollLeft = e.scrollWidth; });
    await expect(table.getByText('Conditionnel')).toBeInViewport();
  });

  test('el altavoz de cada frase ofrece un área táctil de al menos 32 px', async ({ app, gemini, page }) => {
    gemini.reply('### Traducción\n<span class="fr-click">Bonjour tout le monde</span>');
    await generate(app, page, 'traductor', 'input_texto', 'hola');

    const b = await box(app.output().locator('.fr-sentence-play'));
    expect(b.width).toBeGreaterThanOrEqual(32);
    expect(b.height).toBeGreaterThanOrEqual(32);
  });
});
