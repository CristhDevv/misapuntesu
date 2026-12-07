import { chromium } from '@playwright/test';

async function testEnterKey() {
  console.log('--- STARTING REAL BROWSER ENTER KEY TEST ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  console.log('Navigating to http://localhost:3000/books/cmwcrrtgv0001lb08l1n3vdhy ...');
  await page.goto('http://localhost:3000/books/cmwcrrtgv0001lb08l1n3vdhy', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  // Navigate to Page 3
  const slider = page.locator('input[type="range"]');
  if (await slider.count() > 0) {
    await slider.fill('2'); // Page 3
    await slider.dispatchEvent('change');
    await page.waitForTimeout(1000);
  }

  // 1. Verify Page 3 is active and how many pages exist
  const headerText = await page.textContent('body');
  console.log('Verificando pliego actual...');

  // Click on the title block "Red WAN"
  const titleBlock = page.locator('[data-notion-editor="true"]').first().locator('textarea, .cursor-text, [class*="prose-sm"]').first();
  await titleBlock.click();
  await page.waitForTimeout(400);

  // Focus textarea
  const textarea = page.locator('[data-notion-editor="true"]').first().locator('textarea').first();
  await textarea.waitFor({ state: 'visible', timeout: 5000 });
  console.log('✔ Textarea de título enfocado!');

  // Press Enter at the end of the title
  console.log('Presionando Enter en el título...');
  await textarea.press('Enter');
  await page.waitForTimeout(800);

  // VERIFY: Did it stay on Page 3 and create a second block below the title?
  const allTextareas = page.locator('[data-notion-editor="true"]').first().locator('textarea');
  const count = await allTextareas.count();
  console.log(`Cantidad de bloques en la misma página tras presionar Enter: ${count}`);

  if (count >= 2) {
    console.log('✔ PASÓ: Se creó un nuevo renglón/bloque ABAJO en la MISMA página!');
  } else {
    console.error('❌ FALLÓ: No se creó el bloque debajo o saltó de página!');
    process.exit(1);
  }

  // Type in the new paragraph below the title
  const secondTextarea = allTextareas.nth(1);
  await secondTextarea.fill('Una red de área amplia (WAN) conecta múltiples redes de área local a través de grandes distancias.');
  await page.waitForTimeout(1000);

  // Verify slider/page position has NOT jumped to a new page
  const sliderVal = await slider.inputValue();
  console.log(`Valor del slider tras escribir: ${sliderVal} (debe ser 2 para página 3)`);
  if (sliderVal === '2') {
    console.log('✔ PASÓ: Permaneció en la Página 3 sin saltar de página!');
  } else {
    console.error('❌ FALLÓ: Cambió de página indebidamente!');
    process.exit(1);
  }

  // Take screenshot
  await page.screenshot({ path: 'tests/screenshot_enter_fixed.png' });
  console.log('Screenshot guardado: tests/screenshot_enter_fixed.png');

  console.log('\n--- VERIFICACIÓN EN NAVEGADOR EXITOSA AL 100% ---');
  await browser.close();
  process.exit(0);
}

testEnterKey().catch(err => {
  console.error('Error during test:', err);
  process.exit(1);
});
