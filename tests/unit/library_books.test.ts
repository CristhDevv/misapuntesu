import { test } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/lib/prisma";
import {
  libraryBookCreateSchema,
  bookHighlightCreateSchema,
  readingProgressSchema,
} from "../../src/lib/validations";
import {
  createLibraryBookAction,
  updateLibraryBookAction,
  deleteLibraryBookAction,
  updateReadingProgressAction,
  createBookHighlightAction,
  updateBookHighlightAction,
  deleteBookHighlightAction,
  createBookBookmarkAction,
  deleteBookBookmarkAction,
  sendQuoteToNoteAction,
  sendAllHighlightsToNoteAction,
  createFlashcardFromBookAction,
} from "../../src/server/actions";
import {
  formatHighlightsAsNoteHtml,
  parseMeaningJson,
} from "../../src/lib/books/quote-export";
import {
  getDeterministicBookStyle,
  groupBooksForShelves,
  chunkBooksIntoShelves,
} from "../../src/lib/books/shelf-layout";
import {
  getLibraryBooksList,
  getLibraryBookById,
  getBookHighlightsList,
  searchSpotlight,
} from "../../src/server/queries";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";

test("Unit - LibraryBooks: validación de esquemas", () => {
  const validBook = libraryBookCreateSchema.safeParse({
    title: "Clean Architecture",
    format: "PDF",
    fileName: "clean-architecture.pdf",
    fileSizeBytes: 102400,
    storageMode: "SUPABASE_CLOUD",
  });
  assert.equal(validBook.success, true);

  const invalidBook = libraryBookCreateSchema.safeParse({
    title: "",
    format: "PDF",
    fileName: "a.pdf",
    fileSizeBytes: 100,
  });
  assert.equal(invalidBook.success, false);

  const validHl = bookHighlightCreateSchema.safeParse({
    bookId: "book_1",
    color: "yellow",
    quote: "Una arquitectura limpia separa reglas de negocio de detalles.",
    location: "epubcfi(/6/2!/4/2:0)",
  });
  assert.equal(validHl.success, true);

  const validProg = readingProgressSchema.safeParse({
    currentPage: 15,
    totalPages: 100,
    progressPercent: 15,
    readingSecondsDelta: 45,
  });
  assert.equal(validProg.success, true);
});

