import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

test.beforeAll(async () => {
  // Asegurar que existe al menos una materia de prueba para los tests E2E
  let subject = await prisma.subject.findFirst({
    where: { name: "Cálculo I" },
    include: { notes: true, schedules: true },
  });

  if (!subject) {
    subject = await prisma.subject.create({
      data: {
        name: "Cálculo I",
        emoji: "📐",
        color: "#007AFF",
        teacherName: "Dr. Carlos Gómez",
        defaultRoom: "Edificio A - Aula 302",
        passingGrade: 3.0,
      },
      include: { notes: true, schedules: true },
    });
  }

  // Asegurar al menos un apunte
  if (subject.notes.length === 0) {
    await prisma.notePage.create({
      data: {
        subjectId: subject.id,
        title: "Límites y Continuidad",
        studyMethod: "FREE",
        masteryLevel: "YELLOW_MEDIUM",
        freeContent: "Definición rigurosa de límite: para todo epsilon > 0 existe un delta > 0...",
        cornellCues: "¿Qué es un límite lateral?\n¿Cuándo es continua una función?",
        cornellSummary: "Una función es continua si el límite existe y coincide con f(c).",
        feynmanSimple: "Un límite es como acercarse a una pared tanto como quieras sin tocarla.",
        feynmanExample: "Como frenar un carro a un milímetro del semáforo.",
      },
    });
  }

  // Asegurar al menos una entrega/parcial
  const existingTask = await prisma.taskAssignment.findFirst({
    where: { subjectId: subject.id },
  });
  if (!existingTask) {
    await prisma.taskAssignment.create({
      data: {
        subjectId: subject.id,
        title: "Taller 1: Teorema del Emparedado",
        type: "HOMEWORK",
        dueDate: new Date(Date.now() + 1000 * 60 * 60 * 24 * 3),
      },
    });
  }

  // Asegurar al menos un corte de nota
  const existingGrade = await prisma.gradeItem.findFirst({
    where: { subjectId: subject.id },
  });
  if (!existingGrade) {
    await prisma.gradeItem.create({
      data: {
        subjectId: subject.id,
        name: "Primer Parcial",
        weightPercent: 30,
        score: 3.8,
        maxScore: 5.0,
      },
    });
  }

  // Asegurar un bloque de horario híbrido (Clase y Hábito)
  const existingBlock = await prisma.scheduleBlock.findFirst({
    where: { subjectId: subject.id },
  });
  if (!existingBlock) {
    await prisma.scheduleBlock.create({
      data: {
        subjectId: subject.id,
        blockType: "UNIVERSITY_CLASS",
        dayOfWeek: 2,
        startTime: "08:00",
        endTime: "10:00",
        room: "Aula 302",
      },
    });
  }
});

test.afterAll(async () => {
  await prisma.habitLog.deleteMany();
  await prisma.aINotification.deleteMany();
  await prisma.aISettings.deleteMany();
  await prisma.gradeItem.deleteMany();
  await prisma.taskAssignment.deleteMany();
  await prisma.notePage.deleteMany();
  await prisma.scheduleBlock.deleteMany();
  await prisma.subject.deleteMany();
  await prisma.$disconnect();
});

