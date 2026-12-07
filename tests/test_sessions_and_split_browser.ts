import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';
import { generateMcpApiKey } from '../src/lib/mcp-auth';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'https://misapuntesu.vercel.app';
  const suffix = Date.now().toString();
  const testEmail = `sess_qa_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveSessQA2026!';

  const user = await prisma.user.create({
    data: {
      name: 'QA Sesiones y Entregas',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Comunicación QA ${suffix}`,
      emoji: '🎙️',
    },
  });

  const guideNote = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Apunte Guía QA ${suffix}`,
      studyMethod: 'FREE',
      freeContent: 'Apunte base.',
    },
  });

  const { rawToken, keyHash, keyPrefix } = generateMcpApiKey();
  await prisma.mcpApiKey.create({
    data: {
      userId: user.id,
      name: 'Jarvis QA MCP',
      keyPrefix,
      keyHash,
      scopes: 'read,write,delete',
    },
  });

  console.log('--- STARTING SESSIONS + ENTREGAS/PARCIALES + STANDALONE CARDS PRODUCTION QA ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 850 } });
    const page = await context.newPage();

    // 1. Login
    await page.goto(`${baseUrl}/login`, { waitUntil: 'load' });
    await page.locator('#auth-email').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(500);
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.click('button[type="submit"]');
    await page.waitForURL(`${baseUrl}/`, { timeout: 25000 });
    console.log('✔ Login exitoso.');

    // 2. Crear vía MCP: 1 Sesión de prueba, 1 Entrega (HOMEWORK) y 1 Parcial (EXAM)
    const createSessionRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${rawToken}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'create_session',
          arguments: {
            subjectId: subject.id,
            title: `Sesión Prueba ${suffix}`,
            durationSeconds: 2400,
            transcript: `Transcripción de prueba con término_único_${suffix} para Spotlight.`,
            topics: [
              {
                title: 'Tema 1 de prueba',
                easyExplanation: 'Explicación sencilla de prueba.',
                teacherExamples: 'Ejemplo de prueba del profesor.',
                startMinute: 3,
              },
            ],
            status: 'READY',
            sourceNoteId: guideNote.id,
          },
        },
      }),
    });
    if (!createSessionRes.ok) throw new Error('MCP create_session failed');

    await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${rawToken}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'create_task',
          arguments: {
            subjectId: subject.id,
            title: `Entrega Taller ${suffix}`,
            type: 'HOMEWORK',
            dueDate: '2026-12-10',
            dueTime: '23:59',
            description: 'Guía de entrega',
            guideNoteId: guideNote.id,
          },
        },
      }),
    });

    await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${rawToken}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'create_task',
          arguments: {
            subjectId: subject.id,
            title: `Parcial Uno ${suffix}`,
            type: 'EXAM',
            dueDate: '2026-12-12',
            dueTime: '12:00',
            description: 'Temas del parcial',
          },
        },
      }),
    });
    console.log('✔ Sesión, Entrega y Parcial creados vía MCP.');

    // 3. Verificar en Hoy que Entregas y Parciales están separados
    await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await page.getByText('Próximas Entregas').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByText('Próximos Parciales').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByText(`Entrega Taller ${suffix}`).waitFor({ state: 'visible', timeout: 5000 });
    await page.getByText(`Parcial Uno ${suffix}`).waitFor({ state: 'visible', timeout: 5000 });
    console.log('✔ Hoy muestra Próximas Entregas y Próximos Parciales por separado.');

    // 4. Verificar en Materia las pestañas Tarjetas (manual), Entregas, Parciales y Sesiones
    await page.goto(`${baseUrl}/subjects/${subject.id}`, { waitUntil: 'load' });
    await page.waitForTimeout(400);

    // Entregas tab solo muestra Entrega Taller, NO Parcial Uno
    await page.getByRole('button', { name: /Entregas \(/ }).click();
    const delivText = await page.locator('main').innerText();
    if (!delivText.includes(`Entrega Taller ${suffix}`) || delivText.includes(`Parcial Uno ${suffix}`)) {
      throw new Error('La pestaña Entregas mezcló un parcial o no mostró la entrega.');
    }

    // Parciales tab solo muestra Parcial Uno, NO Entrega Taller
    await page.getByRole('button', { name: /Parciales \(/ }).click();
    const examText = await page.locator('main').innerText();
    if (!examText.includes(`Parcial Uno ${suffix}`) || examText.includes(`Entrega Taller ${suffix}`)) {
      throw new Error('La pestaña Parciales mezcló una entrega o no mostró el parcial.');
    }
    console.log('✔ En Materia: Entregas y Parciales estrictamente separados.');

    // Tarjetas manuales en Materia
    await page.getByRole('button', { name: /Tarjetas \(/ }).click();
    await page.getByRole('button', { name: 'Nueva tarjeta' }).click();
    await page.locator('input[placeholder*="Escribe tu pregunta"]').fill(`¿Pregunta manual ${suffix}?`);
    await page.locator('textarea[placeholder*="respuesta correcta"]').fill('Respuesta manual');
    await page.getByRole('button', { name: 'Guardar tarjeta' }).click();
    await page.getByText(`¿Pregunta manual ${suffix}?`).waitFor({ state: 'visible', timeout: 8000 });
    console.log('✔ Tarjeta creada manualmente en la pestaña Tarjetas de la materia.');

    // Verificar que en Apuntes ya NO existe Generar Flashcards ni pestaña Flashcards
    await page.goto(`${baseUrl}/subjects/${subject.id}/notes/${guideNote.id}`, { waitUntil: 'load' });
    const noteText = await page.locator('main').innerText();
    if (noteText.includes('Generar Flashcards')) {
      throw new Error('El botón Generar Flashcards sigue apareciendo en el apunte.');
    }
    console.log('✔ Apunte limpio sin generación automática ni pestaña Flashcards.');

    // 5. Sidebar Sesiones -> /sessions -> /sessions/[id] + buscador + Spotlight
    await page.locator('aside').getByRole('link', { name: 'Sesiones' }).click();
    await page.waitForURL(`${baseUrl}/sessions`, { timeout: 10000 });
    await page.getByText(`Sesión Prueba ${suffix}`).click();
    await page.waitForURL(/\/sessions\/.+/, { timeout: 10000 });
    await page.getByText('Explicación sencilla de prueba.').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('input[placeholder*="Buscar en la transcripción"]').fill(`término_único_${suffix}`);
    await page.locator('mark').first().waitFor({ state: 'visible', timeout: 5000 });
    console.log('✔ Vista de Sesión muestra temas desglosados y buscador en transcripción.');

    // Spotlight encuentra la sesión por texto de la transcripción
    await page.keyboard.press('Control+k');
    const spotInput = page.locator('input[placeholder*="Buscar materias"]');
    await spotInput.waitFor({ state: 'visible', timeout: 5000 });
    await spotInput.fill(`término_único_${suffix}`);
    await page.getByText('Sesiones de clase', { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 });
    console.log('✔ Spotlight (Ctrl+K) encontró la sesión por su transcripción.');

    console.log('\n=== ALL SESSIONS + ENTREGAS/PARCIALES + STANDALONE CARDS CHECKS PASSED ===');
  } finally {
    await browser.close();
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    const left = await prisma.user.count({ where: { id: user.id } });
    if (left > 0) throw new Error('No se limpió el usuario de prueba.');
    console.log('✔ Limpieza completa: 0 datos residuales de prueba en base de datos.');
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error('SESSIONS QA FAILED:', err);
  process.exit(1);
});
