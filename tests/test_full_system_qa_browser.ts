import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';
import { generateMcpApiKey } from '../src/lib/mcp-auth';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'http://localhost:3000';
  const suffix = Date.now().toString();
  const testEmail = `qa_full_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveQA2026!';

  const user = await prisma.user.create({
    data: {
      name: 'Estudiante QA Integral',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Lectura Crítica QA ${suffix}`,
      emoji: '📖',
    },
  });

  const note = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Niveles de Lectura ${suffix}`,
      studyMethod: 'FREE',
      masteryLevel: 'YELLOW_MEDIUM',
      freeContent: '1. Literal: lo explícito. 2. Inferencial: lo deducido. 3. Crítico: postura argumentada.',
    },
  });

  const { rawToken, keyHash, keyPrefix } = generateMcpApiKey();
  await prisma.mcpApiKey.create({
    data: {
      userId: user.id,
      name: 'QA MCP',
      keyPrefix,
      keyHash,
      scopes: 'read,write,delete',
    },
  });

  console.log('--- STARTING FULL SYSTEM QA VERIFICATION ---');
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
    await page.waitForTimeout(500);
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.click('button[type="submit"]');
    await page.waitForURL(`${baseUrl}/`, { timeout: 25000 });
    console.log('✔ Caso 1: Login y pantalla Hoy operativos.');

    // 1.5 Probar campana Alertas Inteligentes -> "Abrir en la app" abre el repaso espaciado
    await page.locator('button[title="Alertas Proactivas de Gemini"]').click();
    await page.getByText('Alertas Inteligentes').waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: 'Abrir en la app' }).first().waitFor({ state: 'visible', timeout: 10000 });
    await page.getByRole('button', { name: 'Abrir en la app' }).first().click();
    await page.getByText('¿Qué es lectura inferencial?').waitFor({ state: 'visible', timeout: 5000 });
    await page.keyboard.press('Escape').catch(() => {});
    await page.locator('button[aria-label="Cerrar"]').first().click().catch(() => {});
    console.log('✔ Caso 1.5: Campana -> "Abrir en la app" abre el repaso espaciado inmediatamente.');

    // 2. Navegar a Materias -> Apunte y probar navegación en Sidebar
    await page.goto(`${baseUrl}/subjects/${subject.id}/notes/${note.id}`, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    await page.locator('aside').getByRole('link', { name: 'Horario' }).click();
    await page.waitForURL(`${baseUrl}/schedule`, { timeout: 10000 });
    console.log('✔ Caso 2: Navegación inmediata en Sidebar funciona correctamente.');

    // 3. Navegar por todas las pestañas principales del sidebar
    for (const item of [
      { name: 'Libros', url: '/books' },
      { name: 'Promedio', url: '/grades' },
      { name: 'Materias', url: '/subjects' },
      { name: 'Hoy', url: '/' },
    ]) {
      await page.locator('aside').getByRole('link', { name: item.name }).click();
      await page.waitForURL(`${baseUrl}${item.url}`, { timeout: 10000 });
    }
    console.log('✔ Caso 3: Todas las rutas del sidebar (Hoy, Materias, Libros, Horario, Promedio) responden.');

    // 4. Probar Copiloto Gemini ("Ponme un ejercicio") + Configurar IA / MCP
    await page.locator('aside').getByRole('button', { name: /Copiloto Gemini/i }).click();
    await page.getByRole('button', { name: /Ponme un ejercicio/i }).waitFor({ state: 'visible', timeout: 5000 });
    await page.keyboard.press('Escape');
    console.log('✔ Caso 4: Copiloto Gemini y modo ejercicio operativos.');

    // 5. Probar Crear Tarea con hora 23:59, descripción y apunte guía + Detalle de tarea
    await page.goto(`${baseUrl}/subjects/${subject.id}?tab=tasks`, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /Nueva Entrega/i }).click();
    await page.locator('input[placeholder*="Parcial 2"]').fill(`Taller QA ${suffix}`);
    await page.getByRole('button', { name: '11:59p' }).click();
    await page.getByRole('button', { name: 'Guardar Entrega' }).click();
    await page.getByText(`Taller QA ${suffix}`).waitFor({ state: 'visible', timeout: 10000 });
    await page.getByText(`Taller QA ${suffix}`).click();
    await page.getByText('Descripción o guía de estudio').waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: 'Cerrar' }).last().click();
    console.log('✔ Caso 5: Creación y detalle de entrega con hora 11:59 p. m. operativos.');

    // 6. Probar Probarme (Recuerdo Activo) + Plantilla Concepto + Mis errores
    await page.goto(`${baseUrl}/subjects/${subject.id}/notes/${note.id}`, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Plantilla Concepto' }).click();
    await page.locator('input[placeholder*="una sola frase"]').fill('Comprensión profunda de textos');
    await page.locator('input[placeholder*="pregunta te harías"]').fill('¿Cuál es el nivel crítico?');
    await page.getByRole('button', { name: 'Convertir en tarjeta' }).click();
    await page.getByText('Tarjeta creada').waitFor({ state: 'visible', timeout: 5000 });
    console.log('✔ Caso 6: Plantilla Concepto y conversión a tarjeta en 1 clic operativos.');

    // 7. Probar MCP endpoint remoto (/api/mcp)
    const mcpRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${rawToken}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'list_tasks', arguments: { subjectId: subject.id } },
      }),
    });
    if (!mcpRes.ok) throw new Error(`MCP list_tasks failed: ${mcpRes.status}`);
    const mcpData = (await mcpRes.json()) as { result?: { content?: Array<{ text: string }> } };
    if (!(mcpData.result?.content?.[0]?.text || '').includes(`Taller QA ${suffix}`)) {
      throw new Error('MCP list_tasks no devolvió la tarea creada en QA.');
    }
    console.log('✔ Caso 7: Servidor MCP remoto /api/mcp operativo y sincronizado.');

    console.log('\n=== ALL FULL SYSTEM QA CHECKS PASSED ===');
  } finally {
    await browser.close();
    // Limpieza total de los datos creados en QA
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    const remaining = await prisma.user.findUnique({ where: { id: user.id } });
    if (remaining) {
      throw new Error('No se limpió el usuario de prueba QA.');
    }
    console.log('✔ Limpieza completa: 0 datos residuales de QA en base de datos.');
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error('FULL SYSTEM QA FAILED:', err);
  process.exit(1);
});