test.describe("QA Tester - El Cuaderno Adaptativo V2.0 (Horario Híbrido + Gemini AI)", () => {
  // =========================================================================
  // QA TEST 1: Pantalla "Hoy" (Apple Large Title, Pomodoro, Briefing IA, Alertas)
  // =========================================================================
  test("QA 1 - Pantalla Hoy: Saludo, Pomodoro 25:00, Briefing IA y Campana de Alertas", async ({
    page,
  }) => {
    await page.goto("/");

    // 1. Apple Large Title en main
    await expect(page.locator("main h1")).toContainText("Hoy");

    // 2. Pomodoro Widget estilo Dynamic Island
    await expect(page.locator("text=25:00").first()).toBeVisible();

    // 3. Botón Briefing IA y Campana de Alertas
    await expect(page.getByRole("button", { name: /Briefing IA/i })).toBeVisible();
    await expect(page.getByTitle(/Alertas Proactivas/i).first()).toBeVisible();

    // 4. Sección Próximos Parciales y Entregas
    await expect(page.locator("text=Próximos Parciales y Entregas").first()).toBeVisible();

    // 5. Semáforo de Estudio (Para Repasar Hoy)
    await expect(page.locator("text=Para Repasar Hoy (Semáforo de Estudio)").first()).toBeVisible();

    // 6. Cuadernos de Estudio (Materias)
    await expect(page.locator("text=Tus Cuadernos de Estudio").first()).toBeVisible();
  });

  // =========================================================================
  // QA TEST 2: Horario Híbrido Semanal (Clases + Hábitos + Estudio Externo)
  // =========================================================================
  test("QA 2 - Horario Híbrido: Vista Semanal, Modal con 3 Pestañas y Toggle Domingo", async ({
    page,
  }) => {
    await page.goto("/schedule");

    // 1. Título Horario en main
    await expect(page.locator("main h1")).toContainText("Horario");

    // 2. Selector de días / columnas
    await expect(page.locator("text=Lunes").first()).toBeVisible();
    await expect(page.locator("text=Viernes").first()).toBeVisible();

    // 3. Toggle de Domingo
    const sundayBtn = page.getByRole("button", { name: /\+ Ver Domingo|Ocultar Domingo/i });
    await expect(sundayBtn).toBeVisible();

    // 4. Botón para agregar bloque
    const addBtn = page.getByRole("button", { name: /Agregar Bloque/i });
    await expect(addBtn).toBeVisible();

    // 5. Abrir modal y verificar las 3 pestañas híbridas
    await addBtn.click();
    await expect(page.locator("text=Nueva Actividad en el Horario")).toBeVisible();
    await expect(page.getByRole("button", { name: /Clase U/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Hábito/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Externo/i })).toBeVisible();

    // Cerrar modal
    await page.getByRole("button", { name: "Cancelar" }).click();
  });

  // =========================================================================
  // QA TEST 3: Mis Materias y Detalle con Pestañas
  // =========================================================================
  test("QA 3 - Mis Materias: Cuadernos de Colores y Pestañas de Materia", async ({
    page,
  }) => {
    await page.goto("/subjects");

    // 1. Título en main
    await expect(page.locator("main h1")).toContainText("Mis Materias");

    // 2. Tarjetas de materias
    await expect(page.locator("text=Cálculo I").first()).toBeVisible();

    // 3. Entrar a Cálculo I
    await page.locator("text=Cálculo I").first().click();
    await page.waitForURL(/\/subjects\//);

    // 4. Banner con emoji y pestañas
    await expect(page.locator("main h1")).toContainText("Cálculo I");
    await expect(page.getByRole("button", { name: /Apuntes/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Parciales/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Notas/i })).toBeVisible();

    // 5. Probar cambio a Parciales y Entregas
    await page.getByRole("button", { name: /Parciales/i }).click();
    await expect(page.locator("text=Entregas y Parciales de Cálculo I")).toBeVisible();

    // 6. Probar cambio a Notas y Cortes
    await page.getByRole("button", { name: /Notas/i }).click();
    await expect(page.locator("text=Evaluaciones y Cortes")).toBeVisible();
  });

  // =========================================================================
  // QA TEST 4: El Cuaderno Adaptativo + Barra Apple Intelligence
  // =========================================================================
  test("QA 4 - Cuaderno Adaptativo: Barra Apple Intelligence y Métodos de Estudio", async ({
    page,
  }) => {
    await page.goto("/subjects");
    await page.locator("text=Cálculo I").first().click();
    await page.waitForURL(/\/subjects\//);

    // 1. Abrir apunte a página completa usando el botón "Abrir apunte"
    const firstNoteLink = page.getByRole("link", { name: /Abrir apunte/i }).first();
    await firstNoteLink.click();
    await page.waitForURL(/\/notes\//);

    // 2. Barra de Apple Intelligence
    await expect(page.locator("text=Apple Intelligence").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Estructurar Cornell/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Evaluar Feynman/i })).toBeVisible();

    // 3. Selector de Métodos de Estudio (Segmented Control)
    await expect(page.locator(".segmented-control button", { hasText: "Cornell" })).toBeVisible();
    await expect(page.locator(".segmented-control button", { hasText: "Feynman" })).toBeVisible();
    await expect(page.locator(".segmented-control button", { hasText: "Libre" })).toBeVisible();

    // 4. Probar cambio a Método Feynman
    await page.locator(".segmented-control button", { hasText: "Feynman" }).click();
    await expect(page.locator("text=Explícaselo a alguien de 12 años")).toBeVisible();
  });

  // =========================================================================
  // QA TEST 5: Calculadora "¿Cuánto necesito para pasar?"
  // =========================================================================
  test("QA 5 - Calculadora de Promedio: Promedio Ponderado y Mensaje de Salvación", async ({
    page,
  }) => {
    await page.goto("/grades");

    // 1. Título en main
    await expect(page.locator("main h1")).toContainText("¿Cuánto necesito para pasar?");

    // 2. Verificar tarjeta de Cálculo I
    await expect(page.locator("text=Cálculo I").first()).toBeVisible();

    // 3. Tarjeta de Promedio Acumulado / Nota para aprobar
    await expect(page.locator("text=acumulado").first()).toBeVisible();
  });

  // =========================================================================
  // QA TEST 6: Copiloto Flotante Gemini AI (Cmd+J) y Configuración
  // =========================================================================
  test("QA 6 - Copiloto Gemini AI: Drawer Flotante y Accesos de IA", async ({
    page,
  }) => {
    await page.goto("/");

    // 1. Abrir Copiloto desde el botón del Sidebar
    const copilotBtn = page.getByRole("button", { name: /Copiloto Gemini/i }).first();
    await expect(copilotBtn).toBeVisible();
    await copilotBtn.click();

    // 2. Verificar que se abrió el Copiloto Drawer
    await expect(page.locator("h3:has-text('Copiloto Gemini')")).toBeVisible();
    await expect(page.locator("text=Conoce tus materias, horario y hábitos")).toBeVisible();

    // 3. Cerrar Copiloto
    await page.keyboard.press("Escape");
  });
});