test("Integration/Unit - LibraryBooks: CRUD, progreso, subrayados, marcadores, Spotlight, aislamiento y MCP", async () => {
  const suffix = Date.now().toString();
  const userA = await prisma.user.create({
    data: {
      name: "Lector A",
      email: `lib_a_${suffix}@misapuntesu.test`,
      passwordHash: "hash",
    },
  });
  const userB = await prisma.user.create({
    data: {
      name: "Lector B",
      email: `lib_b_${suffix}@misapuntesu.test`,
      passwordHash: "hash",
    },
  });

  const subjectA = await prisma.subject.create({
    data: {
      userId: userA.id,
      name: `Ingeniería Software ${suffix}`,
      emoji: "💻",
      color: "#007AFF",
    },
  });

  const authA = {
    userId: userA.id,
    keyId: "key-lib-a",
    scopes: ["read", "write", "delete"] as ("read" | "write" | "delete")[],
  };
  const authB = {
    userId: userB.id,
    keyId: "key-lib-b",
    scopes: ["read", "write", "delete"] as ("read" | "write" | "delete")[],
  };

  try {
    // 1. Crear libro para userA
    const createRes = await createLibraryBookAction(
      {
        title: `Diseño de Sistemas ${suffix}`,
        author: "Martin Kleppmann",
        format: "EPUB",
        fileName: "ddia.epub",
        fileSizeBytes: 4_500_000,
        storageMode: "LOCAL_INDEXEDDB",
        subjectId: subjectA.id,
        totalPages: 400,
      },
      userA.id
    );
    assert.equal(createRes.success, true);
    if (!createRes.success) return;
    const bookId = createRes.data.id;

    // 2. Aislamiento por userId
    const listA = await getLibraryBooksList(userA.id);
    const listB = await getLibraryBooksList(userB.id);
    assert.ok(listA.some((b) => b.id === bookId));
    assert.equal(listB.some((b) => b.id === bookId), false);
    assert.equal(await getLibraryBookById(bookId, userB.id), null);

    // 3. Actualizar metadatos
    const updRes = await updateLibraryBookAction(
      bookId,
      { isFavorite: true, collectionName: "Sistemas" },
      userA.id
    );
    assert.equal(updRes.success, true);

    // UserB no puede actualizar el libro de userA
    const updByB = await updateLibraryBookAction(bookId, { title: "Hack" }, userB.id);
    assert.equal(updByB.success, false);

    // 4. Progreso de lectura -> cambia UNREAD a READING y crea sesión
    const prog1 = await updateReadingProgressAction(
      bookId,
      {
        currentPage: 50,
        progressPercent: 12.5,
        lastLocation: "epubcfi(/6/4!/4/2:0)",
        readingSecondsDelta: 180,
        pagesReadDelta: 10,
      },
      userA.id
    );
    assert.equal(prog1.success, true);
    if (prog1.success) {
      assert.equal(prog1.data.status, "READING");
      assert.equal(prog1.data.progressPercent, 12.5);
    }

    // 5. Subrayados y notas
    const hlRes = await createBookHighlightAction(
      {
        bookId,
        color: "blue",
        quote: `Replicación síncrona vs asíncrona ${suffix}`,
        note: "Repasar para el parcial",
        location: "epubcfi(/6/4!/4/10:0)",
        chapterLabel: "Cap. 5",
        pageNumber: 50,
      },
      userA.id
    );
    assert.equal(hlRes.success, true);
    if (!hlRes.success) return;

    const updHl = await updateBookHighlightAction(
      hlRes.data.id,
      { note: "Nota actualizada" },
      userA.id
    );
    assert.equal(updHl.success, true);

    // 6. Marcadores
    const bmRes = await createBookBookmarkAction(
      {
        bookId,
        label: "Inicio Cap. 5",
        location: "epubcfi(/6/4!/4/10:0)",
        pageNumber: 50,
      },
      userA.id
    );
    assert.equal(bmRes.success, true);

    // 7. Enviar cita a Apuntes y crear Flashcard
    const noteRes = await sendQuoteToNoteAction(
      bookId,
      "La replicación garantiza disponibilidad.",
      { subjectId: subjectA.id, pageNumber: 50 },
      userA.id
    );
    assert.equal(noteRes.success, true);

    const cardRes = await createFlashcardFromBookAction(
      bookId,
      "¿Qué es replicación líder-seguidor?",
      "Un nodo acepta escrituras y las propaga a réplicas.",
      subjectA.id,
      userA.id
    );
    assert.equal(cardRes.success, true);

    // 8. Spotlight incluye LibraryBook y BookHighlight
    const spot = await searchSpotlight(suffix, userA.id);
    assert.ok(spot.books.some((b) => b.id === bookId));
    assert.ok(spot.bookHighlights.some((h) => h.id === hlRes.data.id));

    // 9. MCP tools: list_library_books, get_book_highlights, add_book_highlight, update_reading_progress
    const mcpList = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_library_books", arguments: {} },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };
    const mcpBooks = JSON.parse(mcpList.result.content[0].text) as Array<{ id: string }>;
    assert.ok(mcpBooks.some((b) => b.id === bookId));

    const mcpAddHl = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "add_book_highlight",
          arguments: {
            bookId,
            quote: "Cita agregada desde MCP",
            color: "green",
            pageNumber: 55,
          },
        },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };
    const addedHl = JSON.parse(mcpAddHl.result.content[0].text) as { id: string };
    assert.ok(addedHl.id);

    const mcpGetHl = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_book_highlights", arguments: { bookId } },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };
    const mcpHighlights = JSON.parse(mcpGetHl.result.content[0].text) as Array<{ id: string }>;
    assert.equal(mcpHighlights.length, 2);

    // Aislamiento MCP: userB no puede agregar subrayado al libro de userA
    const mcpDenied = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "add_book_highlight",
          arguments: { bookId, quote: "Intento no autorizado" },
        },
      },
      authB
    )) as { error?: { message: string } };
    assert.ok(mcpDenied.error);

    // Actualizar progreso por MCP a 100% -> pasa a FINISHED
    const mcpProg = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "update_reading_progress",
          arguments: {
            bookId,
            currentPage: 400,
            progressPercent: 100,
            readingSecondsDelta: 60,
          },
        },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };
    const updatedProg = JSON.parse(mcpProg.result.content[0].text) as { status: string };
    assert.equal(updatedProg.status, "FINISHED");

    // 9b. Exportar todos los subrayados a Apuntes
    const exportAllRes = await sendAllHighlightsToNoteAction(
      bookId,
      { subjectId: subjectA.id, newNoteTitle: `Resumen subrayados ${suffix}` },
      userA.id
    );
    assert.equal(exportAllRes.success, true);
    if (exportAllRes.success) {
      assert.ok(exportAllRes.data.count >= 2);
      const createdNote = await prisma.notePage.findUnique({
        where: { id: exportAllRes.data.noteId },
      });
      assert.ok(createdNote?.freeContent?.includes("Subrayados de"));
    }

    // 10. Eliminar bookmark, highlight y libro
    if (bmRes.success) {
      assert.equal((await deleteBookBookmarkAction(bmRes.data.id, userA.id)).success, true);
    }
    assert.equal((await deleteBookHighlightAction(hlRes.data.id, userA.id)).success, true);
    assert.equal((await getBookHighlightsList(bookId, userA.id)).length, 1);

    const delRes = await deleteLibraryBookAction(bookId, userA.id);
    assert.equal(delRes.success, true);
    assert.equal(await getLibraryBookById(bookId, userA.id), null);
  } finally {
    await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
  }
});

