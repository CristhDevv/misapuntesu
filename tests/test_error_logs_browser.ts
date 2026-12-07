import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'http://localhost:3000';
  const suffix = Date.now().toString();
  const testEmail = `errors_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveErrores2026!';

  const user = await prisma.user.create({
    data: {
      name: 'Estudiante Errores',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Cálculo Vectorial ${suffix}`,
      emoji: '📐',
    },
  });

  const note = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Teorema de Stokes ${suffix}`,
      studyMethod: 'FREE',
      masteryLevel: 'YELLOW_MEDIUM',
      freeContent: 'Relaciona la integral de superficie del rotacional con la integral de línea.',
    },
  });

  const dueDate = new Date();
  dueDate.setDate(dueDate.getDate() + 3);
  await prisma.taskAssignment.create({
    data: {
      subjectId: subject.id,
      title: `Parcial Final ${suffix}`,
      type: 'EXAM',
      dueDate,
      isCompleted: false,
    },
  });

  console.log('--- STARTING MIS ERRORES CHROME VERIFICATION ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    // 1. Login
    await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.click('button[type="submit"]');
    await page.waitForURL(`${baseUrl}/`, { timeout: 15000 });

    // 2. Botón rápido "Registrar error" desde Hoy
    await page.getByRole('button', { name: 'Registrar error' }).click();
    await page.getByText('Registrar error rápido').waitFor({ state: 'visible', timeout: 5000 });

    // Seleccionar apunte relacionado
    const noteSelect = page.locator('select').nth(1);
    await noteSelect.selectOption(note.id);

    const uniqueAnswered = `Usé gradiente en vez de rotacional ${suffix}`;
    const uniqueCorrect = `Usar rotacional del campo vectorial ${suffix}`;
    const uniqueWhy = `Confundí Stokes con divergencia ${suffix}`;

    await page.locator('textarea[placeholder*="escribiste"]').fill(uniqueAnswered);
    await page.locator('textarea[placeholder*="correcto"]').fill(uniqueCorrect);
    await page.locator('input[placeholder*="derivada interna"]').fill(uniqueWhy);

    await page.getByRole('button', { name: 'Guardar error' }).click();
    await page.getByText('Registrar error rápido').waitFor({ state: 'hidden', timeout: 10000 });
    console.log('✔ Error registrado desde el botón rápido en Hoy.');

    // 3. Verificar que aparece en la pestaña "Mis errores" y en "Lista de repaso antes del parcial"
    await page.goto(`${baseUrl}/subjects/${subject.id}?tab=errors`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    const errorsTabText = await page.locator('main').innerText();
    if (!errorsTabText.includes(uniqueAnswered) || !errorsTabText.includes(uniqueCorrect)) {
      throw new Error('El error registrado no aparece en la pestaña Mis errores de la materia.');
    }
    console.log('✔ Error visible en la sección Mis errores de la materia.');

    await page.getByRole('button', { name: /Parciales/ }).click();
    await page.waitForTimeout(300);
    const tasksTabText = await page.locator('main').innerText();
    if (!tasksTabText.includes('Lista de repaso antes del parcial') || !tasksTabText.includes(uniqueCorrect)) {
      throw new Error('No se mostró la lista de repaso de errores antes del parcial.');
    }
    console.log('✔ Lista de repaso antes del parcial visible en la materia.');

    // 4. Verificar Spotlight (Ctrl+K) encuentra el error
    await page.keyboard.press('Control+k');
    const spotlightInput = page.locator('input[placeholder*="Buscar materias"]');
    await spotlightInput.waitFor({ state: 'visible', timeout: 5000 });
    await spotlightInput.fill(`divergencia ${suffix}`);
    await page.getByText('Mis errores', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
    console.log('✔ Spotlight (Ctrl+K) encontró el error en la categoría Mis errores.');

    console.log('\n=== ALL MIS ERRORES CHROME CHECKS PASSED ===');
  } finally {
    await browser.close();
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error('BROWSER TEST FAILED:', err);
  process.exit(1);
});
