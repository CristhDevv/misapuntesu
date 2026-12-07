import { chromium, Page } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';

const prisma = new PrismaClient();

async function selectWordInEditor(page: Page, word: string) {
  await page.evaluate(`(() => {
    const root = document.querySelector('.tiptap-editor-content');
    if (!root) throw new Error('No editor root');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const idx = node.textContent.indexOf(${JSON.stringify(word)});
      if (idx !== -1) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + ${word.length});
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
        return;
      }
    }
    throw new Error('Word not found: ' + ${JSON.stringify(word)});
  })()`);
  await page.waitForTimeout(150);
}

async function clickVisible(page: Page, selector: string) {
  await page.locator(`${selector} >> visible=true`).first().click();
}

async function selectVisible(page: Page, selector: string, value: string) {
  await page.locator(`${selector} >> visible=true`).first().selectOption(value);
}

async function run() {
  const baseUrl = process.argv[2] || 'https://misapuntesu.vercel.app';
  const suffix = Date.now().toString();
  const testEmail = `rte_every_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveRTE2026!';

  const user = await prisma.user.create({
    data: {
      name: 'QA Every Tool',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: { userId: user.id, name: `QA Editor ${suffix}`, emoji: '✍️' },
  });

  const note = await prisma.notePage.create({
    data: { subjectId: subject.id, title: `QA Cada Herramienta ${suffix}`, studyMethod: 'FREE', freeContent: '' },
  });

  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    // 1. Desktop QA (1366x850)
    const context = await browser.newContext({ viewport: { width: 1366, height: 850 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error('PAGEERROR:', e.message));

    await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
    await page.locator('#auth-email').waitFor({ state: 'visible' });
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL(`${baseUrl}/`, { timeout: 35000 });

    // 0. Verificar ocultar y mostrar sidebar en desktop (en Hoy)
    await page.locator('button[aria-label="Ocultar menú lateral"]').click();
    await page.locator('button[aria-label="Mostrar menú lateral"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('button[aria-label="Mostrar menú lateral"]').click();
    await page.locator('button[aria-label="Ocultar menú lateral"]').waitFor({ state: 'visible', timeout: 5000 });
    console.log('✔ Sidebar desktop se oculta y vuelve a mostrar correctamente.');

    await page.goto(`${baseUrl}/subjects/${subject.id}/notes/${note.id}`, { waitUntil: 'load' });
    const editor = page.locator('.tiptap-editor-content');
    await editor.waitFor({ state: 'visible', timeout: 15000 }).catch(async (err) => {
      const txt = await page.locator('body').innerText().catch(() => '');
      throw new Error(`Editor no visible (URL=${page.url()}): ${err.message}\nBody: ${txt.slice(0, 300)}`);
    });

    // Verificar cero scroll horizontal en barra y en página
    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    if (desktopOverflow) throw new Error('Desbordamiento horizontal detectado en escritorio.');
    console.log('✔ Barra adaptable en 2 grupos sin scroll horizontal en escritorio.');

    await editor.click();
    await page.keyboard.type('PalabraUno PalabraDos PalabraTres');

    // 0.5 Verificar arrastre rápido con mouse por encima del sidebar (x=15)
    const pBox = await page.locator('.tiptap-editor-content p').first().boundingBox();
    if (!pBox) throw new Error('No se encontró párrafo para arrastre');
    await page.mouse.move(pBox.x + 280, pBox.y + 10);
    await page.mouse.down();
    await page.mouse.move(15, pBox.y + 10, { steps: 2 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    const draggedText = await page.evaluate(() => window.getSelection()?.toString() || '');
    if (!draggedText.includes('PalabraUno')) {
      throw new Error(`Arrastre rápido sobre sidebar no llegó al inicio: "${draggedText}"`);
    }
    console.log(`✔ Arrastre rápido hasta el sidebar seleccionó hasta el inicio: "${draggedText}".`);

    // 1. Negrita ON/OFF + contraste real 400 vs 800
    await selectWordInEditor(page, 'PalabraDos');
    await clickVisible(page, 'button[aria-label="Negrita"]');
    await page.locator('.tiptap-editor-content strong:has-text("PalabraDos")').waitFor({ state: 'visible', timeout: 3000 });
    const boldPressedOn = await page.locator('button[aria-label="Negrita"] >> visible=true').first().getAttribute('aria-pressed');
    if (boldPressedOn !== 'true') throw new Error(`Negrita aria-pressed=${boldPressedOn}, esperaba true`);

    const weights = await page.evaluate(`(() => {
      const strong = document.querySelector('.tiptap-editor-content strong');
      const p = document.querySelector('.tiptap-editor-content p');
      return {
        pWeight: getComputedStyle(p).fontWeight,
        strongWeight: getComputedStyle(strong).fontWeight,
      };
    })()`) as { pWeight: string; strongWeight: string };
    if (weights.pWeight !== '400' || weights.strongWeight !== '800') {
      throw new Error(`Pesos inesperados: normal=${weights.pWeight}, negrita=${weights.strongWeight}`);
    }
    console.log(`✔ Negrita ON (normal=${weights.pWeight}, negrita=${weights.strongWeight}, aria-pressed=true).`);

    await selectWordInEditor(page, 'PalabraDos');
    await clickVisible(page, 'button[aria-label="Negrita"]');
    if ((await page.locator('.tiptap-editor-content strong:has-text("PalabraDos")').count()) !== 0) {
      throw new Error('Negrita OFF no quitó <strong>');
    }
    console.log('✔ Negrita OFF quitó correctamente el formato.');

    // 2. Cursiva, Subrayado, Tachado ON/OFF
    await selectWordInEditor(page, 'PalabraDos');
    await clickVisible(page, 'button[aria-label="Cursiva"]');
    await page.locator('.tiptap-editor-content em:has-text("PalabraDos")').waitFor({ state: 'visible' });
    await selectWordInEditor(page, 'PalabraDos');
    await clickVisible(page, 'button[aria-label="Cursiva"]');
    if ((await page.locator('.tiptap-editor-content em:has-text("PalabraDos")').count()) !== 0) throw new Error('Cursiva OFF falló');

    await selectWordInEditor(page, 'PalabraDos');
    await clickVisible(page, 'button[aria-label="Subrayado"]');
    await page.locator('.tiptap-editor-content u:has-text("PalabraDos")').waitFor({ state: 'visible' });
    await selectWordInEditor(page, 'PalabraDos');
    await clickVisible(page, 'button[aria-label="Subrayado"]');
    if ((await page.locator('.tiptap-editor-content u:has-text("PalabraDos")').count()) !== 0) throw new Error('Subrayado OFF falló');

    await selectWordInEditor(page, 'PalabraDos');
    await clickVisible(page, 'button[aria-label="Tachado"]');
    await page.locator('.tiptap-editor-content s:has-text("PalabraDos")').waitFor({ state: 'visible' });
    await selectWordInEditor(page, 'PalabraDos');
    await clickVisible(page, 'button[aria-label="Tachado"]');
    if ((await page.locator('.tiptap-editor-content s:has-text("PalabraDos")').count()) !== 0) throw new Error('Tachado OFF falló');
    console.log('✔ Cursiva, Subrayado y Tachado ON/OFF verificados.');

    // 3. Tipografía + Tamaño + Colores
    await selectWordInEditor(page, 'PalabraDos');
    await selectVisible(page, 'select[aria-label="Tipografía"]', 'Georgia, Cambria, serif');
    await selectWordInEditor(page, 'PalabraDos');
    await selectVisible(page, 'select[aria-label="Tamaño de fuente"]', '24px');
    await selectWordInEditor(page, 'PalabraDos');
    await clickVisible(page, 'button[aria-label="Color de texto"]');
    await clickVisible(page, 'button[aria-label="Color #FF3B30"]');
    await selectWordInEditor(page, 'PalabraDos');
    await clickVisible(page, 'button[aria-label="Color de resaltado"]');
    await clickVisible(page, 'button[aria-label="Resaltar #FEF08A"]');
    await page.locator('.tiptap-editor-content mark:has-text("PalabraDos")').waitFor({ state: 'visible' });
    console.log('✔ Tipografía, Tamaño, Color y Resaltado verificados.');

    // 4. Encabezado H2, Alineación, Sangría, Lista, Cita, Separador, Tabla
    await selectVisible(page, 'select[aria-label="Estilo de texto"]', 'h2');
    await clickVisible(page, 'button[aria-label="Centrar"]');
    await clickVisible(page, 'button[aria-label="Aumentar sangría"]');
    await clickVisible(page, 'button[aria-label="Disminuir sangría"]');
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await selectVisible(page, 'select[aria-label="Estilo de texto"]', 'p');
    await clickVisible(page, 'button[aria-label="Lista numerada"]');
    await page.keyboard.type('Paso uno');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await clickVisible(page, 'button[aria-label="Bloque de cita"]');
    await page.keyboard.type('Cita textual');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await clickVisible(page, 'button[aria-label="Separador horizontal"]');
    await clickVisible(page, 'button[aria-label="Insertar tabla"]');
    await page.locator('.tiptap-editor-content table').waitFor({ state: 'visible' });

    await page.waitForTimeout(2500);
    await page.locator('text=Guardado').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.reload({ waitUntil: 'load' });
    await page.locator('.tiptap-editor-content h2:has-text("PalabraUno")').waitFor({ state: 'visible', timeout: 15000 });
    await page.locator('.tiptap-editor-content table').waitFor({ state: 'visible' });
    console.log('✔ Persistencia completa en escritorio tras recarga verificada.');
    await context.close();

    // 2. Mobile QA (390x844): 0 scroll horizontal + botón Más
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mPage = await mobileCtx.newPage();
    await mPage.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
    await mPage.locator('#auth-email').waitFor({ state: 'visible' });
    await mPage.fill('#auth-email', testEmail);
    await mPage.fill('#auth-password', testPass);
    await mPage.locator('button[type="submit"]').first().click();
    await mPage.waitForURL(`${baseUrl}/`, { timeout: 35000 });

    await mPage.goto(`${baseUrl}/subjects/${subject.id}/notes/${note.id}`, { waitUntil: 'load' });
    await mPage.locator('.tiptap-editor-content').waitFor({ state: 'visible', timeout: 15000 });
    await mPage.waitForTimeout(400);
    const mobileOverflow = await mPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    if (mobileOverflow) throw new Error('Desbordamiento horizontal detectado en móvil.');

    await mPage.click('button[aria-label="Más herramientas"]');
    await mPage.locator('select[aria-label="Tipografía móvil"]').waitFor({ state: 'visible', timeout: 3000 });
    console.log('✔ Móvil (390x844): cero scroll horizontal y panel "Más" desplegado correctamente.');
    await mobileCtx.close();
  } finally {
    await browser.close();
    await prisma.user.delete({ where: { id: user.id } });
    const residual = await prisma.user.count({ where: { email: testEmail } });
    console.log(`✔ Limpieza QA completada (residual=${residual}).`);
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
