import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'https://misapuntesu.vercel.app';
  const suffix = Date.now().toString();
  const testEmail = `full_note_qa_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveFullNote2026!';

  const user = await prisma.user.create({
    data: {
      name: 'QA Apuntes Completos',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Materia Full QA ${suffix}`,
      emoji: '📘',
    },
  });

  const note = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Tesis central QA ${suffix}`,
      studyMethod: 'FREE',
      freeContent: 'Apunte de prueba a ancho completo.',
    },
  });

  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 850 } });
    const page = await context.newPage();

    await page.goto(`${baseUrl}/login`, { waitUntil: 'load' });
    await page.locator('#auth-email').waitFor({ state: 'visible' });
    await page.waitForTimeout(400);
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.click('button[type="submit"]');
    await page.waitForURL(`${baseUrl}/`, { timeout: 25000 });

    // 1. Ir a la materia y comprobar que NO hay Split View y que al hacer clic en la tarjeta abre la vista dedicada
    await page.goto(`${baseUrl}/subjects/${subject.id}`, { waitUntil: 'load' });
    await page.waitForTimeout(500);

    const card = page.getByRole('heading', { name: note.title, exact: true });
    await card.waitFor({ state: 'visible', timeout: 10000 });

    // Verificar que no existe el editor inline en la vista de materia
    const editorInSubjectPage = await page.locator('button:has-text("Probarme")').count();
    if (editorInSubjectPage > 0) {
      throw new Error('Todavía aparece el editor embebido en la pestaña Apuntes de la materia.');
    }
    console.log('✔ Pestaña Apuntes muestra la cuadrícula limpia sin Split View.');

    await card.click();
    await page.waitForURL(`${baseUrl}/subjects/${subject.id}/notes/${note.id}`, { timeout: 15000 });
    await page.waitForTimeout(600);
    console.log('✔ Clic en la tarjeta abrió la vista dedicada de la hoja de apuntes.');

    // 2. Medir ancho de la hoja antes y después de Modo Enfoque
    const noteCard = page.locator('main > div.apple-card').first();
    await noteCard.waitFor({ state: 'visible' });
    const normalBox = await noteCard.boundingBox();
    if (!normalBox || normalBox.width < 1000) {
      throw new Error(`La hoja de apuntes no ocupa el ancho completo (width=${normalBox?.width})`);
    }
    console.log(`✔ Hoja a ancho completo en vista normal: ${Math.round(normalBox.width)}px (en viewport 1366px).`);

    await page.locator('button:has-text("Enfoque")').click();
    await page.waitForTimeout(300);
    const focusBox = await noteCard.boundingBox();
    if (!focusBox || focusBox.width <= normalBox.width + 150) {
      throw new Error(`Modo Enfoque no expandió la hoja (normal=${normalBox.width}, focus=${focusBox?.width})`);
    }
    console.log(`✔ Modo Enfoque ocultó el sidebar y expandió la hoja a ${Math.round(focusBox.width)}px.`);

    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const restoredBox = await noteCard.boundingBox();
    if (!restoredBox || restoredBox.width >= focusBox.width - 100) {
      throw new Error('Escape no restauró el sidebar tras salir de Modo Enfoque.');
    }
    console.log(`✔ Tecla Escape restauró el sidebar (${Math.round(restoredBox.width)}px).`);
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
