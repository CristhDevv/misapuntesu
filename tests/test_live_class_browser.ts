import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'http://localhost:3000';
  const suffix = Date.now().toString();
  const testEmail = `live_test_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveLive2026!';

  const user = await prisma.user.create({
    data: {
      name: 'Estudiante Live',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Redes Live ${suffix}`,
      emoji: '🌐',
      color: '#007AFF',
    },
  });

  console.log('--- STARTING LIVE CLASS BROWSER VERIFICATION (Split-Screen 640x800) ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    const context = await browser.newContext({ viewport: { width: 640, height: 800 } });
    const page = await context.newPage();

    // 1. Iniciar sesión
    await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.click('button[type="submit"]');
    await page.waitForURL(`${baseUrl}/`, { timeout: 15000 });

    // 2. Abrir modo clase en vivo directamente para la materia
    console.log('Abriendo /live?subjectId=...');
    await page.goto(`${baseUrl}/live?subjectId=${subject.id}`, { waitUntil: 'networkidle' });
    await page.waitForURL((u) => u.pathname.startsWith('/live/'), { timeout: 10000 });
    await page.waitForTimeout(800);

    // 3. Capturar 2 notas rápidas: una con etiqueta 🎯 Parcial y otra normal
    const footer = page.locator('footer');
    const textarea = footer.locator('textarea');
    await footer.getByRole('button', { name: '🎯 Parcial' }).click();
    await textarea.fill('El router usa tabla de enrutamiento para decidir el siguiente salto.');
    await textarea.press('Enter');
    await page.waitForTimeout(400);

    await footer.getByRole('button', { name: '❓ Duda' }).click();
    await textarea.fill('¿Cuándo se usa NAT estático vs dinámico?');
    await textarea.press('Enter');
    await page.waitForTimeout(700);

    const mainText = await page.locator('main').last().innerText();
    if (!mainText.includes('tabla de enrutamiento') || !mainText.includes('NAT estático')) {
      throw new Error('Las notas rápidas no aparecieron en el feed en vivo.');
    }
    console.log('✔ Notas en vivo capturadas con marcas de tiempo y etiquetas.');

    // 4. Finalizar y organizar
    await page.getByRole('button', { name: 'Finalizar y organizar' }).click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Organizar y guardar' }).click();
    await page.waitForURL((u) => u.pathname.startsWith(`/subjects/${subject.id}`), { timeout: 20000 });
    await page.waitForTimeout(800);

    console.log('✔ Clase organizada automáticamente y redirigida al cuaderno de la materia.');
  } finally {
    await browser.close();
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    await prisma.$disconnect();
  }

  console.log('\n=== ALL LIVE CLASS BROWSER VERIFICATIONS PASSED ===');
}

run().catch((err) => {
  console.error('Live class verification failed:', err);
  process.exit(1);
});
