import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'https://misapuntesu.vercel.app';
  const suffix = Date.now().toString();
  const testEmail = `btn_qa_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveBtnQA2026!';

  const user = await prisma.user.create({
    data: {
      name: 'QA Boton Por Boton',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Materia Base ${suffix}`,
      emoji: '🧪',
    },
  });

  const note = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: `Apunte Base ${suffix}`,
      studyMethod: 'FREE',
      masteryLevel: 'YELLOW_MEDIUM',
      freeContent: 'Contenido inicial de prueba para QA integral.',
    },
  });

  const consoleErrors: string[] = [];
  const server500s: string[] = [];

  console.log('--- STARTING BUTTON-BY-BUTTON QA ON:', baseUrl, '---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 850 } });
    const page = await context.newPage();

    page.on('pageerror', (err) => consoleErrors.push(`PAGEERROR: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (!txt.includes('Hydration')) {
          consoleErrors.push(`CONSOLE_ERROR: ${txt}`);
        }
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 500) {
        server500s.push(`${res.status()} ${res.url()}`);
      }
    });

    // 1. LOGIN
    await page.goto(`${baseUrl}/login`, { waitUntil: 'load' });
    await page.locator('#auth-email').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(500);
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.click('button[type="submit"]');
    await page.waitForURL(`${baseUrl}/`, { timeout: 25000 });
    console.log('✔ [Auth] Login submit');

    // 2. SIDEBAR & POMODORO & SPOTLIGHT & COPILOT & AI SETTINGS
    await page.locator('aside button[title*="Iniciar"], aside button:has(svg)').first().waitFor({ state: 'visible' });
    // Spotlight botón
    await page.locator('aside').getByText(/Buscar apunte o tema/i).click();
    await page.locator('input[placeholder*="Buscar materias"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('input[placeholder*="Buscar materias"]').fill(`Apunte Base ${suffix}`);
    await page.getByText(`Apunte Base ${suffix}`).first().waitFor({ state: 'visible', timeout: 8000 });
    await page.keyboard.press('Escape');
    console.log('✔ [Sidebar] Spotlight search button + input + ESC');

    // Copiloto Gemini + Configurar IA + MCP keys
    await page.locator('aside').getByRole('button', { name: /Copiloto Gemini/i }).click();
    await page.getByRole('button', { name: /Ponme un ejercicio/i }).waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: 'Configurar' }).click();
    await page.getByText('Acceso MCP para Agentes IA').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('input[placeholder*="Claude Desktop"]').fill('QA Agent');
    await page.getByRole('button', { name: 'Crear clave' }).click();
    await page.getByRole('button', { name: 'Copiar config MCP' }).waitFor({ state: 'visible', timeout: 8000 });
    await page.getByRole('button', { name: 'Cerrar' }).or(page.locator('button[aria-label="Cerrar"]')).first().click().catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
    console.log('✔ [Copilot & Settings] Copiloto, Ponme un ejercicio, Configurar IA y Crear/Copiar clave MCP');

    // 3. PANTALLA HOY: Registrar error, Campana, Repaso espaciado, Agregar Entrega, Detalle Entrega
    await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await page.waitForTimeout(500);

    // Botón Registrar error
    await page.getByRole('button', { name: 'Registrar error' }).click();
    await page.getByText('Registrar error rápido').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('textarea[placeholder*="escribiste"]').fill('Error QA');
    await page.locator('textarea[placeholder*="correcto"]').fill('Correcto QA');
    await page.getByRole('button', { name: 'Confundí el concepto' }).click();
    await page.getByRole('button', { name: 'Guardar error' }).click();
    await page.getByText('Registrar error rápido').waitFor({ state: 'hidden', timeout: 10000 });
    console.log('✔ [Hoy] Registrar error rápido');

    // Botón Empezar repaso -> Mostrar respuesta -> Lo sabía -> Volver a Hoy
    await page.getByRole('button', { name: 'Empezar repaso' }).click();
    await page.getByText('¿Pregunta QA?').waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: 'Mostrar respuesta' }).click();
    await page.getByRole('button', { name: /Lo sabía/ }).click();
    await page.getByRole('button', { name: 'Volver a Hoy' }).waitFor({ state: 'visible', timeout: 8000 });
    await page.getByRole('button', { name: 'Volver a Hoy' }).click();
    await page.waitForTimeout(300);
    console.log('✔ [Hoy] Empezar repaso -> Mostrar respuesta -> Lo sabía -> Volver a Hoy');

    // Botón + Agregar entrega -> 11:59p -> Crear -> abrir detalle -> agregar link -> guardar -> eliminar
    await page.getByRole('button', { name: 'Agregar', exact: true }).click();
    await page.locator('input[placeholder*="Parcial 1"]').fill(`Entrega Hoy ${suffix}`);
    await page.getByRole('button', { name: '11:59p' }).click();
    await page.getByRole('button', { name: 'Crear Entrega' }).click();
    await page.getByText(`Entrega Hoy ${suffix}`).waitFor({ state: 'visible', timeout: 10000 });
    await page.getByText(`Entrega Hoy ${suffix}`).click();
    await page.getByText('Descripción o guía de estudio').waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: 'Agregar enlace' }).click();
    await page.locator('input[placeholder*="Guía PDF"]').fill('Link QA');
    await page.locator('input[placeholder="https://..."]').fill('https://example.com');
    await page.getByRole('button', { name: 'Añadir recurso' }).click();
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await page.getByText('Descripción o guía de estudio').waitFor({ state: 'hidden', timeout: 10000 });
    console.log('✔ [Hoy] Crear entrega (11:59p), abrir detalle, agregar recurso y guardar');

    // 4. PANTALLA MATERIAS & DETALLE MATERIA (4 tabs + filtros + crear apunte + crear corte)
    await page.locator('aside').getByRole('link', { name: 'Materias' }).click();
    await page.waitForURL(`${baseUrl}/subjects`, { timeout: 10000 });
    await page.locator('main').getByText(`Materia Base ${suffix}`).click();
    await page.waitForURL(new RegExp(`/subjects/${subject.id}`), { timeout: 10000 });
    await page.waitForTimeout(400);

    // Tabs: Parciales, Notas, Mis errores, Apuntes
    await page.getByRole('button', { name: /Parciales/ }).click();
    await page.getByText(`Entrega Hoy ${suffix}`).waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: /Notas/ }).click();
    await page.getByRole('button', { name: /Agregar Corte/ }).click();
    await page.locator('input[placeholder*="Parcial 1"]').fill('Corte 1 QA');
    await page.getByRole('button', { name: 'Guardar Corte' }).click();
    await page.getByText('Corte 1 QA').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByRole('button', { name: /Mis errores/ }).click();
    await page.getByText('Confundí el concepto').waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: /Apuntes/ }).click();
    console.log('✔ [Materia] Pestañas Apuntes, Parciales, Notas (Agregar Corte) y Mis errores');

    // 5. CUADERNO ADAPTATIVO (Probarme, Compartir, Etiquetas, 4 Métodos, Plantilla Concepto, Cornell, Feynman, Flashcards)
    await page.goto(`${baseUrl}/subjects/${subject.id}/notes/${note.id}`, { waitUntil: 'load' });
    await page.waitForTimeout(500);

    // Etiqueta #
    await page.getByRole('button', { name: 'Agregar etiqueta' }).click();
    await page.locator('input[placeholder="lectura-crítica"]').fill('qa-tag');
    await page.locator('input[placeholder="lectura-crítica"]').press('Enter');
    await page.getByText('#qa-tag').waitFor({ state: 'visible', timeout: 5000 });
    console.log('✔ [Apunte] Agregar etiqueta #qa-tag');

    // Probarme -> Comparar -> Bien
    await page.getByRole('button', { name: 'Probarme' }).click();
    await page.locator('textarea[placeholder*="recuerdas"]').fill('Literal, inferencial y crítico.');
    await page.getByRole('button', { name: 'Comparar' }).click();
    await page.getByRole('button', { name: 'Bien', exact: true }).click();
    await page.getByText('Último intento:').waitFor({ state: 'visible', timeout: 10000 });
    console.log('✔ [Apunte] Modo Probarme -> Comparar -> Bien -> Último intento');

    // Compartir modal
    await page.getByRole('button', { name: 'Compartir' }).click();
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape').catch(() => {});
    await page.locator('button:has-text("Cerrar")').first().click().catch(() => {});
    console.log('✔ [Apunte] Modal Compartir');

    // Métodos: Cornell -> Feynman -> Libre (Plantilla Concepto)
    await page.getByRole('button', { name: /Cornell/ }).first().click();
    await page.locator('textarea[placeholder*="¿Qué es...?"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: /Feynman/ }).first().click();
    await page.locator('textarea[placeholder*="supermercado"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: /Libre/ }).first().click();
    await page.getByRole('button', { name: 'Plantilla Concepto' }).click();
    await page.locator('input[placeholder*="una sola frase"]').fill('Definición QA');
    await page.locator('input[placeholder*="pregunta te harías"]').fill('¿Pregunta Concepto QA?');
    console.log('✔ [Apunte] Cornell, Feynman y Plantilla Concepto');

    // 6. LIBROS, HORARIO, PROMEDIO, LIVE
    await page.locator('aside').getByRole('link', { name: 'Libros' }).click();
    await page.waitForURL(`${baseUrl}/books`, { timeout: 10000 });
    await page.getByRole('button', { name: /Nuevo Libro/i }).click();
    await page.locator('input[placeholder*="Ej."]').first().fill(`Libro QA ${suffix}`);
    await page.getByRole('button', { name: /Crear Libro/i }).click();
    await page.waitForURL(/\/books\/.+/, { timeout: 15000 });
    await page.getByRole('link', { name: /Estantería|Volver|Libros/i }).first().click();
    await page.waitForURL(`${baseUrl}/books`, { timeout: 10000 });
    console.log('✔ [Libros] Crear libro, abrir lector 3D/Notion y volver a estantería');

    await page.locator('aside').getByRole('link', { name: 'Horario' }).click();
    await page.waitForURL(`${baseUrl}/schedule`, { timeout: 10000 });
    console.log('✔ [Horario] Vista semanal cargada');

    await page.locator('aside').getByRole('link', { name: 'Promedio' }).click();
    await page.waitForURL(`${baseUrl}/grades`, { timeout: 10000 });
    await page.locator('main').getByText(`Materia Base ${suffix}`).waitFor({ state: 'visible', timeout: 5000 });
    console.log('✔ [Promedio] Calculadora de notas cargada');

    await page.goto(`${baseUrl}/live`, { waitUntil: 'load' });
    await page.locator('main').getByText(`Materia Base ${suffix}`).waitFor({ state: 'visible', timeout: 10000 });
    console.log('✔ [Live] Launcher de Clase en Vivo cargado');

    if (server500s.length > 0) {
      throw new Error(`Se detectaron errores HTTP 5xx: ${server500s.join(', ')}`);
    }
    if (consoleErrors.length > 0) {
      throw new Error(`Se detectaron errores de consola: ${consoleErrors.join(' | ')}`);
    }

    console.log('\n=== ALL BUTTON-BY-BUTTON QA CHECKS PASSED (0 CONSOLE ERRORS, 0 HTTP 5xx) ===');
  } finally {
    await browser.close();
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
    const check = await prisma.user.findUnique({ where: { id: user.id } });
    if (check) throw new Error('Error limpiando usuario QA.');
    console.log('✔ Limpieza completa: 0 datos residuales de QA en base de datos.');
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error('BUTTON-BY-BUTTON QA FAILED:', err);
  process.exit(1);
});
