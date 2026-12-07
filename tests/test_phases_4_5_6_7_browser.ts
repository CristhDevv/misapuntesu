import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';
import { generateMcpApiKey } from '../src/lib/mcp-auth';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'http://localhost:3000';
  const suffix = Date.now().toString();
  const testEmail = `e2e_all_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveFull2026!';

  const user = await prisma.user.create({
    data: {
      name: 'Estudiante Full E2E',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Sistemas ${suffix}`,
      emoji: '💻',
    },
  });

  const targetNote = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Concepto Base ${suffix}`,
      studyMethod: 'FREE',
      freeContent: 'Definición base.',
    },
  });

  const sourceNote = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Apunte Principal ${suffix}`,
      studyMethod: 'FREE',
      freeContent: '',
    },
  });

  const { rawToken, keyHash, keyPrefix } = generateMcpApiKey();
  await prisma.mcpApiKey.create({
    data: {
      userId: user.id,
      name: 'E2E MCP Client',
      keyPrefix,
      keyHash,
      scopes: 'read,write',
    },
  });

  console.log('--- STARTING PHASES 4-7 PRODUCTION VERIFICATION ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    // Login
    await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.click('button[type="submit"]');
    await page.waitForURL(`${baseUrl}/`, { timeout: 15000 });

    // Fase 4: [[ autocomplete, #etiqueta, Mencionado en, Spotlight
    await page.goto(`${baseUrl}/subjects/${subject.id}/notes/${sourceNote.id}`, { waitUntil: 'networkidle' });
    const editor = page.locator('textarea').first();
    await editor.click();
    await editor.fill(`Nota con #lectura-crítica-${suffix} y [[Concepto Base`);
    await page.getByText(`[[Concepto Base ${suffix}]]`).click();

    // Esperar a que el autoguardado persista en Supabase
    for (let i = 0; i < 20; i++) {
      const check = await prisma.notePage.findUnique({
        where: { id: sourceNote.id },
        select: { freeContent: true },
      });
      if (check?.freeContent.includes(`[[Concepto Base ${suffix}]]`)) break;
      await page.waitForTimeout(400);
    }

    await page.goto(`${baseUrl}/subjects/${subject.id}/notes/${targetNote.id}`, { waitUntil: 'networkidle' });
    const targetText = await page.locator('main').innerText();
    if (!targetText.toLowerCase().includes('mencionado en (1)') || !targetText.includes(`Apunte Principal ${suffix}`)) {
      throw new Error(`No se mostró el backlink en Mencionado en. Texto: ${targetText.slice(-300)}`);
    }
    console.log('✔ Fase 4: [[ autocomplete y "Mencionado en" verificados.');

    await page.keyboard.press('Control+k');
    const spotlightInput = page.locator('input[placeholder*="Buscar materias"]');
    await spotlightInput.waitFor({ state: 'visible', timeout: 5000 });
    await spotlightInput.fill(`#lectura-crítica-${suffix}`);
    await page.getByText(`Apunte Principal ${suffix}`).first().waitFor({ state: 'visible', timeout: 10000 });
    await page.keyboard.press('Escape');
    console.log('✔ Fase 4: Búsqueda por #etiqueta en Spotlight verificada.');

    // Fase 5: Botón "Ponme un ejercicio" en Copiloto
    await page.getByRole('button', { name: /Copiloto/i }).first().click();
    await page.getByRole('button', { name: /Ponme un ejercicio/i }).waitFor({ state: 'visible', timeout: 5000 });
    await page.keyboard.press('Escape');
    console.log('✔ Fase 5: Modo "Ponme un ejercicio" visible en Copiloto Gemini.');

    // Fase 6: Plantilla Concepto en Modo Libre + Convertir en tarjeta
    await page.goto(`${baseUrl}/subjects/${subject.id}/notes/${targetNote.id}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Plantilla Concepto' }).click();
    await page.locator('input[placeholder*="una sola frase"]').fill('Es una abstracción clave');
    await page.locator('input[placeholder*="pregunta te harías"]').fill('¿Qué es la abstracción?');
    await page.getByRole('button', { name: 'Convertir en tarjeta' }).click();
    await page.getByText('Tarjeta creada').waitFor({ state: 'visible', timeout: 5000 });
    console.log('✔ Fase 6: Plantilla Concepto y conversión a tarjeta en 1 clic verificadas.');

    // Fase 7: Endpoint MCP HTTP remoto (/api/mcp)
    const mcpGetRes = await fetch(`${baseUrl}/api/mcp`);
    if (!mcpGetRes.ok) throw new Error(`MCP GET failed: ${mcpGetRes.status}`);
    const mcpPostRes = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${rawToken}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'list_subjects', arguments: {} },
      }),
    });
    if (!mcpPostRes.ok) throw new Error(`MCP POST failed: ${mcpPostRes.status}`);
    const mcpJson = (await mcpPostRes.json()) as { result?: { content?: Array<{ text: string }> } };
    const subsText = mcpJson.result?.content?.[0]?.text || '';
    if (!subsText.includes(subject.id)) {
      throw new Error('MCP list_subjects no devolvió la materia del usuario autenticado.');
    }
    console.log('✔ Fase 7: Endpoint remoto /api/mcp autenticado y operativo.');

    console.log('\n=== ALL PHASES 4-7 PRODUCTION CHECKS PASSED ===');
  } finally {
    await browser.close();
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error('E2E TEST FAILED:', err);
  process.exit(1);
});
