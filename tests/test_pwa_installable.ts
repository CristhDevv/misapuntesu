import { chromium } from '@playwright/test';

async function run() {
  const baseUrl = process.argv[2] || 'http://localhost:3000';
  console.log('--- STARTING PWA INSTALLABILITY BROWSER VERIFICATION ---');
  console.log('Target URL:', baseUrl);

  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);

    // 1. Verificar link al manifest y apple-touch-icon en el DOM
    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
    console.log('Manifest link href:', manifestHref);
    if (!manifestHref || !manifestHref.includes('manifest.webmanifest')) {
      throw new Error(`No se encontró <link rel="manifest"> válido: ${manifestHref}`);
    }

    // 2. Verificar respuesta del manifest y sus iconos
    const manifestUrl = new URL(manifestHref, baseUrl).toString();
    const manifestRes = await page.request.get(manifestUrl);
    if (manifestRes.status() !== 200) {
      throw new Error(`Manifest devolvió estado ${manifestRes.status()}`);
    }
    const manifestJson = await manifestRes.json();
    console.log('Manifest short_name/display:', manifestJson.short_name, manifestJson.display);
    if (manifestJson.display !== 'standalone' || manifestJson.start_url !== '/') {
      throw new Error('Manifest inválido para instalación standalone');
    }

    for (const icon of manifestJson.icons || []) {
      const iconRes = await page.request.get(new URL(icon.src, baseUrl).toString());
      if (iconRes.status() !== 200) {
        throw new Error(`Icono ${icon.src} devolvió estado ${iconRes.status()}`);
      }
    }
    console.log('✔ Manifest e iconos PNG verificados (200 OK).');

    // 3. Verificar registro y activación del Service Worker en Chrome
    const swInfo = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return { supported: false, active: false };
      const reg = await navigator.serviceWorker.ready;
      return {
        supported: true,
        active: Boolean(reg.active),
        scope: reg.scope,
        scriptURL: reg.active?.scriptURL || null,
      };
    });
    console.log('Service Worker en Chrome:', swInfo);
    if (!swInfo.supported || !swInfo.active) {
      throw new Error('El Service Worker no quedó activo en Chrome');
    }
    console.log('✔ Service Worker activo y listo para instalación PWA.');
  } finally {
    await browser.close();
  }

  console.log('\n=== ALL PWA INSTALLABILITY CHECKS PASSED ===');
}

run().catch((err) => {
  console.error('PWA verification failed:', err);
  process.exit(1);
});
