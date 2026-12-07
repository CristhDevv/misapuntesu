import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function run() {
  const baseUrl = process.argv[2] || 'http://localhost:3000';
  const suffix = Date.now().toString();
  const testEmail = `e2e_auth_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveSegura2026!';

  console.log('--- STARTING LANDING PAGE & AUTH REAL BROWSER VERIFICATION ---');
  console.log('Target URL:', baseUrl);

  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    // 1. Verificar Landing Page en / sin sesión
    console.log('\n[1/4] Verificando Landing Page sin sesión...');
    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    const heroTitle = await page.locator('h1').first().innerText();
    console.log('Hero H1:', heroTitle);
    if (!heroTitle.includes('Tus materias, apuntes, libros')) {
      throw new Error(`No se mostró la Landing Page en /. H1 encontrado: ${heroTitle}`);
    }
    await page.screenshot({ path: 'tests/screenshot_landing_page.png' });
    console.log('✔ Landing Page renderizada correctamente.');

    // 2. Verificar protección de ruta privada /books sin sesión
    console.log('\n[2/4] Verificando redirección de ruta protegida /books -> /login...');
    await page.goto(`${baseUrl}/books`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    if (!page.url().includes('/login')) {
      throw new Error(`Se esperaba redirección a /login, pero URL actual es: ${page.url()}`);
    }
    await page.screenshot({ path: 'tests/screenshot_login_page.png' });
    console.log('✔ Ruta protegida redirigió limpiamente a /login.');

    // 3. Crear cuenta desde /register y verificar acceso autenticado
    console.log('\n[3/4] Probando registro de estudiante en /register...');
    await page.goto(`${baseUrl}/register`, { waitUntil: 'networkidle' });
    await page.fill('#auth-name', 'Estudiante Demo');
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.fill('#auth-career', 'Ingeniería de Sistemas');
    await page.click('button[type="submit"]');

    await page.waitForURL(`${baseUrl}/`, { timeout: 15000 });
    await page.waitForTimeout(1200);

    const sidebarVisible = await page.locator('aside').isVisible();
    const sidebarText = await page.locator('aside').innerText();
    if (!sidebarVisible || !sidebarText.includes('Estudiante Demo')) {
      throw new Error('No cargó el panel autenticado con el nombre del estudiante en la barra lateral.');
    }
    console.log('✔ Registro y sesión iniciada correctamente; barra lateral muestra "Estudiante Demo".');

    // Navegar a /books autenticado
    await page.goto(`${baseUrl}/books`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    if (!page.url().includes('/books')) {
      throw new Error(`Usuario autenticado no pudo acceder a /books: ${page.url()}`);
    }
    console.log('✔ Acceso autenticado a /books verificado.');

    // 4. Probar Cerrar Sesión y retorno a Landing Page
    console.log('\n[4/4] Probando Cerrar sesión...');
    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await page.click('button[title="Cerrar sesión"]');
    await page.waitForURL((u) => u.pathname === '/login', { timeout: 10000 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);

    const heroAgain = await page.locator('h1').first().innerText();
    if (!heroAgain.includes('Tus materias, apuntes, libros')) {
      throw new Error('Tras cerrar sesión, / no volvió a mostrar la Landing Page.');
    }
    console.log('✔ Cierre de sesión y retorno a Landing Page verificados.');
  } finally {
    await browser.close();
    // Preservar cualquier dato académico existente devolviendo userId a null antes de limpiar el usuario de prueba
    const testUser = await prisma.user.findUnique({ where: { email: testEmail } });
    if (testUser) {
      await prisma.$transaction([
        prisma.subject.updateMany({ where: { userId: testUser.id }, data: { userId: null } }),
        prisma.scheduleBlock.updateMany({ where: { userId: testUser.id }, data: { userId: null } }),
        prisma.aINotification.updateMany({ where: { userId: testUser.id }, data: { userId: null } }),
        prisma.aISettings.updateMany({ where: { userId: testUser.id }, data: { userId: null } }),
      ]);
      await prisma.user.delete({ where: { id: testUser.id } });
    }
    await prisma.$disconnect();
  }

  console.log('\n=== ALL LANDING & AUTH BROWSER VERIFICATIONS PASSED ===');
}

run().catch((err) => {
  console.error('Browser verification failed:', err);
  process.exit(1);
});
