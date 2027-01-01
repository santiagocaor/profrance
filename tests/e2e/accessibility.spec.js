import { test, expect } from './fixtures.js';

const DICT_JSON = JSON.stringify({ entrada_original: 'maison', palabra_raiz: 'maison', traducciones: [{ significado: 'casa' }] });

/** Registra lo que la app manda leer en voz alta, sin depender de las voces del sistema */
async function recordSpeech(page) {
  await page.evaluate(() => {
    window.__spoken = [];
    // Sin voces francesas la app usa su idioma por defecto; headless no trae voces
    window.speechSynthesis.getVoices = () => [{ lang: 'en-US', name: 'test' }];
    window.speechSynthesis.speak = (u) => window.__spoken.push(u.text);
  });
}

test.describe('Accesibilidad', () => {
  test('los iconos no se leen como texto y los botones de solo icono tienen nombre', async ({ app, gemini, page }) => {
    gemini.reply('### Traducción\nBonjour');
    await app.generate('traductor', 'input_texto', 'hola');
    const visibleIcons = page.locator('.material-symbols-outlined:not([aria-hidden="true"]):not(button):not([role="button"])');
    await expect(visibleIcons).toHaveCount(0);
    // Botón con icono y texto: se anuncia por su texto, no por el nombre del icono ("download")
    await expect(page.locator('#export-btn')).toHaveAccessibleName('Exportar');
    // Botón de solo icono: se anuncia por su title
    await expect(page.locator('#copy-btn')).toHaveAccessibleName('Copiar al portapapeles');
  });

  test('las lecciones guardadas se abren con el teclado', async ({ app, gemini, page }) => {
    gemini.reply('### Traducción\nBonjour');
    await app.generate('traductor', 'input_texto', 'hola');
    await app.clickButton('save-btn');
    await app.openModule('saved_lessons');

    await page.locator('.saved-folder', { hasText: 'Traductor' }).focus();
    await page.keyboard.press('Enter');
    const card = page.locator('.saved-card');
    await expect(card).toHaveCount(1);

    await card.focus();
    await page.keyboard.press(' ');
    await expect(app.output()).toContainText('Bonjour');
  });

  test('el historial del Diccionario se usa con el teclado', async ({ app, gemini, page }) => {
    gemini.reply(DICT_JSON);
    await app.generate('diccionario', 'input_palabra', 'maison');
    // Tras una búsqueda el panel de entrada se contrae: se vuelve a abrir para llegar al historial
    await page.locator('#btn-toggle-input-panel').click();

    await page.getByRole('button', { name: 'maison', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(app.output()).toContainText('casa');

    const deleteBtn = page.getByRole('button', { name: 'Eliminar maison del historial' });
    if (!(await deleteBtn.isVisible())) await page.locator('#btn-toggle-input-panel').click();
    await deleteBtn.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.dict-chip')).toHaveCount(0);
    expect(await app.dictionary()).toHaveLength(0);
  });

  test('la frase en francés se escucha desde el teclado', async ({ app, gemini, page }) => {
    gemini.reply('### Traducción\n<span class="fr-click">Bonjour tout le monde</span>');
    await app.generate('traductor', 'input_texto', 'hola');
    await recordSpeech(page);

    const play = app.output().getByRole('button', { name: 'Reproducir frase completa' });
    await play.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__spoken)).toEqual(['Bonjour tout le monde']);
  });
});

test.describe('Ajustes plegables de la barra lateral', () => {
  test('se pliegan, se recuerdan y se abren solos si falta la API Key', async ({ app, page }) => {
    const toggle = page.locator('#settings-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.selectOption('#user-level', 'B1');
    await expect(toggle).toContainText('Ajustes · B1');

    await toggle.click();
    await expect(page.locator('#api-key')).toBeHidden();
    await page.evaluate(() => localStorage.setItem('geminiApiKey', 'test-api-key'));
    await page.reload();
    await expect(page.locator('#settings-toggle')).toHaveAttribute('aria-expanded', 'false');

    // Sin API Key, al generar se abren los ajustes y se enfoca el campo
    await page.evaluate(() => { document.getElementById('api-key').value = ''; });
    await app.submit('traductor', 'input_texto', 'hola');
    await expect(page.locator('#api-key')).toBeVisible();
    await expect(page.locator('#api-key')).toBeFocused();
  });

  test('en el ordenador (1366x768) se ven todos los módulos con los ajustes plegados', async ({ app, page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.locator('#settings-toggle').click();
    await expect(page.locator('.nav-item').last()).toBeInViewport({ ratio: 1 });
  });
});
