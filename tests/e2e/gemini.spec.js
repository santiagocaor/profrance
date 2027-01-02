import { test, expect, API_KEY } from './fixtures.js';

const requestBody = (call) => JSON.parse(call.body);

test.describe('Cliente de Gemini', () => {
  test('la API Key viaja en la cabecera x-goog-api-key y no en la URL', async ({ app, gemini }) => {
    gemini.reply('### Traducción\nBonjour');
    await app.generate('traductor', 'input_texto', 'hola');

    await expect(app.output()).toContainText('Bonjour');
    expect(gemini.calls).toHaveLength(1);
    expect(gemini.calls[0].url).not.toContain(API_KEY);
    expect(gemini.calls[0].url).not.toContain('key=');
    expect(gemini.calls[0].headers['x-goog-api-key']).toBe(API_KEY);
  });

  test('el Diccionario pide JSON nativo y el resto de módulos no', async ({ app, gemini }) => {
    gemini.reply('### Traducción\nBonjour');
    await app.generate('traductor', 'input_texto', 'hola');
    expect(requestBody(gemini.calls[0]).generationConfig.responseMimeType).toBeUndefined();

    gemini.reply(JSON.stringify({ entrada_original: 'chat', palabra_raiz: 'chat', traducciones: [{ significado: 'gato' }] }));
    await app.generate('diccionario', 'input_palabra', 'chat');
    expect(requestBody(gemini.calls[1]).generationConfig.responseMimeType).toBe('application/json');
    await expect(app.output()).toContainText('gato');
  });

  test('pide poco razonamiento para que responda rápido', async ({ app, gemini }) => {
    gemini.reply('### Traducción\nBonjour');
    await app.generate('traductor', 'input_texto', 'hola');
    expect(requestBody(gemini.calls[0]).generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
  });

  test('si el modelo no acepta el ajuste de razonamiento, repite sin él', async ({ app, gemini }) => {
    gemini.reply('### Traducción\nBonjour');
    gemini.failOnce(400, 'Thinking level is not supported for this model.');
    await app.generate('traductor', 'input_texto', 'hola');
    await expect(app.output()).toContainText('Bonjour');
    expect(gemini.calls).toHaveLength(2);
    expect(requestBody(gemini.calls[1]).generationConfig.thinkingConfig).toBeUndefined();
  });

  test('una API Key no válida se explica en español', async ({ app, gemini }) => {
    gemini.fail(400, 'API key not valid. Please pass a valid API key.');
    await app.generate('traductor', 'input_texto', 'hola');
    await expect(app.output()).toContainText('Tu API Key de Gemini no es válida');
    expect(gemini.calls).toHaveLength(1);
  });

  test('una API Key restringida a otros sitios se explica en español', async ({ app, gemini }) => {
    gemini.fail(403, 'Requests from referer http://app.test/ are blocked.');
    await app.generate('traductor', 'input_texto', 'hola');
    await expect(app.output()).toContainText('santiagocaor.github.io/*');
  });

  test('un 400 se informa sin probar otros modelos', async ({ app, gemini }) => {
    gemini.fail(400, 'User location is not supported');
    await app.generate('traductor', 'input_texto', 'hola');

    await expect(app.output()).toContainText('User location is not supported');
    expect(gemini.calls).toHaveLength(1);
  });

  test('una respuesta cortada por el límite de longitud no se da por completa ni se puede guardar', async ({ app, gemini, page }) => {
    gemini.reply('### Traducción\nBonjour tout le', { finishReason: 'MAX_TOKENS' });
    await app.generate('traductor', 'input_texto', 'hola a todos');

    await expect(app.output()).toContainText('quedó incompleta');
    await expect(app.output()).not.toContainText('Bonjour tout le');
    await expect(page.locator('#save-btn')).toBeHidden();
    expect(gemini.calls).toHaveLength(1);
  });

  test('una respuesta que termina con STOP se acepta', async ({ app, gemini }) => {
    gemini.reply('### Traducción\nBonjour tout le monde', { finishReason: 'STOP' });
    await app.generate('traductor', 'input_texto', 'hola a todos');
    await expect(app.output()).toContainText('Bonjour tout le monde');
  });

  test('un 503 prueba los tres modelos antes de rendirse', async ({ app, gemini }) => {
    gemini.fail(503);
    await app.generate('traductor', 'input_texto', 'hola');

    await expect(app.output()).toContainText('Error');
    expect(gemini.calls).toHaveLength(3);
    expect(new Set(gemini.calls.map(c => c.url)).size).toBe(3);
  });

  test('tras un 503 se recupera con el siguiente modelo', async ({ app, gemini }) => {
    gemini.reply('### Traducción\nSalut');
    gemini.failOnce(503);
    await app.generate('traductor', 'input_texto', 'hola');

    await expect(app.output()).toContainText('Salut');
    expect(gemini.calls).toHaveLength(2);
    expect(gemini.calls[0].url).not.toBe(gemini.calls[1].url);
  });

  test('si ningún modelo existe (404) muestra los disponibles', async ({ app, gemini }) => {
    gemini.fail(404, 'models/x is not found for API version v1beta');
    gemini.models = [{ name: 'models/gemini-test-model', supportedGenerationMethods: ['generateContent'] }];
    await app.generate('traductor', 'input_texto', 'hola');

    await expect(app.output()).toContainText('gemini-test-model');
    // 3 modelos conocidos + consulta de modelos disponibles (ninguno apto) + lista para el mensaje
    expect(gemini.calls).toHaveLength(5);
    for (const listCall of gemini.calls.slice(3)) {
      expect(listCall.method).toBe('GET');
      expect(listCall.url).toMatch(/\/v1beta\/models(\?pageSize=200)?$/);
      expect(listCall.headers['x-goog-api-key']).toBe(API_KEY);
    }
  });

  test('si los modelos conocidos se retiran, usa el Flash más reciente disponible y lo recuerda', async ({ app, gemini, page }) => {
    gemini.retired = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite'];
    gemini.models = [
      { name: 'models/gemini-3.5-pro', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemini-9.1-flash-preview', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }
    ];
    gemini.reply('### Traducción\n<span class="fr-click">Salut</span>');
    await app.generate('traductor', 'input_texto', 'hola');

    await expect(app.output()).toContainText('Salut');
    const posts = gemini.calls.filter(c => c.method === 'POST').map(c => /models\/([^:]+):/.exec(c.url)[1]);
    expect(posts).toEqual(['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite', 'gemini-3.8-flash']);

    // La siguiente petición va directa al modelo que funcionó
    gemini.calls.length = 0;
    await app.generate('traductor', 'input_texto', 'adiós');
    expect(gemini.calls.map(c => /models\/([^:]+):/.exec(c.url)?.[1])).toEqual(['gemini-3.8-flash']);
    expect(await page.evaluate(() => localStorage.getItem('geminiPreferredModel'))).toBe('gemini-3.8-flash');
  });

  test('un modelo recordado que deja de existir se olvida y se vuelve a los conocidos', async ({ app, gemini, page }) => {
    await page.evaluate(() => localStorage.setItem('geminiPreferredModel', 'gemini-3.8-flash'));
    gemini.retired = ['gemini-3.8-flash'];
    gemini.reply('### Traducción\n<span class="fr-click">Salut</span>');
    await app.generate('traductor', 'input_texto', 'hola');

    await expect(app.output()).toContainText('Salut');
    expect(gemini.calls.map(c => /models\/([^:]+):/.exec(c.url)?.[1])).toEqual(['gemini-3.8-flash', 'gemini-flash-latest']);
    expect(await page.evaluate(() => localStorage.getItem('geminiPreferredModel'))).toBe('gemini-flash-latest');
  });

  test.describe('tiempo máximo', () => {
    test.use({ fakeClock: true });

    test('a los 60 s se corta la petición sin probar otros modelos', async ({ app, gemini, page }) => {
      gemini.hang();
      await app.submit('traductor', 'input_texto', 'hola');
      await expect(page.locator('#loading')).toBeVisible();

      await page.clock.fastForward(59_000);
      await expect(page.locator('#loading')).toBeVisible();

      await page.clock.fastForward(2_000);
      await app.waitIdle();
      await expect(app.output()).toContainText('no respondió en 60 segundos');
      await expect(page.locator('#submit-btn')).toBeEnabled();
      expect(gemini.calls).toHaveLength(1);
    });

    test('también se corta una respuesta que envía las cabeceras y deja el cuerpo a medias', async ({ app, page }) => {
      // Respuesta que llega con cabeceras y un trozo del cuerpo, y nunca termina
      await page.evaluate(() => {
        const realFetch = window.fetch;
        window.fetch = (url, options = {}) => {
          if (!String(url).includes('generativelanguage.googleapis.com')) return realFetch(url, options);
          const body = new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('{"candidates": [{"content":'));
              options.signal?.addEventListener('abort', () => controller.error(options.signal.reason));
            }
          });
          return Promise.resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } }));
        };
      });
      await app.submit('traductor', 'input_texto', 'hola');
      await expect(page.locator('#loading')).toBeVisible();

      await page.clock.fastForward(61_000);
      await app.waitIdle();
      await expect(app.output()).toContainText('no respondió en 60 segundos');
      await expect(page.locator('#submit-btn')).toBeEnabled();
    });
  });
});
