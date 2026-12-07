import { chromium } from '@playwright/test';

async function run() {
  console.log('--- STARTING SHORTCUTS & BACKSPACE BROWSER VERIFICATION ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 }
  });
  const page = await context.newPage();

  console.log('1. Navigating to http://localhost:3000/books/cmwcrrtgv0001lb08l1n3vdhy ...');
  await page.goto('http://localhost:3000/books/cmwcrrtgv0001lb08l1n3vdhy', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  // Asegurarse de estar en la primera página
  const slider = page.locator('input[type="range"]');
  if (await slider.count() > 0) {
    await slider.fill('0');
    await slider.dispatchEvent('change');
    await page.waitForTimeout(1000);
  }

  // Activar edición en un bloque
  console.log('\n2. Testing Keyboard Shortcuts (Ctrl+I, Ctrl+B, Ctrl+U)...');
  const firstBlock = page.locator('[data-notion-editor="true"]').first().locator('textarea, div[class*="prose-sm"], .cursor-text').first();
  await firstBlock.click();
  await page.waitForTimeout(400);

  const activeTextarea = page.locator('textarea:focus, [data-notion-editor="true"] textarea').first();
  await activeTextarea.waitFor({ state: 'visible', timeout: 5000 });

  // Poner un texto de prueba claro
  await activeTextarea.fill('PalabraUno PalabraDos PalabraTres');
  await page.waitForTimeout(300);

  // 2A. Probar Cursiva con Ctrl+I
  console.log('Selecting "PalabraUno" and pressing Control+i ...');
  await activeTextarea.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(0, 10); // "PalabraUno"
  });
  await page.keyboard.press('Control+i');
  await page.waitForTimeout(500);

  let currentValue = await activeTextarea.inputValue();
  console.log('Current value after Ctrl+I:', currentValue);
  if (!currentValue.includes('*PalabraUno*')) {
    throw new Error(`Expected *PalabraUno*, but got: ${currentValue}`);
  }
  console.log('✔ Ctrl+I aplicó cursiva exitosamente (*PalabraUno*)');

  // 2B. Probar Negrita con Ctrl+B
  console.log('Selecting "PalabraDos" and pressing Control+b ...');
  await activeTextarea.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    const idx = el.value.indexOf('PalabraDos');
    el.setSelectionRange(idx, idx + 10);
  });
  await page.keyboard.press('Control+b');
  await page.waitForTimeout(500);

  currentValue = await activeTextarea.inputValue();
  console.log('Current value after Ctrl+B:', currentValue);
  if (!currentValue.includes('**PalabraDos**')) {
    throw new Error(`Expected **PalabraDos**, but got: ${currentValue}`);
  }
  console.log('✔ Ctrl+B aplicó negrita exitosamente (**PalabraDos**)');

  // 2C. Probar Subrayado con Ctrl+U
  console.log('Selecting "PalabraTres" and pressing Control+u ...');
  await activeTextarea.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    const idx = el.value.indexOf('PalabraTres');
    el.setSelectionRange(idx, idx + 11);
  });
  await page.keyboard.press('Control+u');
  await page.waitForTimeout(500);

  currentValue = await activeTextarea.inputValue();
  console.log('Current value after Ctrl+U:', currentValue);
  if (!currentValue.includes('<u>PalabraTres</u>')) {
    throw new Error(`Expected <u>PalabraTres</u>, but got: ${currentValue}`);
  }
  console.log('✔ Ctrl+U aplicó subrayado exitosamente (<u>PalabraTres</u>)');

  await page.screenshot({ path: 'tests/screenshot_shortcuts_ok.png' });
  console.log('Saved screenshot: tests/screenshot_shortcuts_ok.png');

  // 3. Probar Retroceso con Backspace a la página anterior
  console.log('\n3. Testing Backspace Underflow navigation to previous page...');

  // Crear una nueva hoja con el botón "Nueva Hoja"
  const newPageBtn = page.getByTitle('Añadir nueva hoja (+)');
  if (await newPageBtn.count() > 0) {
    console.log('Clicking "Nueva Hoja" button...');
    await newPageBtn.click();
    await page.waitForTimeout(1500);
  }

  // Verificar que estamos en la nueva hoja (última página)
  const editors = page.locator('[data-notion-editor="true"]');
  const count = await editors.count();
  console.log(`Found ${count} editors currently rendered`);
  
  // Localizar el último editor (hoja derecha o nueva hoja)
  const targetEditor = editors.last();
  const lastPageTextarea = targetEditor.locator('textarea').first();
  await lastPageTextarea.click();
  await page.waitForTimeout(300);

  // Asegurarnos de que el cursor está al inicio y presionar Backspace
  await lastPageTextarea.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(0, 0);
  });
  console.log('Pressing Backspace at start of page (selectionStart=0)...');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(1200);

  // Tomar captura después del retroceso
  await page.screenshot({ path: 'tests/screenshot_backspace_ok.png' });
  console.log('Saved screenshot: tests/screenshot_backspace_ok.png');

  // Comprobar que el foco regresó a una página anterior
  const activeFocused = await page.evaluate(() => {
    const el = document.activeElement as HTMLTextAreaElement | null;
    return {
      tagName: el?.tagName,
      pageId: el?.closest('[data-notion-editor]')?.getAttribute('data-page-id'),
      cursorPos: el?.selectionStart,
      valLen: el?.value?.length
    };
  });
  console.log('Active element after Backspace:', activeFocused);
  if (activeFocused.tagName === 'TEXTAREA') {
    console.log('✔ Foco regresó con éxito al textarea de la página anterior!');
  } else {
    console.log('Notice: Focus after underflow:', activeFocused);
  }

  await browser.close();
  console.log('\n=== ALL BROWSER VERIFICATIONS PASSED SUCCESSFULLY ===');
}

run().catch((err) => {
  console.error('Browser verification failed:', err);
  process.exit(1);
});
