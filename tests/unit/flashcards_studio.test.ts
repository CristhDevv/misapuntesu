import { test } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/lib/prisma";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";
import {
  FLASHCARD_BG_KEYS,
  FLASHCARD_PASTEL_KEYS,
  computeNextReview,
  getFlashcardBgMeta,
  getPastelTheme,
  getFlashcardStatus,
  parseFlashcardTags,
  previewReviewIntervals,
  sanitizeBackgroundImageUrl,
  serializeFlashcardTags,
} from "../../src/lib/flashcards";
import {
  createFlashcardDeckAction,
  updateFlashcardDeckAction,
  deleteFlashcardDeckAction,
  createFlashcardItemAction,
  updateFlashcardItemAction,
  deleteFlashcardItemAction,
  duplicateFlashcardItemAction,
  toggleFlashcardFavoriteAction,
  reviewFlashcardItemAction,
} from "../../src/server/actions";
import { getFlashcardsStudioData, getTodayOverview } from "../../src/server/queries";

test("Unit - Flashcards: paleta pastel y utilidades de etiquetas", () => {
  assert.equal(FLASHCARD_PASTEL_KEYS.length, 7);
  assert.equal(getPastelTheme("mint").label, "Menta");
  assert.equal(getPastelTheme("lavender").key, "lavender");
  assert.equal(getPastelTheme("inexistente").key, "pearl");

  assert.equal(FLASHCARD_BG_KEYS.length, 9);
  assert.equal(getFlashcardBgMeta("aurora").label, "Aurora");
  assert.equal(getFlashcardBgMeta("inexistente").key, "solid");
  assert.equal(sanitizeBackgroundImageUrl("https://images.example.com/card.jpg"), "https://images.example.com/card.jpg");
  assert.equal(sanitizeBackgroundImageUrl("data:image/png;base64,iVBORw0KGgo="), "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(sanitizeBackgroundImageUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeBackgroundImageUrl("data:image/svg+xml;base64,PHN2Zz4="), null);

  const serialized = serializeFlashcardTags(["#Parcial", "parcial", " Cálculo ", "Fórmulas"]);
  const parsed = parseFlashcardTags(serialized);
  assert.deepEqual(parsed, ["Parcial", "Cálculo", "Fórmulas"]);
  assert.deepEqual(parseFlashcardTags("invalid-json"), []);
});

test("Unit - Flashcards SM-2: intervalos, facilidad y dominio", () => {
  const today = "2026-12-04";

  // Tarjeta nueva -> "good" -> 1 día
  const r1 = computeNextReview({ easeFactor: 2.5, intervalDays: 0, repetitions: 0 }, "good", today);
  assert.equal(r1.repetitions, 1);
  assert.equal(r1.intervalDays, 1);
  assert.equal(r1.nextReviewDate, "2026-12-05");
  assert.equal(r1.mastered, false);

  // Segundo repaso "good" -> 3 días
  const r2 = computeNextReview(r1, "good", "2026-12-05");
  assert.equal(r2.repetitions, 2);
  assert.equal(r2.intervalDays, 3);
  assert.equal(r2.nextReviewDate, "2026-12-08");

  // Tercer repaso "easy" -> >= 7 días y dominada
  const r3 = computeNextReview(r2, "easy", "2026-12-08");
  assert.equal(r3.repetitions, 3);
  assert.ok(r3.intervalDays >= 7);
  assert.equal(r3.mastered, true);
  assert.ok(r3.easeFactor <= 3.0);

  // "again" reinicia repeticiones e intervalo a hoy
  const rAgain = computeNextReview(r3, "again", "2026-12-10");
  assert.equal(rAgain.repetitions, 0);
  assert.equal(rAgain.intervalDays, 0);
  assert.equal(rAgain.nextReviewDate, "2026-12-10");
  assert.equal(rAgain.mastered, false);
  assert.ok(rAgain.easeFactor >= 1.3);

  const preview = previewReviewIntervals({ easeFactor: 2.5, intervalDays: 0, repetitions: 0 }, today);
  assert.equal(preview.again, "Hoy");
  assert.equal(preview.good, "1 día");
  assert.equal(preview.easy, "4 días");

  assert.equal(getFlashcardStatus({ mastered: true, nextReviewDate: "2026-12-20" }, today), "MASTERED");
  assert.equal(getFlashcardStatus({ mastered: false, nextReviewDate: "2026-12-04" }, today), "DUE");
});

test("Integration/Unit - Flashcards Studio: mazos, materia opcional, colores pastel, SM-2, aislamiento y MCP", async () => {
  const stamp = Date.now();
  const userA = await prisma.user.create({
    data: {
      name: "Flashcards User A",
      email: `fc_a_${stamp}@misapuntesu.test`,
      passwordHash: "hash",
    },
  });
  const userB = await prisma.user.create({
    data: {
      name: "Flashcards User B",
      email: `fc_b_${stamp}@misapuntesu.test`,
      passwordHash: "hash",
    },
  });

  const subjectA = await prisma.subject.create({
    data: {
      userId: userA.id,
      name: "Ecuaciones Diferenciales",
      emoji: "📐",
      color: "#007AFF",
    },
  });

  const authA = {
    userId: userA.id,
    keyId: "key-a",
    scopes: ["read", "write", "delete"] as ("read" | "write" | "delete")[],
  };
  const authB = {
    userId: userB.id,
    keyId: "key-b",
    scopes: ["read", "write", "delete"] as ("read" | "write" | "delete")[],
  };

  try {
    // 1. Crear mazo SIN materia (opcional) y color pastel menta
    const deckRes = await createFlashcardDeckAction(
      {
        title: "Vocabulario General",
        emoji: "🌍",
        color: "mint",
        subjectId: "",
      },
      userA.id
    );
    assert.equal(deckRes.success, true);
    if (!deckRes.success) return;
    assert.equal(deckRes.data.subjectId, null);
    assert.equal(deckRes.data.color, "mint");

    // 2. Actualizar mazo para asociarle la materia opcional y color lavanda
    const updDeck = await updateFlashcardDeckAction(
      deckRes.data.id,
      { subjectId: subjectA.id, color: "lavender" },
      userA.id
    );
    assert.equal(updDeck.success, true);
    if (!updDeck.success) return;
    assert.equal(updDeck.data.subjectId, subjectA.id);
    assert.equal(updDeck.data.color, "lavender");

    // 3. Crear flashcard SIN materia ni mazo con color peach + fondo aurora + pista
    const looseCard = await createFlashcardItemAction(
      {
        front: "¿Qué significa 'resiliencia'?",
        back: "Capacidad de adaptarse y superar situaciones adversas.",
        hint: "Concepto de psicología positiva",
        color: "peach",
        backgroundStyle: "aurora",
        subjectId: null,
        deckId: null,
        tags: ["general", "soft-skills"],
      },
      userA.id
    );
    assert.equal(looseCard.success, true);
    if (!looseCard.success) return;
    assert.equal(looseCard.data.subjectId, null);
    assert.equal(looseCard.data.deckId, null);
    assert.equal(looseCard.data.color, "peach");
    assert.equal(looseCard.data.backgroundStyle, "aurora");

    // 4. Duplicar (conserva fondo), marcar favorita, cambiar color + fondo e imagen y repasar con SM-2
    const dupRes = await duplicateFlashcardItemAction(looseCard.data.id, userA.id);
    assert.equal(dupRes.success, true);
    if (!dupRes.success) return;
    assert.equal(dupRes.data.backgroundStyle, "aurora");

    const favRes = await toggleFlashcardFavoriteAction(looseCard.data.id, userA.id);
    assert.equal(favRes.success, true);
    if (!favRes.success) return;
    assert.equal(favRes.data.isFavorite, true);

    const updCard = await updateFlashcardItemAction(
      looseCard.data.id,
      {
        color: "sky",
        backgroundStyle: "image",
        backgroundImageUrl: "https://images.example.com/study-bg.jpg",
        subjectId: subjectA.id,
        deckId: deckRes.data.id,
      },
      userA.id
    );
    assert.equal(updCard.success, true);
    if (!updCard.success) return;
    assert.equal(updCard.data.color, "sky");
    assert.equal(updCard.data.backgroundStyle, "image");
    assert.equal(updCard.data.backgroundImageUrl, "https://images.example.com/study-bg.jpg");
    assert.equal(updCard.data.subjectId, subjectA.id);

    const revRes = await reviewFlashcardItemAction(looseCard.data.id, "easy", userA.id);
    assert.equal(revRes.success, true);
    if (!revRes.success) return;
    assert.equal(revRes.data.intervalDays, 4);
    assert.equal(revRes.data.repetitions, 1);

    // 5. Verificar Studio Data y TodayOverview summary
    const studioA = await getFlashcardsStudioData(userA.id);
    assert.equal(studioA.cards.length, 2);
    assert.equal(studioA.stats.dueToday, 1); // la duplicada sigue pendiente hoy, la revisada es en 4 días

    const todayA = await getTodayOverview(userA.id);
    assert.equal(todayA.flashcardsSummary.total, 2);
    assert.equal(todayA.flashcardsSummary.dueToday, 1);

    // 6. Aislamiento estricto: User B NO puede editar ni borrar tarjetas de User A
    const stolenEdit = await updateFlashcardItemAction(
      looseCard.data.id,
      { front: "Hackeado" },
      userB.id
    );
    assert.equal(stolenEdit.success, false);

    const stolenDelete = await deleteFlashcardItemAction(looseCard.data.id, userB.id);
    assert.equal(stolenDelete.success, false);

    // 7. MCP Tools: create_flashcards_batch, list_flashcards, update_flashcard, delete_flashcard
    const mcpBatch = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "create_flashcards_batch",
          arguments: {
            deckId: deckRes.data.id,
            defaultColor: "rose",
            cards: [
              { front: "ED Lineal 1er orden", back: "y' + P(x)y = Q(x)", color: "lemon" },
              { front: "Factor integrante", back: "μ(x) = e^{∫P(x)dx}" },
            ],
          },
        },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };

    const batchPayload = JSON.parse(mcpBatch.result.content[0].text);
    assert.equal(batchPayload.count, 2);

    const mcpList = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "list_flashcards",
          arguments: { color: "lemon" },
        },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };
    const lemonCards = JSON.parse(mcpList.result.content[0].text);
    assert.equal(lemonCards.length, 1);

    const mcpUpdate = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 21,
        method: "tools/call",
        params: {
          name: "update_flashcard",
          arguments: {
            cardId: lemonCards[0].id,
            backgroundStyle: "starry",
          },
        },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };
    const updatedViaMcp = JSON.parse(mcpUpdate.result.content[0].text);
    assert.equal(updatedViaMcp.backgroundStyle, "starry");

    const mcpSingle = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 22,
        method: "tools/call",
        params: {
          name: "create_flashcard",
          arguments: {
            front: "Teorema de Stokes",
            back: "Relaciona la integral de superficie del rotacional con la integral de línea.",
            backgroundStyle: "grid",
          },
        },
      },
      authA
    )) as { result: { content: Array<{ text: string }> } };
    const singleCreated = JSON.parse(mcpSingle.result.content[0].text);
    assert.equal(singleCreated.backgroundStyle, "grid");

    // MCP aislamiento User B
    const mcpSteal = (await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "delete_flashcard",
          arguments: { cardId: lemonCards[0].id },
        },
      },
      authB
    )) as { error?: { message: string } };
    assert.ok(mcpSteal.error);

    // Eliminar mazo manteniendo tarjetas sueltas
    const delDeck = await deleteFlashcardDeckAction(
      deckRes.data.id,
      { deleteCards: false },
      userA.id
    );
    assert.equal(delDeck.success, true);

    const afterDeckDelete = await getFlashcardsStudioData(userA.id);
    assert.equal(afterDeckDelete.decks.length, 0);
    assert.equal(afterDeckDelete.cards.length, 5);
    assert.ok(afterDeckDelete.cards.every((c) => c.deckId === null));
  } finally {
    await prisma.user.delete({ where: { id: userA.id } }).catch(() => {});
    await prisma.user.delete({ where: { id: userB.id } }).catch(() => {});
  }
});
