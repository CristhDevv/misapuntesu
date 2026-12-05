import { test } from "node:test";
import assert from "node:assert/strict";
import {
  THEME_STORAGE_KEY,
  buildThemeInitScript,
  getNextThemeToggle,
  normalizeThemePreference,
  resolveTheme,
} from "../../src/lib/theme";

test("Unit - Theme: normalizeThemePreference y resolveTheme", () => {
  assert.equal(normalizeThemePreference("dark"), "dark");
  assert.equal(normalizeThemePreference("light"), "light");
  assert.equal(normalizeThemePreference("system"), "system");
  assert.equal(normalizeThemePreference("invalid"), "light");
  assert.equal(normalizeThemePreference(null), "light");

  assert.equal(resolveTheme("dark", false), "dark");
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("system", true), "dark");
  assert.equal(resolveTheme("system", false), "light");

  assert.equal(getNextThemeToggle("light"), "dark");
  assert.equal(getNextThemeToggle("dark"), "light");
});

test("Unit - Theme: buildThemeInitScript incluye clave y manejo seguro", () => {
  const script = buildThemeInitScript();
  assert.ok(script.includes(THEME_STORAGE_KEY));
  assert.ok(script.includes("classList.toggle('dark'"));
  assert.ok(script.includes("try{"));
  assert.ok(script.includes("}catch(e){}"));
});
