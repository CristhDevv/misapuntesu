import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'https://misapuntesu.vercel.app';
  const suffix = Date.now().toString();
  const testEmail = `sessions_qa_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveSessionsQA2026!';

  const user = await prisma.user.create({
    data: {
      name: 'QA Sesiones Studio',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Cálculo QA ${suffix}`,
      emoji: '📐',
      color: '#007AFF',
    },
  });

  const session = await prisma.classSession.create({
    data: {
      userId: user.id,
      subjectId: subject.id,
      title: `Clase Derivadas QA ${suffix}`,
      durationSeconds: 2700,
      transcript: `[02:00] Profesor: Hoy revisamos la derivada como tasa de cambio instantánea.\n[14:00] Profesor: Atención, la regla de la cadena entra fijo en el parcial y el taller_${suffix} se entrega el próximo martes.`,
      segmentsJson: JSON.stringify([
        { startMinute: 2, speaker: 'Profesor', text: 'Hoy revisamos la derivada como tasa de cambio instantánea.' },
        { startMinute: 14, speaker: 'Profesor', text: `Atención, la regla de la cadena entra fijo en el parcial y el taller_${suffix} se entrega el próximo martes.` },
      ]),
      topicsJson: JSON.stringify([
        { title: 'Definición de derivada', easyExplanation: 'Mide qué tan rápido cambia una función.', teacherExamples: 'Velocidad instantánea', startMinute: 2 },
      ]),
      summaryBulletsJson: JSON.stringify([
        'La derivada representa la pendiente instantánea.',
        'La regla de la cadena entra fija en el próximo parcial.',
      ]),
      examSignalsJson: JSON.stringify([
        { signal: 'Regla de la cadena fija en el parcial', quote: 'entra fijo en el parcial', startMinute: 14, importance: 'high' },
      ]),
      detectedTasksJson: JSON.stringify([
        { id: 'det_qa_1', title: `Taller Cadena ${suffix}`, type: 'HOMEWORK', dueHint: 'próximo martes', details: 'Ejercicios 1 al 10' },
      ]),
      glossaryJson: JSON.stringify([
        { term: 'Derivada', definition: 'Límite del cociente incremental cuando Δx tiende a 0.', teacherExample: 'Velocímetro' },
      ]),
      status: 'READY',
    },
  });

  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  const pageErrors: string[] = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 850 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL(`${baseUrl}/`, { timeout: 35000 });

    // 1. /sessions búsqueda global y panel Preguntar a mis clases
    await page.goto(`${baseUrl}/sessions`, { waitUntil: 'load' });
    await page.locator(`text=${session.title}`).first().waitFor({ state: 'visible', timeout: 15000 });
    await page.locator('[data-testid="sessions-global-search"]').fill(`taller_${suffix}`);
    await page.locator(`text=${session.title}`).first().waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[data-testid="toggle-sessions-copilot"]').click();
    await page.locator('[data-testid="sessions-copilot-panel"]').waitFor({ state: 'visible', timeout: 5000 });
    console.log('✔ /sessions cargó con buscador global en transcripciones y panel Preguntar.');

    // 2. Ir a /sessions/[id] y verificar las 4 pestañas + agendar tarea detectada + marcar momento
    await page.goto(`${baseUrl}/sessions/${session.id}`, { waitUntil: 'load' });
    await page.locator('[data-testid="approve-detected-task"]').click();
    await page.locator('text=Agendado').first().waitFor({ state: 'visible', timeout: 10000 });
    const createdTask = await prisma.taskAssignment.findFirst({ where: { subjectId: subject.id } });
    if (!createdTask) throw new Error('La entrega detectada no se creó en TaskAssignment.');
    console.log('✔ Entrega detectada agendada en 1 clic y verificada en BD.');

    await page.locator('[data-testid="session-tab-topics"]').click();
    await page.locator('text=Definición de derivada').first().waitFor({ state: 'visible', timeout: 5000 });

    await page.locator('[data-testid="session-tab-transcript"]').click();
    await page.locator('[data-testid="add-moment-toggle"]').click();
    await page.locator('[data-testid="moment-label-input"]').fill('Momento clave QA');
    await page.locator('[data-testid="save-moment-btn"]').click();
    await page.locator('text=Momento clave QA').first().waitFor({ state: 'visible', timeout: 10000 });
    console.log('✔ Transcripción interactiva y marcado de momento clave funcionaron.');

    await page.locator('[data-testid="session-tab-ask"]').click();
    await page.locator('text=Toda la materia').first().waitFor({ state: 'visible', timeout: 5000 });
    console.log('✔ Pestaña Preguntar a la clase verificada.');

    if (pageErrors.length > 0) {
      throw new Error(`Errores JS detectados: ${pageErrors.join(' | ')}`);
    }
    console.log('✔ 0 errores JS durante todo el flujo de Sesiones.');
  } finally {
    if (pageErrors.length > 0) {
      console.error('PAGE ERRORS RECORDED:', pageErrors.join(' || '));
    }
    await browser.close();
    await prisma.user.delete({ where: { id: user.id } });
    const residual = await prisma.user.count({ where: { email: testEmail } });
    console.log(`✔ Limpieza QA Sesiones completada (residual=${residual}).`);
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
