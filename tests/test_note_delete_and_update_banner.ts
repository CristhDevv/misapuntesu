import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'https://misapuntesu.vercel.app';
  const suffix = Date.now().toString();
  const testEmail = `del_upd_qa_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveQA2026!';

  const user = await prisma.user.create({
    data: {
      name: 'QA Borrado y Actualización',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const subject = await prisma.subject.create({
    data: {
      userId: user.id,
      name: `Materia QA ${suffix}`,
      emoji: '📘',
    },
  });

  const noteListTitle = `Apunte Lista QA ${suffix}`;
  const noteEditorTitle = `Apunte Editor QA ${suffix}`;

  await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: noteListTitle,
      studyMethod: 'FREE',
      freeContent: 'Contenido de prueba para eliminar desde la lista.',
    },
  });

  const noteForEditor = await prisma.notePage.create({
    data: {
      subjectId: subject.id,
      title: noteEditorTitle,
      studyMethod: 'FREE',
      freeContent: 'Contenido de prueba para eliminar desde el editor.',
    },
  });

  console.log('--- STARTING NOTE DELETION + UPDATE BANNER PRODUCTION QA ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 850 } });
    const page = await context.newPage();

    // 1. Verificar endpoint /api/version en producción
    const versionRes = await page.request.get(`${baseUrl}/api/version`);
    if (versionRes.status() !== 200) {
      throw new Error(`/api/version devolvió status ${versionRes.status()}`);
    }
    const cacheControl = versionRes.headers()['cache-control'] || '';
    if (!cacheControl.includes('no-store')) {
      throw new Error(`/api/version no tiene Cache-Control: no-store (${cacheControl})`);
    }
    const versionJson = await versionRes.json();
    if (!versionJson.version) {
      throw new Error('/api/version no devolvió campo version');
    }
    console.log(`✔ /api/version OK: ${versionJson.version} (Cache-Control: ${cacheControl})`);

    // 2. Login
    await page.goto(`${baseUrl}/login`, { waitUntil: 'load' });
    await page.locator('#auth-email').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(500);
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.click('button[type="submit"]');
    await page.waitForURL(`${baseUrl}/`, { timeout: 25000 });
    await page.waitForTimeout(1000);
    console.log('✔ Login exitoso.');

    // 3. Verificar que el banner de actualización NO aparece en carga normal cuando la versión coincide
    const bannerOnNormalLoad = await page.locator('text=Nueva actualización disponible').count();
    if (bannerOnNormalLoad > 0) {
      throw new Error('El banner de actualización apareció sin existir una versión nueva.');
    }
    console.log('✔ Banner de actualización oculto en carga normal.');

    // 4. Simular nueva versión en /api/version al volver a enfocar la pestaña (visibilitychange)
    let versionCallCount = 0;
    await page.route('**/api/version', async (route) => {
      versionCallCount += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Cache-Control': 'no-store' },
        body: JSON.stringify({ version: `simulated-new-release-${suffix}` }),
      });
    });

    await page.evaluate(`(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    })()`);

    await page.locator('text=Nueva actualización disponible').waitFor({ state: 'visible', timeout: 10000 });
    const updateBtn = page.locator('button:has-text("Actualizar ahora")');
    await updateBtn.waitFor({ state: 'visible', timeout: 5000 });
    console.log(`✔ Banner de actualización apareció al detectar nueva versión (calls=${versionCallCount}).`);

    // Clic en "Actualizar ahora" y verificar que recarga la página
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'load', timeout: 20000 }),
      updateBtn.click(),
    ]);
    await page.unroute('**/api/version');
    await page.waitForTimeout(800);

    const bannerAfterReload = await page.locator('text=Nueva actualización disponible').count();
    if (bannerAfterReload > 0) {
      throw new Error('El banner de actualización siguió visible después de recargar.');
    }
    console.log('✔ Botón "Actualizar ahora" recargó la app y ocultó el banner.');

    // 5. Ir a la materia y probar eliminación de apunte desde la lista
    await page.goto(`${baseUrl}/subjects/${subject.id}`, { waitUntil: 'load' });
    await page.waitForTimeout(800);
    await page.locator(`text=${noteListTitle}`).waitFor({ state: 'visible', timeout: 10000 });

    const deleteFromListBtn = page.locator(`button[aria-label="Eliminar ${noteListTitle}"]`);
    await deleteFromListBtn.waitFor({ state: 'visible', timeout: 5000 });
    await deleteFromListBtn.click();

    await page.locator('button:has-text("Eliminar Apunte")').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('button:has-text("Eliminar Apunte")').click();

    await page.getByRole('heading', { name: noteListTitle, exact: true }).waitFor({ state: 'detached', timeout: 15000 });
    console.log('✔ Apunte eliminado correctamente desde la lista de la materia.');

    // 6. Abrir el segundo apunte y probar eliminación desde el editor AdaptiveNotebookView
    await page.goto(`${baseUrl}/subjects/${subject.id}/notes/${noteForEditor.id}`, { waitUntil: 'load' });
    await page.waitForTimeout(800);

    const deleteInEditorBtn = page.locator('button[aria-label="Eliminar apunte"]');
    await deleteInEditorBtn.waitFor({ state: 'visible', timeout: 10000 });
    await deleteInEditorBtn.click();

    await page.locator('button:has-text("Eliminar Apunte")').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('button:has-text("Eliminar Apunte")').click();

    await page.waitForURL(`${baseUrl}/subjects/${subject.id}`, { timeout: 20000 });
    await page.waitForTimeout(800);

    const remainingNotesCount = await prisma.notePage.count({ where: { subjectId: subject.id } });
    if (remainingNotesCount !== 0) {
      throw new Error(`Se esperaban 0 apuntes restantes en BD, pero hay ${remainingNotesCount}.`);
    }
    console.log('✔ Apunte eliminado correctamente desde el editor y redirigió a la materia (0 apuntes restantes en BD).');
  } finally {
    await browser.close();
    await prisma.user.delete({ where: { id: user.id } });
    const residual = await prisma.user.count({ where: { email: testEmail } });
    console.log(`✔ Limpieza de usuario QA completada (residual=${residual}).`);
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
