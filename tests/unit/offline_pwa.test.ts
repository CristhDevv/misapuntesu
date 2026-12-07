import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildOfflinePackKey,
  estimatePackBreakdown,
  formatBytesHuman,
} from "../../src/lib/offline/pack-estimator";
import {
  buildThemeInitScript,
  getNextThemeCycle,
  normalizeThemePreference,
  resolveTheme,
} from "../../src/lib/theme";

test("Unit - OfflinePackEstimator: formatBytesHuman y estimatePackBreakdown", () => {
  assert.equal(formatBytesHuman(0), "0 KB");
  assert.equal(formatBytesHuman(512), "512 B");
  assert.equal(formatBytesHuman(95 * 1024), "95 KB");
  assert.equal(formatBytesHuman(1.5 * 1024 * 1024), "1.5 MB");

  const full = estimatePackBreakdown({
    textBytes: 95 * 1024,
    audioCapsules: [
      { id: "a1", fileSizeBytes: 512 * 1024, durationSeconds: 120 },
      { id: "a2", fileSizeBytes: 1024 * 1024, durationSeconds: 240 },
    ],
    textOnly: false,
    availableQuotaBytes: 10 * 1024 * 1024,
  });

  assert.equal(full.audioCount, 2);
  assert.equal(full.selectedAudioBytes, 1536 * 1024);
  assert.equal(full.totalBytes, 95 * 1024 + 1536 * 1024);
  assert.equal(full.exceedsQuota, false);
  assert.ok(full.summaryLabel.includes("2 audio-cápsulas"));

  const textOnly = estimatePackBreakdown({
    textBytes: 95 * 1024,
    audioCapsules: [
      { id: "a1", fileSizeBytes: 512 * 1024, durationSeconds: 120 },
    ],
    textOnly: true,
    availableQuotaBytes: 50 * 1024,
  });

  assert.equal(textOnly.selectedAudioBytes, 0);
  assert.equal(textOnly.savedBytes, 512 * 1024);
  assert.equal(textOnly.exceedsQuota, true);
  assert.ok(textOnly.summaryLabel.includes("Solo texto:"));

  assert.equal(buildOfflinePackKey("subj-1"), "subject:subj-1");
  assert.equal(
    buildOfflinePackKey("subj-1", "Semana 3: Derivadas"),
    "week:subj-1:semana-3-derivadas"
  );
});

test("Unit - Theme OLED: soporta oled-hc sin romper contratos previos", () => {
  assert.equal(normalizeThemePreference("oled-hc"), "oled-hc");
  assert.equal(resolveTheme("oled-hc", false), "oled-hc");
  assert.equal(resolveTheme("oled-hc", true), "oled-hc");
  assert.equal(getNextThemeCycle("light"), "dark");
  assert.equal(getNextThemeCycle("dark"), "oled-hc");
  assert.equal(getNextThemeCycle("oled-hc"), "light");

  const initScript = buildThemeInitScript();
  assert.ok(initScript.includes("oled-hc"));
  assert.ok(initScript.includes("classList.toggle('dark'"));
});

test("Unit - PWA Offline: sw.js particiona cachés, soporta Range 206 y Background Sync", () => {
  const swJs = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
  assert.ok(swJs.includes("misapuntesu-static-v3"));
  assert.ok(swJs.includes("misapuntesu-shell-v1"));
  assert.ok(swJs.includes("misapuntesu-audio-v1"));
  assert.ok(swJs.includes("/api/audio-capsules/"));
  assert.ok(swJs.includes("206"));
  assert.ok(swJs.includes("Content-Range"));
  assert.ok(swJs.includes("Accept-Ranges"));
  assert.ok(swJs.includes("misapuntesu-offline-sync"));
  assert.ok(swJs.includes("OFFLINE_SYNC_COMPLETE"));

  const pwaSupport = fs.readFileSync(
    path.resolve(process.cwd(), "src/components/pwa/PwaSupport.tsx"),
    "utf8"
  );
  assert.ok(pwaSupport.includes('k.startsWith("misapuntesu-static-")'));
  assert.ok(pwaSupport.includes('k.startsWith("misapuntesu-shell-")'));
  assert.ok(!pwaSupport.includes("keys.map((k) => caches.delete(k))"));
});

test("Unit - Offline UI: cero scroll horizontal en componentes offline y página /offline", () => {
  const files = [
    "src/components/offline/OfflineStatusBadge.tsx",
    "src/components/offline/OfflinePackDownloadButton.tsx",
    "src/components/theme/ThemeToggle.tsx",
    "src/app/offline/page.tsx",
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
    assert.ok(
      !content.includes("overflow-x-auto") && !content.includes("overflow-x-scroll"),
      `${rel} no debe usar overflow-x-auto ni overflow-x-scroll`
    );
  }
});
