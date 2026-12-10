import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_MOBILE_NAV_ITEMS,
  DEFAULT_PINNED_MOBILE_TABS,
  getOverflowMobileNavItems,
  isMobileNavItemActive,
  moveDraftPinnedTab,
  normalizePinnedMobileTabs,
  toggleDraftPinnedTab,
} from "../../src/lib/mobile-nav";

test("Unit - MobileNav: normaliza, deduce overflow y protege máximo 4 fijadas", () => {
  assert.equal(ALL_MOBILE_NAV_ITEMS.length, 8);
  assert.deepEqual(normalizePinnedMobileTabs(null), [...DEFAULT_PINNED_MOBILE_TABS]);

  // Duplicados o inválidos rellenan con defaults sin repetir
  const custom = normalizePinnedMobileTabs(["flashcards", "flashcards", "invalida", "sessions"]);
  assert.equal(custom.length, 4);
  assert.deepEqual(custom, ["flashcards", "sessions", "today", "subjects"]);

  const overflowIds = getOverflowMobileNavItems(custom).map((i) => i.id);
  assert.deepEqual(overflowIds, ["dosis", "books", "schedule", "grades"]);
});

test("Unit - MobileNav: toggleDraftPinnedTab, moveDraftPinnedTab y rutas activas", () => {
  let draft = [...DEFAULT_PINNED_MOBILE_TABS]; // today, subjects, books, schedule
  // Intentar agregar sin espacio no altera los 4
  assert.equal(toggleDraftPinnedTab(draft, "flashcards").length, 4);

  // Quitar "books" y fijar "flashcards"
  draft = toggleDraftPinnedTab(draft, "books");
  assert.deepEqual(draft, ["today", "subjects", "schedule"]);
  draft = toggleDraftPinnedTab(draft, "flashcards");
  assert.deepEqual(draft, ["today", "subjects", "schedule", "flashcards"]);

  // Reordenar "flashcards" hacia arriba
  draft = moveDraftPinnedTab(draft, "flashcards", "up");
  assert.deepEqual(draft, ["today", "subjects", "flashcards", "schedule"]);
  draft = moveDraftPinnedTab(draft, "today", "up"); // límite superior
  assert.equal(draft[0], "today");

  assert.equal(isMobileNavItemActive("/", "/"), true);
  assert.equal(isMobileNavItemActive("/", "/flashcards"), false);
  assert.equal(isMobileNavItemActive("/flashcards", "/flashcards"), true);
  assert.equal(isMobileNavItemActive("/subjects", "/subjects/abc"), true);
});
