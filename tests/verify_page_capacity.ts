import { chromium } from '@playwright/test';

async function run() {
  console.log('--- STARTING PAGE CAPACITY & LAYOUT VERIFICATION ---');
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 }
  });
  const page = await context.newPage();

  const url = process.argv[2] || 'http://localhost:3000/books/cmwcrrtgv0001lb08l1n3vdhy';
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  const editorBox = await page.locator('[data-notion-editor="true"]').first().boundingBox();
  const blocksBox = await page.locator('[data-notion-editor="true"] > div').last().boundingBox();
  console.log('Editor width/height:', editorBox);
  console.log('Blocks container width/height:', blocksBox);

  if (!editorBox || editorBox.width < 520) {
    throw new Error(`Expected wider editor (>= 520px on 1280px screen), got ${editorBox?.width}`);
  }

  await page.screenshot({ path: 'tests/screenshot_page_capacity.png' });
  console.log('Saved screenshot: tests/screenshot_page_capacity.png');

  await browser.close();
  console.log('✔ Page capacity layout verified successfully!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
