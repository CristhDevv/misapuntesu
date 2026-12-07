import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'http://localhost:3000';
  const suffix = Date.now().toString();
  const testEmail = `recall_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveRecall2026!';

  const user = await prisma.user.create({
    data: {
      name: 'Estudiante Recall',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Arquitectura ${suffix}`,
      emoji: '🧠',
    },
  });

  const note = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Patrón Observer ${suffix}`,
      studyMethod: 'FREE',
      masteryLevel: 'YELLOW_MEDIUM',
      freeContent: 'El sujeto notifica automáticamente a todos sus observadores suscritos.',
    },
  });

  console.log('--- STARTING ACTIVE RECALL (PROBARME) CHROME VERIFICATION ---');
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

    // 2. Ir al apunte y pulsar "Probarme"
    await page.goto(`${baseUrl}/subjects/${subject.id}?noteId=${note.id}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);

    await page.getByRole('button', { name: 'Probarme' }).click();
    await page.waitForTimeout(300);

    const hiddenCheck = await page.locator('main').innerText();
    if (hiddenCheck.includes('observadores suscritos')) {
      throw new Error('El contenido del apunte NO se ocultó al iniciar Probarme.');
    }
    console.log('✔ Contenido oculto al pulsar "Probarme".');

    // 3. Escribir respuesta y pulsar "Comparar"
    const recallBox = page.locator('textarea[placeholder*="recuerdas"]');
    await recallBox.fill('Un objeto avisa a otros cuando cambia su estado.');
    await page.getByRole('button', { name: 'Comparar' }).click();
    await page.waitForTimeout(300);

    const compareText = await page.locator('main').innerText();
    if (
      !compareText.includes('Un objeto avisa a otros') ||
      !compareText.includes('observadores suscritos') ||
      !compareText.includes('¿Cómo te fue?')
    ) {
      throw new Error('La vista Comparar no mostró ambas respuestas ni la pregunta "¿Cómo te fue?".');
    }
    console.log('✔ Vista Comparar mostró respuesta del estudiante junto al apunte original.');

    // 4. Elegir "Mal" -> verificar que pasa a rojo (RED_HARD) y guarda intento
    await page.getByRole('button', { name: 'Mal', exact: true }).click();
    await page.getByText('¿Cómo te fue?').waitFor({ state: 'hidden', timeout: 10000 });
    await page.waitForTimeout(300);

    const updated = await prisma.notePage.findUnique({
      where: { id: note.id },
      include: { recallAttempts: true },
    });
    if (!updated || updated.masteryLevel !== 'RED_HARD' || updated.recallAttempts.length !== 1) {
      throw new Error(`No se actualizó semáforo a RED_HARD o no se guardó el intento: ${updated?.masteryLevel}`);
    }

    const finalText = await page.locator('main').innerText();
    if (!finalText.includes('Último intento:') || !finalText.includes('Mal')) {
      throw new Error('No se mostró la fecha y resultado del último intento en el apunte.');
    }
    console.log('✔ Semáforo actualizado a Rojo (RED_HARD) y fecha del último intento visible.');
  } finally {
    await browser.close();
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    await prisma.$disconnect();
  }

  console.log('\n=== ALL ACTIVE RECALL (PROBARME) CHROME CHECKS PASSED ===');
}

run().catch((err) => {
  console.error('Active recall verification failed:', err);
  process.exit(1);
});
