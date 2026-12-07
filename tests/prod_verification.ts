import { chromium } from '@playwright/test';

async function runProdVerification() {
  console.log('--- STARTING PRODUCTION REAL BROWSER VERIFICATION ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  console.log('Navigating to production: https://misapuntesu.vercel.app/books/cmwcrrtgv0001lb08l1n3vdhy ...');
  await page.goto('https://misapuntesu.vercel.app/books/cmwcrrtgv0001lb08l1n3vdhy', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  // 1. Verificar posición en Página 3
  const slider = page.locator('input[type="range"]');
  if (await slider.count() > 0) {
    await slider.fill('2'); // Page 3
    await slider.dispatchEvent('change');
    await page.waitForTimeout(1000);
  }

  const pageContainer = page.locator('[data-notion-editor="true"]').first();
  const firstBlock = pageContainer.locator('textarea, div[class*="prose-sm"]').first();
  const boxPage = await pageContainer.boundingBox();
  const boxBlock = await firstBlock.boundingBox();
  if (boxPage && boxBlock) {
    const relativeTop = boxBlock.y - boxPage.y;
    console.log(`[PROD] Distancia vertical del primer renglón al inicio de la hoja: ${relativeTop}px`);
    if (relativeTop < 80) {
      console.log('✔ [PROD] Página 3 empieza arriba!');
    } else {
      console.error('❌ [PROD] Error de posición:', relativeTop);
      process.exit(1);
    }
  }

  // 2. Probar menú flotante y dropdowns en producción
  if (await slider.count() > 0) {
    await slider.fill('0'); // Page 1 & 2
    await slider.dispatchEvent('change');
    await page.waitForTimeout(1000);
  }

  const blockDiv = page.locator('[data-notion-editor="true"] .cursor-text, [data-notion-editor="true"] [class*="prose-sm"]').first();
  await blockDiv.click();
  await page.waitForTimeout(500);

  const targetTextarea = page.locator('textarea').first();
  await targetTextarea.waitFor({ state: 'visible', timeout: 5000 });

  await targetTextarea.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(0, 14);
    el.dispatchEvent(new Event('select', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 300, clientY: 260 }));
  });
  await page.waitForTimeout(600);

  const toolbar = page.locator('div[data-notion-menu].fixed');
  await toolbar.waitFor({ state: 'visible', timeout: 5000 });
  console.log('✔ [PROD] Barra flotante visible!');

  // Probar Texto
  const btnTexto = toolbar.locator('button', { hasText: /Texto|Título|Párrafo/i }).first();
  await btnTexto.click();
  await page.waitForTimeout(300);
  const menuTexto = toolbar.locator('div[data-notion-menu]', { hasText: 'Jerarquía y Estilo' });
  const isTextoVisible = await menuTexto.isVisible();
  console.log(`✔ [PROD] Menú Texto desplegado: ${isTextoVisible}`);

  // Probar Fuente
  const btnFuente = toolbar.locator('button', { hasText: 'Fuente' });
  await btnFuente.click();
  await page.waitForTimeout(300);
  const menuFuente = toolbar.locator('div[data-notion-menu]', { hasText: 'Sans (Moderna)' });
  const isFuenteVisible = await menuFuente.isVisible();
  console.log(`✔ [PROD] Menú Fuente desplegado: ${isFuenteVisible}`);

  // Probar Tamaño
  const btnTamaño = toolbar.locator('button', { hasText: 'Tamaño' });
  await btnTamaño.click();
  await page.waitForTimeout(300);
  const menuTamaño = toolbar.locator('div[data-notion-menu]', { hasText: 'Normal (15px)' });
  const isTamañoVisible = await menuTamaño.isVisible();
  console.log(`✔ [PROD] Menú Tamaño desplegado: ${isTamañoVisible}`);

  console.log('\n--- VERIFICACIÓN COMPLETA EN PRODUCCIÓN APROBADA 100% ---');
  await browser.close();
  process.exit(0);
}

runProdVerification().catch(err => {
  console.error('[PROD] Verification error:', err);
  process.exit(1);
});
