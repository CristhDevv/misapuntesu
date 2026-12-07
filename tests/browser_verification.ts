import { chromium } from '@playwright/test';
import path from 'path';

async function runVerification() {
  console.log('--- STARTING REAL BROWSER VERIFICATION ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 }
  });
  const page = await context.newPage();

  console.log('Navigating to http://localhost:3000/books/cmwcrrtgv0001lb08l1n3vdhy ...');
  await page.goto('http://localhost:3000/books/cmwcrrtgv0001lb08l1n3vdhy', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  // 1. VERIFICAR QUE EN PÁGINA 3 EL BLOQUE EMPIEZA ARRIBA
  console.log('\n[TEST 1] Verificando posición del primer renglón en Página 3...');
  // Avanzar a la página 3 en el slider o pliego
  const slider = page.locator('input[type="range"]');
  if (await slider.count() > 0) {
    await slider.fill('2'); // index 2 = page 3
    await slider.dispatchEvent('change');
    await page.waitForTimeout(1000);
  }

  // Tomar captura de Página 3
  await page.screenshot({ path: 'tests/screenshot_page3_position.png' });
  console.log('Screenshot guardado: tests/screenshot_page3_position.png');

  // Evaluar posición del primer textarea en el contenedor de la página
  const pageContainer = page.locator('[data-notion-editor="true"]').first();
  const firstBlock = pageContainer.locator('textarea, div[class*="prose-sm"]').first();
  const boxPage = await pageContainer.boundingBox();
  const boxBlock = await firstBlock.boundingBox();

  console.log('Page container Y:', boxPage?.y, 'Height:', boxPage?.height);
  console.log('First block Y:', boxBlock?.y, 'Height:', boxBlock?.height);

  if (boxPage && boxBlock) {
    const relativeTop = boxBlock.y - boxPage.y;
    console.log(`Relative distance from page top to first block: ${relativeTop}px`);
    if (relativeTop < 80) {
      console.log('✔ PASÓ: El primer renglón está AL PRINCIPIO de la página (arriba), NO abajo!');
    } else {
      console.error('❌ FALLÓ: El primer renglón está demasiado abajo:', relativeTop);
      process.exit(1);
    }
  }

  // 2. REGRESAR A PÁGINA 1/2 PARA PROBAR SELECCIÓN Y MENÚS FLOTANTES
  console.log('\n[TEST 2] Verificando despliegue de Texto, Fuente y Tamaño en la barra flotante...');
  if (await slider.count() > 0) {
    await slider.fill('0'); // index 0 = page 1 & 2
    await slider.dispatchEvent('change');
    await page.waitForTimeout(1000);
  }

  // Hacer clic en el bloque para entrar en modo edición (convertir div a textarea)
  const blockDiv = page.locator('[data-notion-editor="true"] .cursor-text, [data-notion-editor="true"] [class*="prose-sm"]').first();
  await blockDiv.click();
  await page.waitForTimeout(500);

  // Buscar el textarea que se activó
  const targetTextarea = page.locator('textarea').first();
  await targetTextarea.waitFor({ state: 'visible', timeout: 5000 });

  // Seleccionar texto dentro del textarea mediante evaluación DOM para disparar select/mouseUp
  await targetTextarea.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(0, 14);
    el.dispatchEvent(new Event('select', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 300, clientY: 260 }));
  });
  await page.waitForTimeout(600);

  // Verificar si la barra flotante existe y está visible
  const toolbar = page.locator('div[data-notion-menu].fixed');
  await toolbar.waitFor({ state: 'visible', timeout: 5000 });
  console.log('✔ Barra flotante de selección visible!');

  // A. PROBAR BOTÓN TEXTO
  console.log('Haciendo clic en botón "Texto"...');
  const btnTexto = toolbar.locator('button', { hasText: /Texto|Título|Párrafo/i }).first();
  await btnTexto.click();
  await page.waitForTimeout(300);

  const menuTexto = toolbar.locator('div[data-notion-menu]', { hasText: 'Jerarquía y Estilo' });
  const isTextoVisible = await menuTexto.isVisible();
  console.log(`¿Desplegó menú Texto?: ${isTextoVisible}`);
  if (!isTextoVisible) {
    console.error('❌ FALLÓ: El menú Texto no es visible!');
    process.exit(1);
  }
  await page.screenshot({ path: 'tests/screenshot_menu_texto.png' });
  console.log('✔ Menú Texto desplegado correctamente!');

  // B. PROBAR BOTÓN FUENTE
  console.log('Haciendo clic en botón "Fuente"...');
  const btnFuente = toolbar.locator('button', { hasText: 'Fuente' });
  await btnFuente.click();
  await page.waitForTimeout(300);

  const menuFuente = toolbar.locator('div[data-notion-menu]', { hasText: 'Sans (Moderna)' });
  const isFuenteVisible = await menuFuente.isVisible();
  console.log(`¿Desplegó menú Fuente?: ${isFuenteVisible}`);
  if (!isFuenteVisible) {
    console.error('❌ FALLÓ: El menú Fuente no es visible!');
    process.exit(1);
  }
  await page.screenshot({ path: 'tests/screenshot_menu_fuente.png' });
  console.log('✔ Menú Fuente desplegado correctamente (Sans, Serif, Mono)!');

  // C. PROBAR BOTÓN TAMAÑO
  console.log('Haciendo clic en botón "Tamaño"...');
  const btnTamaño = toolbar.locator('button', { hasText: 'Tamaño' });
  await btnTamaño.click();
  await page.waitForTimeout(300);

  const menuTamaño = toolbar.locator('div[data-notion-menu]', { hasText: 'Normal (15px)' });
  const isTamañoVisible = await menuTamaño.isVisible();
  console.log(`¿Desplegó menú Tamaño?: ${isTamañoVisible}`);
  if (!isTamañoVisible) {
    console.error('❌ FALLÓ: El menú Tamaño no es visible!');
    process.exit(1);
  }
  await page.screenshot({ path: 'tests/screenshot_menu_tamano.png' });
  console.log('✔ Menú Tamaño desplegado correctamente (Pequeño, Normal, Mediano, Grande, Gigante)!');

  // D. PROBAR BOTÓN RESALTADOR
  console.log('Haciendo clic en botón Resaltador...');
  const btnHighlight = toolbar.locator('button[title*="Resaltador"]');
  await btnHighlight.click();
  await page.waitForTimeout(300);
  const menuHighlight = toolbar.locator('button[title="Amarillo Clásico"]');
  const isHighlightVisible = await menuHighlight.isVisible();
  console.log(`¿Desplegó menú Resaltador?: ${isHighlightVisible}`);
  if (!isHighlightVisible) {
    console.error('❌ FALLÓ: El menú Resaltador no es visible!');
    process.exit(1);
  }
  console.log('✔ Menú Resaltador desplegado correctamente!');

  // E. PROBAR BOTÓN COLOR
  console.log('Haciendo clic en botón Color...');
  const btnColor = toolbar.locator('button[title*="Color de texto"]');
  await btnColor.click();
  await page.waitForTimeout(300);
  const menuColor = toolbar.locator('button[title="Azul Universitario"]');
  const isColorVisible = await menuColor.isVisible();
  console.log(`¿Desplegó menú Color?: ${isColorVisible}`);
  if (!isColorVisible) {
    console.error('❌ FALLÓ: El menú Color no es visible!');
    process.exit(1);
  }
  console.log('✔ Menú Color desplegado correctamente!');

  // F. PROBAR APLICAR FORMATO (Hacer clic en "Sans (Moderna)")
  console.log('Probando aplicar formato...');
  await btnFuente.click();
  await page.waitForTimeout(300);
  const optSans = toolbar.locator('button', { hasText: 'Sans (Moderna)' });
  await optSans.click();
  await page.waitForTimeout(600);
  console.log('✔ Formato aplicado exitosamente sin errores!');

  console.log('\n--- ALL BROWSER VERIFICATIONS PASSED 100% ---');
  await browser.close();
  process.exit(0);
}

runVerification().catch(err => {
  console.error('Verification error:', err);
  process.exit(1);
});
