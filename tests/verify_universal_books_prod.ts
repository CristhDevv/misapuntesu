import { chromium } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';
import fs from 'fs';
import path from 'path';
import os from 'os';

const prisma = new PrismaClient();

function buildMinimalPdfBuffer(): Buffer {
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    '4 0 obj\n<< /Length 55 >>\nstream\nBT /F1 18 Tf 72 700 Td (Libro PDF de Prueba QA) Tj ET\nendstream\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

async function run() {
  const baseUrl = process.argv[2] || 'https://misapuntesu.vercel.app';
  const suffix = Date.now().toString();
  const testEmail = `books_qa_${suffix}@misapuntesu.test`;
  const testPass = 'ClaveBooksQA2026!';

  const user = await prisma.user.create({
    data: {
      name: 'QA Lector Libros',
      email: testEmail,
      passwordHash: hashPassword(testPass),
    },
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'misapuntesu-books-qa-'));
  const mdPath = path.join(tmpDir, `apunte-libro-${suffix}.md`);
  const pdfPath = path.join(tmpDir, `libro-prueba-${suffix}.pdf`);
  fs.writeFileSync(mdPath, '# Capítulo 1: Lógica\n\nEste es un texto de prueba para el lector universal de MisApuntesU.\n\n## Sección 1.1\n\nContenido adicional.');
  fs.writeFileSync(pdfPath, buildMinimalPdfBuffer());

  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true,
  });

  const pageErrors: string[] = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 850 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
    await page.locator('#auth-email').waitFor({ state: 'visible' });
    await page.fill('#auth-email', testEmail);
    await page.fill('#auth-password', testPass);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL(`${baseUrl}/`, { timeout: 35000 });

    // 1. Ir a /books y verificar estantería física completa de madera (mínimo 3 repisas visibles)
    await page.goto(`${baseUrl}/books`, { waitUntil: 'load' });
    await page.locator('h1:has-text("Biblioteca"), h1:has-text("Libros")').first().waitFor({ state: 'visible', timeout: 15000 });
    const shelfCount = await page.locator('[data-testid="shelf-plank"]').count();
    if (shelfCount < 3) {
      throw new Error(`Se esperaban al menos 3 repisas visibles en la estantería física, encontradas: ${shelfCount}`);
    }
    console.log(`✔ /books cargó la estantería física completa con ${shelfCount} repisas visibles.`);

    // 2. Importar libro MD y libro PDF usando el modal
    await page.locator('button:has-text("Importar"):visible').first().click();
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles([mdPath, pdfPath]);

    // Confirmar importación en el modal ("Importar (2)") y esperar a que cierre el modal completo
    const modalHeading = page.locator('h2:has-text("Importar libros y documentos")');
    const importConfirmBtn = page.locator('button:has-text("Importar (")').first();
    await importConfirmBtn.waitFor({ state: 'visible', timeout: 5000 });
    await importConfirmBtn.click();
    await modalHeading.waitFor({ state: 'detached', timeout: 45000 });

    // Verificar en BD que ambos libros se guardaron con sus formatos
    await page.waitForTimeout(1000);
    const dbBooks = await prisma.libraryBook.findMany({ where: { userId: user.id } });
    const mdBook = dbBooks.find((b) => b.format === 'MD');
    const pdfBook = dbBooks.find((b) => b.format === 'PDF');
    if (!mdBook || !pdfBook) {
      const bodyTxt = await page.locator('body').innerText().catch(() => '');
      throw new Error(`Faltan libros en BD (count=${dbBooks.length}, formats=${dbBooks.map((b) => b.format).join(',')})\nBody: ${bodyTxt.slice(0, 600)}`);
    }
    console.log(`✔ Libros .md (${mdBook.storageMode}, title="${mdBook.title}") y .pdf (${pdfBook.storageMode}, title="${pdfBook.title}") guardados en BD.`);

    await page.reload({ waitUntil: 'load' });
    await page.locator(`text=${mdBook.title}`).first().waitFor({ state: 'visible', timeout: 15000 });
    await page.locator(`text=${pdfBook.title}`).first().waitFor({ state: 'visible', timeout: 15000 });
    console.log('✔ Ambos libros visibles en /books tras recarga.');

    // 3. Abrir el libro Markdown en /books/[id] y probar selección + subrayado + persistencia + edición/borrado
    await page.goto(`${baseUrl}/books/${mdBook.id}`, { waitUntil: 'load' });
    const mdTarget = page.locator('text=Este es un texto de prueba para el lector universal').first();
    await mdTarget.waitFor({ state: 'visible', timeout: 15000 });
    console.log('✔ Lector de documentos (.md) renderizó el contenido correctamente.');

    const mdBox = await mdTarget.boundingBox();
    if (!mdBox) throw new Error('No se obtuvo boundingBox en .md');
    await page.mouse.move(mdBox.x + 8, mdBox.y + mdBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(mdBox.x + Math.min(mdBox.width - 8, 220), mdBox.y + mdBox.height / 2, { steps: 10 });
    await page.mouse.up();

    const actionBar = page.locator('[data-testid="selection-action-bar"]');
    await actionBar.waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('[data-testid="highlight-color-yellow"]').click();
    const mdMark = page.locator('mark[data-highlight-id]').first();
    await mdMark.waitFor({ state: 'visible', timeout: 8000 });
    console.log('✔ Selección y subrayado visual (<mark>) en .md funcionaron.');

    await page.reload({ waitUntil: 'load' });
    await mdMark.waitFor({ state: 'visible', timeout: 15000 });
    console.log('✔ Subrayado visual en .md persistió tras recargar.');

    await mdMark.click();
    await actionBar.waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('[data-testid="action-share-quote"]').click();
    const quoteModal = page.locator('[data-testid="quote-image-modal"]');
    await quoteModal.waitFor({ state: 'visible', timeout: 8000 });
    await quoteModal.locator('canvas').waitFor({ state: 'visible', timeout: 5000 });
    await quoteModal.locator('button[aria-label="Cerrar tarjeta de cita"]').click();
    console.log('✔ Generador de imagen de cita (Canvas) funcionó desde subrayado.');

    await mdMark.click();
    await actionBar.waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('[data-testid="delete-highlight-btn"]').click();
    await mdMark.waitFor({ state: 'detached', timeout: 8000 });
    console.log('✔ Clic en subrayado abrió edición y eliminó correctamente.');

    // Probar Significado instantáneo y Línea de enfoque en .md
    await page.mouse.move(mdBox.x + 8, mdBox.y + mdBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(mdBox.x + 90, mdBox.y + mdBox.height / 2, { steps: 8 });
    await page.mouse.up();
    await actionBar.waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('[data-testid="action-lookup-meaning"]').click();
    const dictModal = page.locator('[data-testid="dictionary-modal"]');
    await dictModal.waitFor({ state: 'visible', timeout: 8000 });
    await dictModal.locator('button[aria-label="Cerrar diccionario"]').click();
    console.log('✔ Modal de Significado instantáneo abrió correctamente.');

    await page.locator('button[aria-label="Apariencia y lectura"], button:has-text("Aa")').first().click();
    await page.locator('[data-testid="toggle-focus-line"]').click();
    await page.locator('[data-testid="focus-line-overlay"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[data-testid="toggle-focus-line"]').click();
    await page.keyboard.press('Escape');
    console.log('✔ Línea de enfoque activada y desactivada correctamente.');

    // 4. Abrir el PDF en /books/[id] y probar TextLayer + selección + subrayado + persistencia
    await page.goto(`${baseUrl}/books/${pdfBook.id}`, { waitUntil: 'load' });
    await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 25000 });
    const pdfSpan = page.locator('.pdf-text-layer span').first();
    await pdfSpan.waitFor({ state: 'visible', timeout: 15000 });
    console.log('✔ Lector PDF (pdfjs-dist) renderizó <canvas> y .pdf-text-layer correctamente.');

    const pdfBox = await pdfSpan.boundingBox();
    if (!pdfBox) throw new Error('No se obtuvo boundingBox de .pdf-text-layer span');
    await page.mouse.move(pdfBox.x + 2, pdfBox.y + pdfBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(pdfBox.x + Math.max(pdfBox.width - 2, 40), pdfBox.y + pdfBox.height / 2, { steps: 10 });
    await page.mouse.up();

    await actionBar.waitFor({ state: 'visible', timeout: 8000 });
    await page.locator('[data-testid="highlight-color-green"]').click();
    await page.waitForTimeout(1000);
    await page.reload({ waitUntil: 'load' });
    await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 25000 });
    const pdfHighlightCount = await prisma.bookHighlight.count({ where: { bookId: pdfBook.id } });
    if (pdfHighlightCount < 1) {
      throw new Error('El subrayado en PDF no se guardó en BD.');
    }
    console.log(`✔ Selección y subrayado en PDF guardados y persistentes (${pdfHighlightCount} en BD).`);

    if (pageErrors.length > 0) {
      throw new Error(`Errores de página detectados: ${pageErrors.join(' | ')}`);
    }
    console.log('✔ 0 errores JS de página durante todo el flujo.');
  } finally {
    await browser.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await prisma.user.delete({ where: { id: user.id } });
    const residual = await prisma.user.count({ where: { email: testEmail } });
    console.log(`✔ Limpieza QA completada (residual=${residual}).`);
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
