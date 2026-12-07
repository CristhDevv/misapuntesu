import { chromium } from '@playwright/test';

async function verifyProd() {
  console.log('--- VERIFICANDO EN PRODUCCIÓN REAL (VERCEL) ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  console.log('Navegando a https://misapuntesu.vercel.app/books/cmwcrrtgv0001lb08l1n3vdhy ...');
  await page.goto('https://misapuntesu.vercel.app/books/cmwcrrtgv0001lb08l1n3vdhy', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  // Ir a Página 3
  const slider = page.locator('input[type="range"]');
  if (await slider.count() > 0) {
    await slider.fill('2');
    await slider.dispatchEvent('change');
    await page.waitForTimeout(1000);
  }

  // Clic en el título "Red WAN"
  const titleBlock = page.locator('[data-notion-editor="true"]').first().locator('textarea, .cursor-text, [class*="prose-sm"]').first();
  await titleBlock.click();
  await page.waitForTimeout(400);

  const textarea = page.locator('[data-notion-editor="true"]').first().locator('textarea').first();
  await textarea.waitFor({ state: 'visible', timeout: 5000 });

  // Presionar Enter
  console.log('[PROD] Presionando Enter...');
  await textarea.press('Enter');
  await page.waitForTimeout(800);

  // Verificar que se haya creado el renglón debajo en la misma página
  const textareas = page.locator('[data-notion-editor="true"]').first().locator('textarea');
  const count = await textareas.count();
  console.log(`[PROD] Bloques en la misma hoja tras Enter: ${count}`);

  if (count >= 2) {
    console.log('✔ [PROD] PASÓ: Creó el renglón de abajo en la MISMA página sin saltar!');
  } else {
    console.error('❌ [PROD] FALLÓ: No creó el renglón!');
    process.exit(1);
  }

  const sliderVal = await slider.inputValue();
  console.log(`[PROD] Posición de página: ${sliderVal} (debe ser 2)`);
  if (sliderVal === '2') {
    console.log('✔ [PROD] PASÓ: No hubo salto de página!');
  } else {
    console.error('❌ [PROD] FALLÓ: Hubo salto indebido!');
    process.exit(1);
  }

  await page.screenshot({ path: 'tests/screenshot_prod_enter_ok.png' });
  console.log('✔ [PROD] Screenshot guardado con éxito!');

  await browser.close();
  process.exit(0);
}

verifyProd().catch(err => {
  console.error('[PROD] Error:', err);
  process.exit(1);
});
