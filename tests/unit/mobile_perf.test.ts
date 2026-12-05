import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getCurrentUser } from "../../src/lib/auth";

test("Unit - MobilePerf: existen los 7 loading.tsx con esqueletos Apple HIG", () => {
  const routes = [
    "src/app/loading.tsx",
    "src/app/subjects/loading.tsx",
    "src/app/flashcards/loading.tsx",
    "src/app/books/loading.tsx",
    "src/app/sessions/loading.tsx",
    "src/app/schedule/loading.tsx",
    "src/app/grades/loading.tsx",
  ];

  for (const rel of routes) {
    const abs = path.resolve(process.cwd(), rel);
    assert.ok(fs.existsSync(abs), `Falta loading.tsx en ${rel}`);
    const content = fs.readFileSync(abs, "utf8");
    assert.ok(content.includes("PageSkeleton"), `Falta uso de PageSkeleton en ${rel}`);
  }
});

test("Unit - MobilePerf: configuración de caché rápida en next.config.ts y sw.js", () => {
  const nextConfig = fs.readFileSync(path.resolve(process.cwd(), "next.config.ts"), "utf8");
  assert.ok(nextConfig.includes("staleTimes"), "next.config.ts debe configurar staleTimes");
  assert.ok(
    nextConfig.includes("optimizePackageImports"),
    "next.config.ts debe configurar optimizePackageImports"
  );
  assert.ok(
    nextConfig.includes("/quote-backgrounds/:path*"),
    "next.config.ts debe cachear /quote-backgrounds/"
  );

  const swJs = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
  assert.ok(swJs.includes("/quote-backgrounds/"), "sw.js debe cachear fondos artísticos");
  assert.ok(swJs.includes("/icons/"), "sw.js debe cachear iconos PWA");
});

test("Unit - MobilePerf: getCurrentUser memoizado sigue siendo seguro fuera de HTTP", async () => {
  const user = await getCurrentUser();
  assert.equal(user, null);
});
