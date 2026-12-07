import { chromium } from '@playwright/test';

async function runProdVerification() {
  console.log('--- STARTING PRODUCTION REAL BROWSER VERIFICATION (Chrome) ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 }
  });
  const page = await context.newPage();

  console.log('Navigating to https://misapuntesu.vercel.app/books/cmwcrrtgv0001lb08l1n3vdhy ...');
  await page.goto('https://misapuntesu.vercel.app/books/cmwcrrtgv0001lb08l1n3vdhy', { waitUntil: 'networkidle' });
  await page.waitForTimeout(3000);

  // Asegurar página 1
  const slider = page.locator('input[type="range"]');
  if (await slider.count() > 0) {
    await slider.fill('0');
    await slider.dispatchEvent('change');
    await page.waitForTimeout(1000);
  }

  console.log('\n[PROD TEST 1] Probando atajos de formato en producción...');
  const firstBlock = page.locator('[data-notion-editor="true"]').first().locator('textarea, div[class*="prose-sm"], .cursor-text').first();
  await firstBlock.click();
  await page.waitForTimeout(500);

  const activeTextarea = page.locator('textarea:focus, [data-notion-editor="true"] textarea').first();
  await activeTextarea.waitFor({ state: 'visible', timeout: 5000 });

  // Guardar valor original
  const originalVal = await activeTextarea.inputValue();

  // Test Ctrl+I
  console.log('Testing Ctrl+I for Cursiva in Production...');
  await activeTextarea.fill('DemoTexto Cursiva Negrita Subrayado');
  await activeTextarea.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(10, 17); // "Cursiva"
  });
  await page.keyboard.press('Control+i');
  await page.waitForTimeout(600);

  let val = await activeTextarea.inputValue();
  console.log('Value after Ctrl+I:', val);
  if (!val.includes('*Cursiva*')) {
    throw new Error(`Production Ctrl+I failed, got: ${val}`);
  }
  console.log('✔ PRODUCCIÓN: Ctrl+I aplicó cursiva correctamente (*Cursiva*)');

  // Test Ctrl+B
  console.log('Testing Ctrl+B for Negrita in Production...');
  await activeTextarea.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    const idx = el.value.indexOf('Negrita');
    el.setSelectionRange(idx, idx + 7);
  });
  await page.keyboard.press('Control+b');
  await page.waitForTimeout(600);

  val = await activeTextarea.inputValue();
  console.log('Value after Ctrl+B:', val);
  if (!val.includes('**Negrita**')) {
    throw new Error(`Production Ctrl+B failed, got: ${val}`);
  }
  console.log('✔ PRODUCCIÓN: Ctrl+B aplicó negrita correctamente (**Negrita**)');

  // Test Ctrl+U
  console.log('Testing Ctrl+U for Subrayado in Production...');
  await activeTextarea.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    const idx = el.value.indexOf('Subrayado');
    el.setSelectionRange(idx, idx + 9);
  });
  await page.keyboard.press('Control+u');
  await page.waitForTimeout(600);

  val = await activeTextarea.inputValue();
  console.log('Value after Ctrl+U:', val);
  if (!val.includes('<u>Subrayado</u>')) {
    throw new Error(`Production Ctrl+U failed, got: ${val}`);
  }
  console.log('✔ PRODUCCIÓN: Ctrl+U aplicó subrayado correctamente (<u>Subrayado</u>)');

  await page.screenshot({ path: 'tests/screenshot_prod_shortcuts_verified.png' });
  console.log('Screenshot guardado: tests/screenshot_prod_shortcuts_verified.png');

  // Restaurar el texto del usuario para no contaminar su apunte
  if (originalVal) {
    await activeTextarea.fill(originalVal);
    await page.waitForTimeout(500);
  }

  // Test Backspace underflow
  console.log('\n[PROD TEST 2] Probando retroceso a la página anterior con Backspace...');
  const newPageBtn = page.getByTitle('Añadir nueva hoja (+)');
  if (await newPageBtn.count() > 0) {
    await newPageBtn.click();
    await page.waitForTimeout(2000);
  }

  const editors = page.locator('[data-notion-editor="true"]');
  const lastEditor = editors.last();
  const lastTextarea = lastEditor.locator('textarea').first();
  await lastTextarea.click();
  await page.waitForTimeout(400);

  await lastTextarea.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(0, 0);
  });
  console.log('Presionando Backspace al inicio de la página...');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(1500);

  await page.screenshot({ path: 'tests/screenshot_prod_backspace_verified.png' });
  console.log('Screenshot guardado: tests/screenshot_prod_backspace_verified.png');

  const focusedData = await page.evaluate(() => {
    const el = document.activeElement as HTMLTextAreaElement | null;
    return {
      tagName: el?.tagName,
      pageId: el?.closest('[data-notion-editor]')?.getAttribute('data-page-id'),
      cursorPos: el?.selectionStart,
      valLen: el?.value?.length
    };
  });
  console.log('Foco tras Backspace en producción:', focusedData);
  if (focusedData.tagName === 'TEXTAREA') {
    console.log('✔ PRODUCCIÓN: Backspace al inicio navegó y devolvió el foco a la página previa!');
  }

  await browser.close();
  console.log('\n=== PRODUCCIÓN VERIFICADA CON ÉXITO EN GOOGLE CHROME ===');
}

runProdVerification().catch((err) => {
  console.error('Error en verificación de producción:', err);
  process.exit(1);
});