test("Unit - Books Block B: formatHighlightsAsNoteHtml y parseMeaningJson", () => {
  const html = formatHighlightsAsNoteHtml("Cálculo <Avanzado>", [
    { quote: "La derivada mide la tasa de cambio.", note: "Clave parcial", pageNumber: 12 },
    { quote: "Teorema fundamental", chapterLabel: "Cap. 3" },
  ]);
  assert.ok(html.includes("Cálculo &lt;Avanzado&gt;"));
  assert.ok(html.includes("<blockquote><p>La derivada mide la tasa de cambio.</p></blockquote>"));
  assert.ok(html.includes("Pág. 12"));
  assert.ok(html.includes("Clave parcial"));
  assert.ok(html.includes("Cap. 3"));

  const fenced = '```json\n{"term":"Epistémico","partOfSpeech":"Adjetivo","definition":"Relativo al conocimiento.","contextMeaning":"Define al sujeto que valida.","synonyms":["cognoscitivo"],"example":"Sujeto epistémico"}\n```';
  const parsed = parseMeaningJson(fenced, "epistemico");
  assert.equal(parsed.term, "Epistémico");
  assert.equal(parsed.partOfSpeech, "Adjetivo");
  assert.equal(parsed.synonyms[0], "cognoscitivo");

  const fallback = parseMeaningJson("Definición en texto plano", "concepto");
  assert.equal(fallback.term, "concepto");
  assert.equal(fallback.definition, "Definición en texto plano");
});

test("Unit - Physical Library: getDeterministicBookStyle, groupBooksForShelves y chunkBooksIntoShelves", () => {
  const s1 = getDeterministicBookStyle("id-1", "Cálculo I", 320, 2_000_000);
  const s2 = getDeterministicBookStyle("id-1", "Cálculo I", 320, 2_000_000);
  assert.equal(s1.spineHeightPx, s2.spineHeightPx);
  assert.equal(s1.spineWidthPx, s2.spineWidthPx);
  assert.ok(s1.spineHeightPx >= 198 && s1.spineHeightPx <= 233);
  assert.ok(s1.spineWidthPx >= 38 && s1.spineWidthPx <= 56);

  const sample = [
    { id: "1", status: "READING", collectionName: "Semestre 1", subject: { id: "s1", name: "Mate", emoji: "📐" } },
    { id: "2", status: "UNREAD", collectionName: null, subject: null },
    { id: "3", status: "FINISHED", collectionName: "Semestre 1", subject: { id: "s1", name: "Mate", emoji: "📐" } },
  ];
  const bySubject = groupBooksForShelves(sample, "subject");
  assert.equal(bySubject.length, 2);
  assert.equal(bySubject[0].books.length, 2);

  const byStatus = groupBooksForShelves(sample, "status");
  assert.equal(byStatus.length, 3);

  const chunks = chunkBooksIntoShelves(sample, 2);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].length, 2);
  assert.equal(chunks[1].length, 1);
});
