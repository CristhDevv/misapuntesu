import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';
import { generateMcpApiKey } from '../src/lib/mcp-auth';

const prisma = new PrismaClient();

const CAMILO_USER_ID = 'cmwuzvcs70000dne4gt50mtk4';
const LECTURA_ID = 'cmwvbixwv0001jr08h3qnbzqp';
const TECNICAS_ID = 'cmx4xum9m0007jv07fi1d2v80';

async function callMcp(baseUrl: string, token: string, id: number, name: string, args: Record<string, unknown>) {
  const res = await fetch(`${baseUrl}/api/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  const json = await res.json();
  if (json.error) {
    throw new Error(`MCP ${name} error: ${json.error.message}`);
  }
  return JSON.parse(json.result.content[0].text);
}

async function run() {
  const baseUrl = process.argv[2] || 'https://misapuntesu.vercel.app';
  const suffix = Date.now().toString();

  // 1. Cargar el horario real de Camilo vía MCP en producción (solo si está vacío)
  const existingCamiloCount = await prisma.scheduleBlock.count({
    where: { userId: CAMILO_USER_ID },
  });

  const camiloKey = generateMcpApiKey();
  const createdKey = await prisma.mcpApiKey.create({
    data: {
      userId: CAMILO_USER_ID,
      name: `Temp Schedule Loader ${suffix}`,
      keyPrefix: camiloKey.keyPrefix,
      keyHash: camiloKey.keyHash,
      scopes: 'read,write,delete',
    },
  });

  try {
    // Verificar que tools/list expone create_schedule_block, update_schedule_block, delete_schedule_block
    const listToolsRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${camiloKey.rawToken}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'tools/list' }),
    });
    const toolsJson = await listToolsRes.json();
    const toolNames = (toolsJson.result?.tools || []).map((t: { name: string }) => t.name);
    for (const reqTool of ['create_schedule_block', 'update_schedule_block', 'delete_schedule_block', 'list_schedule']) {
      if (!toolNames.includes(reqTool)) {
        throw new Error(`Falta herramienta MCP en producción: ${reqTool}`);
      }
    }
    console.log('✔ MCP tools/list expone create_schedule_block, update_schedule_block y delete_schedule_block.');

    if (existingCamiloCount === 0) {
      const blocks = [
        // Lunes (1)
        {
          subjectId: LECTURA_ID,
          title: 'Lectura y Escritura',
          dayOfWeek: 1,
          startTime: '18:00',
          endTime: '20:00',
          room: 'Meet',
          externalUrl: 'https://meet.google.com/oyn-unym-nzc',
        },
        {
          subjectId: LECTURA_ID,
          title: 'Asesoría — Lectura y Escritura',
          dayOfWeek: 1,
          startTime: '20:00',
          endTime: '21:00',
          room: 'Por Classroom',
        },
        // Martes (2)
        {
          subjectId: TECNICAS_ID,
          title: 'Técnicas de Aprendizaje Autónomo',
          dayOfWeek: 2,
          startTime: '18:00',
          endTime: '20:00',
          room: 'Meet',
          externalUrl: 'https://meet.google.com/bif-gvbc-gqu',
        },
        // Miércoles (3)
        {
          subjectId: LECTURA_ID,
          title: 'Lectura y Escritura',
          dayOfWeek: 3,
          startTime: '18:00',
          endTime: '20:00',
          room: 'Meet',
          externalUrl: 'https://meet.google.com/oyn-unym-nzc',
        },
        {
          subjectId: LECTURA_ID,
          title: 'Asesoría — Lectura y Escritura',
          dayOfWeek: 3,
          startTime: '20:00',
          endTime: '21:00',
          room: 'Por Classroom',
        },
        // Jueves (4)
        {
          title: 'Coordinación del programa',
          dayOfWeek: 4,
          startTime: '08:00',
          endTime: '10:00',
          room: 'Meet',
          externalUrl: 'https://meet.google.com/hai-rhnk-aao',
          emoji: '🏛️',
          color: '#AF52DE',
        },
        {
          subjectId: TECNICAS_ID,
          title: 'Técnicas de Aprendizaje Autónomo',
          dayOfWeek: 4,
          startTime: '18:00',
          endTime: '20:00',
          room: 'Meet',
          externalUrl: 'https://meet.google.com/bif-gvbc-gqu',
        },
        // Viernes (5)
        {
          subjectId: LECTURA_ID,
          title: 'Asesoría cierre de semana — Lectura',
          dayOfWeek: 5,
          startTime: '16:19',
          endTime: '18:19',
          room: 'Por Classroom',
        },
      ];

      for (let i = 0; i < blocks.length; i++) {
        await callMcp(baseUrl, camiloKey.rawToken, i + 1, 'create_schedule_block', blocks[i]);
      }
      console.log('✔ 8 bloques semanales cargados en Camilo Velasco vía MCP en producción.');
    } else {
      console.log(`ℹ Camilo ya tenía ${existingCamiloCount} bloques en horario.`);
    }

    const camiloSchedule = await callMcp(baseUrl, camiloKey.rawToken, 99, 'list_schedule', {});
    if ((camiloSchedule.schedules || []).length < 8) {
      throw new Error(`Se esperaban al menos 8 bloques en list_schedule, hay ${(camiloSchedule.schedules || []).length}`);
    }
    console.log(`✔ list_schedule en producción devolvió ${camiloSchedule.schedules.length} bloques para Camilo.`);
  } finally {
    await prisma.mcpApiKey.delete({ where: { id: createdKey.id } });
  }

  // 2. Verificación visual en Chrome real con usuario QA aislado en /schedule
  const testEmail = `sched_qa_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveSchedQA2026!';
  const qaUser = await prisma.user.create({
    data: {
      name: 'QA Horario',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });
  const qaLectura = await prisma.subject.create({
    data: { userId: qaUser.id, name: 'Lectura y escritura', emoji: '📚', color: '#007AFF' },
  });
  const qaTecnicas = await prisma.subject.create({
    data: { userId: qaUser.id, name: 'Técnicas de Aprendizaje Autónomo', emoji: '🧠', color: '#34C759' },
  });
  const qaKey = generateMcpApiKey();
  await prisma.mcpApiKey.create({
    data: {
      userId: qaUser.id,
      name: 'QA Schedule MCP',
      keyPrefix: qaKey.keyPrefix,
      keyHash: qaKey.keyHash,
      scopes: 'read,write,delete',
    },
  });

  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    const b1 = await callMcp(baseUrl, qaKey.rawToken, 101, 'create_schedule_block', {
      subjectId: qaLectura.id,
      title: 'Lectura y Escritura',
      dayOfWeek: 1,
      startTime: '18:00',
      endTime: '20:00',
      room: 'Meet',
      externalUrl: 'https://meet.google.com/oyn-unym-nzc',
    });
    await callMcp(baseUrl, qaKey.rawToken, 102, 'create_schedule_block', {
      subjectId: qaLectura.id,
      title: 'Asesoría — Lectura y Escritura',
      dayOfWeek: 1,
      startTime: '20:00',
      endTime: '21:00',
      room: 'Por Classroom',
    });
    await callMcp(baseUrl, qaKey.rawToken, 103, 'create_schedule_block', {
      subjectId: qaTecnicas.id,
      title: 'Técnicas de Aprendizaje Autónomo',
      dayOfWeek: 2,
      startTime: '18:00',
      endTime: '20:00',
      room: 'Meet',
      externalUrl: 'https://meet.google.com/bif-gvbc-gqu',
    });
    await callMcp(baseUrl, qaKey.rawToken, 104, 'create_schedule_block', {
      title: 'Coordinación del programa',
      dayOfWeek: 4,
      startTime: '08:00',
      endTime: '10:00',
      room: 'Meet',
      externalUrl: 'https://meet.google.com/hai-rhnk-aao',
      emoji: '🏛️',
      color: '#AF52DE',
    });
    await callMcp(baseUrl, qaKey.rawToken, 105, 'create_schedule_block', {
      subjectId: qaLectura.id,
      title: 'Asesoría cierre de semana — Lectura',
      dayOfWeek: 5,
      startTime: '16:19',
      endTime: '18:19',
      room: 'Por Classroom',
    });

    // Probar update_schedule_block
    const updated = await callMcp(baseUrl, qaKey.rawToken, 106, 'update_schedule_block', {
      blockId: b1.id,
      room: 'Google Meet',
    });
    if (updated.room !== 'Google Meet') throw new Error('update_schedule_block no actualizó room');

    const context = await browser.newContext({ viewport: { width: 1366, height: 850 } });
    const page = await context.newPage();

    await page.goto(`${baseUrl}/login`, { waitUntil: 'load' });
    await page.locator('#auth-email').waitFor({ state: 'visible' });
    await page.waitForTimeout(400);
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.click('button[type="submit"]');
    await page.waitForURL(`${baseUrl}/`, { timeout: 25000 });

    await page.goto(`${baseUrl}/schedule`, { waitUntil: 'load' });
    await page.waitForTimeout(800);

    for (const expectedText of [
      'Lectura y Escritura',
      '18:00 - 20:00',
      'Asesoría — Lectura y Escritura',
      '20:00 - 21:00',
      'Por Classroom',
      'Técnicas de Aprendizaje Autónomo',
      'Coordinación del programa',
      '08:00 - 10:00',
      'Asesoría cierre de semana — Lectura',
      '16:19 - 18:19',
    ]) {
      await page.locator(`text=${expectedText}`).first().waitFor({ state: 'visible', timeout: 10000 });
    }
    console.log('✔ Chrome /schedule renderiza correctamente los bloques, horas, títulos, Classroom y Meet.');

    // Probar delete_schedule_block
    const del = await callMcp(baseUrl, qaKey.rawToken, 107, 'delete_schedule_block', { blockId: b1.id });
    if (!del.deleted) throw new Error('delete_schedule_block falló');
    console.log('✔ delete_schedule_block verificado en producción.');
  } finally {
    await browser.close();
    await prisma.user.delete({ where: { id: qaUser.id } });
    const residual = await prisma.user.count({ where: { email: testEmail } });
    console.log(`✔ Limpieza QA completada (residual=${residual}).`);
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
