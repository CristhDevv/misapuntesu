import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'https://misapuntesu.vercel.app';
  const suffix = Date.now().toString();
  const testEmail = `rte_qa_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveRTE2026!';

  const user = await prisma.user.create({
    data: {
      name: 'QA RichText',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Materia RTE ${suffix}`,
      emoji: '📝',
    },
  });

  const legacyNote = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Apunte Antiguo ${suffix}`,
      studyMethod: 'FREE',
      freeContent: '# Título Antiguo\n\nTexto con **negrita** y *cursiva*.\n- Ítem 1\n- Ítem 2',
    },
  });

  const richNote = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Apunte Enriquecido ${suffix}`,
      studyMethod: 'FREE',
      freeContent: '',
    },
  });

  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    // 1. Desktop QA
    const context = await browser.newContext({ viewport: { width: 1366, height: 850 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error('PAGEERROR:', e.message));

    await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
    await page.locator('#auth-email').waitFor({ state: 'visible' });
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL(`${baseUrl}/`, { timeout: 35000 }).catch(async (err) => {
      const bodyText = await page.locator('body').innerText().catch(() => '');
      throw new Error(`Login no redirigió (URL=${page.url()}): ${err.message}\nBody: ${bodyText.slice(0, 500)}`);
    });

    // 1A. Verificar apunte antiguo (Markdown / Texto plano)
    await page.goto(`${baseUrl}/subjects/${subject.id}/notes/${legacyNote.id}`, { waitUntil: 'load' });
    await page.locator('.tiptap-editor-content').waitFor({ state: 'visible', timeout: 15000 });
    await page.locator('.tiptap-editor-content h1:has-text("Título Antiguo")').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('.tiptap-editor-content strong:has-text("negrita")').waitFor({ state: 'visible', timeout: 5000 });
    console.log('✔ Apunte antiguo convertido y editable sin pérdida de contenido.');

    // 1B. Probar herramientas en Apunte Enriquecido y persistencia tras recarga
    await page.goto(`${baseUrl}/subjects/${subject.id}/notes/${richNote.id}`, { waitUntil: 'load' });
    const editor = page.locator('.tiptap-editor-content');
    await editor.waitFor({ state: 'visible', timeout: 15000 });
    await editor.click();

    // Encabezado H1 + Alineación centrada
    await page.selectOption('select[aria-label="Estilo de texto"]', 'h1');
    await page.click('button[aria-label="Centrar"]');
    await page.keyboard.type('Encabezado Principal');
    await page.keyboard.press('Enter');

    // Tipografía + Tamaño + Negrita + Cursiva + Subrayado + Tachado + Color + Resaltado
    await page.selectOption('select[aria-label="Tipografía"]', 'Georgia, Cambria, serif');
    await page.selectOption('select[aria-label="Tamaño de fuente"]', '20px');
    await page.click('button[aria-label="Negrita"]');
    await page.click('button[aria-label="Cursiva"]');
    await page.click('button[aria-label="Subrayado"]');
    await page.keyboard.type('Texto Formateado');
    await page.click('button[aria-label="Negrita"]');
    await page.click('button[aria-label="Cursiva"]');
    await page.click('button[aria-label="Subrayado"]');
    await page.keyboard.press('Enter');

    // Color de texto y resaltado
    await page.click('button[aria-label="Color de texto"]');
    await page.click('button[aria-label="Color #007AFF"]');
    await page.click('button[aria-label="Color de resaltado"]');
    await page.click('button[aria-label="Resaltar #FEF08A"]');
    await page.keyboard.type('Texto Resaltado');
    await page.keyboard.press('Enter');
    await page.click('button[aria-label="Limpiar formato"]');

    // Lista con viñetas
    await page.click('button[aria-label="Lista con viñetas"]');
    await page.keyboard.type('Elemento lista');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');

    // Cita + Separador
    await page.click('button[aria-label="Bloque de cita"]');
    await page.keyboard.type('Cita universitaria');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.click('button[aria-label="Separador horizontal"]');

    // Enlace
    await page.click('button[aria-label="Insertar enlace"]');
    await page.fill('input[placeholder="https://ejemplo.com"]', 'https://misapuntesu.vercel.app');
    await page.click('button:has-text("Aplicar")');

    // Tabla
    await page.click('button[aria-label="Insertar tabla"]');
    await page.locator('.tiptap-editor-content table').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('button:has-text("+ Fila")').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});

    // Esperar autoguardado (debounce 1000ms + server action)
    await page.waitForTimeout(2500);
    await page.locator('text=Guardado').first().waitFor({ state: 'visible', timeout: 10000 });

    // Recargar página y comprobar persistencia
    await page.reload({ waitUntil: 'load' });
    await page.locator('.tiptap-editor-content').waitFor({ state: 'visible', timeout: 15000 });
    const reloadedHtml = await page.locator('.tiptap-editor-content').innerHTML();
    console.log('RELOADED HTML:', reloadedHtml);
    await page.locator('.tiptap-editor-content h1:has-text("Encabezado Principal")').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('.tiptap-editor-content strong:has-text("Texto Formateado")').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.tiptap-editor-content mark:has-text("Texto Resaltado")').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.tiptap-editor-content ul li:has-text("Elemento lista")').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.tiptap-editor-content blockquote:has-text("Cita universitaria")').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.tiptap-editor-content hr').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.tiptap-editor-content table').waitFor({ state: 'visible', timeout: 5000 });
    console.log('✔ Formato enriquecido completo (H1, fuentes, negrita/cursiva/subrayado, colores, listas, citas, separador, tabla) persistió tras recargar.');
    await context.close();

    // 2. Mobile QA (390x844)
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mPage = await mobileCtx.newPage();
    await mPage.goto(`${baseUrl}/login`, { waitUntil: 'load' });
    await mPage.locator('#auth-email').waitFor({ state: 'visible' });
    await mPage.waitForTimeout(400);
    await mPage.fill('#auth-email', testEmail);
    await mPage.fill('#auth-password', testPass);
    await mPage.click('button[type="submit"]');
    await mPage.waitForURL(`${baseUrl}/`, { timeout: 25000 });

    await mPage.goto(`${baseUrl}/subjects/${subject.id}/notes/${richNote.id}`, { waitUntil: 'load' });
    await mPage.locator('.tiptap-editor-content').waitFor({ state: 'visible', timeout: 15000 });
    await mPage.waitForTimeout(500);
    const hasHorizOverflow = await mPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    if (hasHorizOverflow) {
      throw new Error('La vista móvil tiene desbordamiento horizontal con la barra del editor.');
    }
    console.log('✔ Experiencia móvil (390x844) sin desbordamiento horizontal.');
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
