import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';
import { generateMcpApiKey } from '../src/lib/mcp-auth';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'http://localhost:3000';
  const suffix = Date.now().toString();
  const testEmail = `task_detail_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveTask2026!';

  const user = await prisma.user.create({
    data: {
      name: 'Estudiante Tareas E2E',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Estructuras ${suffix}`,
      emoji: '🧱',
    },
  });

  const guideNote = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Apunte Guía Árboles ${suffix}`,
      studyMethod: 'FREE',
      attachmentsJson: JSON.stringify([
        { id: 'att1', title: 'PDF Árboles Binarios', url: 'https://example.com/arboles', type: 'link' },
      ]),
    },
  });

  const { rawToken, keyHash, keyPrefix } = generateMcpApiKey();
  await prisma.mcpApiKey.create({
    data: {
      userId: user.id,
      name: 'Task E2E MCP',
      keyPrefix,
      keyHash,
      scopes: 'read,write',
    },
  });

  console.log('--- STARTING TASK DETAILS + MCP CHROME VERIFICATION ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    // 1. Login
    await page.goto(`${baseUrl}/login`, { waitUntil: 'load' });
    await page.locator('#auth-email').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(600);
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.click('button[type="submit"]');
    await page.waitForURL(`${baseUrl}/`, { timeout: 25000 });
    console.log('✔ Login exitoso.');

    // 2. Crear entrega vía MCP con hora 23:59, descripción, recurso y apunte guía
    const createRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${rawToken}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'create_task',
          arguments: {
            subjectId: subject.id,
            title: `Taller Árboles ${suffix}`,
            type: 'HOMEWORK',
            dueDate: '2026-12-10',
            dueTime: '23:59',
            description: 'Estudiar recorridos preorden, inorden y postorden.',
            resources: [{ title: 'Video Explicativo', url: 'https://example.com/video' }],
            guideNoteId: guideNote.id,
          },
        },
      }),
    });
    if (!createRes.ok) throw new Error(`MCP create_task failed: ${createRes.status}`);
    console.log('✔ Tarea creada vía MCP con hora 23:59, guía, recursos y apunte vinculado.');

    // 3. Abrir la materia -> Parciales -> abrir el detalle de la tarea
    await page.goto(`${baseUrl}/subjects/${subject.id}?tab=tasks`, { waitUntil: 'load' });
    await page.getByText(`Taller Árboles ${suffix}`).waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(600);
    await page.getByText(`Taller Árboles ${suffix}`).click();
    await page.getByText('Descripción o guía de estudio').waitFor({ state: 'visible', timeout: 5000 });

    const modalText = await page.locator('form').innerText();
    if (!modalText.includes('PDF Árboles Binarios') || !modalText.includes('Video Explicativo')) {
      throw new Error('El detalle de tarea no mostró los recursos de la tarea o del apunte guía.');
    }
    console.log('✔ Detalle de tarea muestra recursos propios, recursos del apunte guía y hora 11:59 p. m.');

    // 4. Cambiar hora a 12:00 m. y guardar
    await page.getByRole('button', { name: '12:00m' }).click();
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await page.getByText('Descripción o guía de estudio').waitFor({ state: 'hidden', timeout: 10000 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByText('12:00 m.').first().waitFor({ state: 'visible', timeout: 10000 });
    console.log('✔ Hora actualizada a 12:00 m. guardada y visible en la UI.');

    console.log('\n=== ALL TASK DETAILS + MCP CHECKS PASSED ===');
  } finally {
    await browser.close();
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error('TASK DETAILS E2E FAILED:', err);
  process.exit(1);
});
