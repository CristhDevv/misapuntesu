import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../src/lib/prisma";
import {
  createFlashcardAction,
  updateFlashcardAction,
  reviewStandaloneFlashcardAction,
  deleteFlashcardAction,
} from "../../src/server/actions";
import { getTodayOverview, getSubjectDetail } from "../../src/server/queries";
import { handleMcpJsonRpc } from "../../src/lib/mcp-server";
import { generateMcpApiKey, parseScopes } from "../../src/lib/mcp-auth";
import { hashPassword } from "../../src/lib/auth";

test("Integration/Unit - Standalone Flashcards: crea manual, repasa en Hoy/Materia, edita, elimina y MCP", async () => {
  const suffix = Date.now().toString();
  const user = await prisma.user.create({
    data: {
      name: "Estudiante Tarjetas",
      email: `cards_${suffix}@test.local`,
      passwordHash: hashPassword("ClaveCards123!"),
    },
  });

  const subject = await prisma.subject.create({
    data: { userId: user.id, name: `Historia ${suffix}`, emoji: "🏛️" },
  });

  const { keyHash, keyPrefix } = generateMcpApiKey();
  const keyRow = await prisma.mcpApiKey.create({
    data: {
      userId: user.id,
      name: "Cards MCP",
      keyPrefix,
      keyHash,
      scopes: "read,write,delete",
    },
  });
  const auth = {
    userId: user.id,
    keyId: keyRow.id,
    scopes: parseScopes("read,write,delete"),
  };

  try {
    const created = await createFlashcardAction({
      subjectId: subject.id,
      topic: "Parcial 1",
      question: `¿Año clave ${suffix}?`,
      answer: "1789",
    });
    assert.equal(created.success, true);
    if (!created.success) return;

    const todayBefore = await getTodayOverview(user.id);
    assert.ok(todayBefore.dueFlashcards.some((c) => c.id === created.data.id));

    const reviewed = await reviewStandaloneFlashcardAction(created.data.id, "knew");
    assert.equal(reviewed.success, true);
    if (reviewed.success) {
      assert.equal(reviewed.data.intervaloEnDias, 3);
    }

    const todayAfter = await getTodayOverview(user.id);
    assert.equal(todayAfter.dueFlashcards.some((c) => c.id === created.data.id), false);

    const updated = await updateFlashcardAction(created.data.id, {
      question: `¿Año actualizado ${suffix}?`,
    });
    assert.equal(updated.success, true);

    const detail = await getSubjectDetail(subject.id, user.id);
    assert.ok(detail?.flashcards.some((c) => c.question.includes("actualizado")));

    // MCP create_flashcard & list_flashcards & delete_flashcard
    const mcpCreate = await handleMcpJsonRpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "create_flashcard",
          arguments: { subjectId: subject.id, question: "MCP Q", answer: "MCP A" },
        },
      },
      auth
    );
    const mcpCard = JSON.parse(((mcpCreate?.result as { content: Array<{ text: string }> }).content[0]).text);
    assert.equal(mcpCard.question, "MCP Q");

    const del = await deleteFlashcardAction(created.data.id);
    assert.equal(del.success, true);
  } finally {
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  }
});
