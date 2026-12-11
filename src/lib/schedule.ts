const DAY_NAMES_ES = [
  "",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
  "Domingo",
] as const;

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = (hhmm || "00:00").split(":").map((n) => Number(n) || 0);
  return Math.max(0, Math.min(23, h)) * 60 + Math.max(0, Math.min(59, m));
}

export function getBogotaNowParts(now: Date = new Date()): {
  dateIso: string;
  dayOfWeek: number;
  currentTime: string;
  totalMinutes: number;
} {
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const timeParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Bogota",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const weekdayShort = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Bogota",
    weekday: "short",
  }).format(now);

  const weekdayMap: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };

  const year = dateParts.find((p) => p.type === "year")?.value || "2026";
  const month = dateParts.find((p) => p.type === "month")?.value || "01";
  const day = dateParts.find((p) => p.type === "day")?.value || "01";
  const hourStr = timeParts.find((p) => p.type === "hour")?.value || "00";
  const minStr = timeParts.find((p) => p.type === "minute")?.value || "00";
  const safeHour = hourStr === "24" ? "00" : hourStr;
  const currentTime = `${safeHour}:${minStr}`;

  return {
    dateIso: `${year}-${month}-${day}`,
    dayOfWeek: weekdayMap[weekdayShort] ?? 1,
    currentTime,
    totalMinutes: parseTimeToMinutes(currentTime),
  };
}

export function formatTimeUntilClass(
  minutesUntilStart: number,
  isHappeningNow: boolean
): string {
  if (isHappeningNow) return "En curso ahora";
  const safe = Math.max(1, Math.round(minutesUntilStart));
  if (safe < 60) return `en ${safe} min`;
  if (safe < 1440) {
    const h = Math.floor(safe / 60);
    const m = safe % 60;
    return m > 0 ? `en ${h} h ${m} min` : `en ${h} h`;
  }
  const d = Math.floor(safe / 1440);
  const h = Math.floor((safe % 1440) / 60);
  return h > 0 ? `en ${d} d ${h} h` : `en ${d} d`;
}

export function getEnterClassButtonLabel(title: string | null | undefined): string {
  const clean = (title || "").toLowerCase();
  if (/asesor[ií]a/.test(clean)) {
    return "Entrar a asesoría";
  }
  return "Entrar a la clase";
}

export function getScheduleDayLabel(dayOfWeek: number, dayOffset: number): string {
  if (dayOffset === 0) return "Hoy";
  if (dayOffset === 1) return "Mañana";
  return DAY_NAMES_ES[dayOfWeek] || "Próximo día";
}

export function pickUpcomingScheduleBlock<
  T extends { dayOfWeek: number; startTime: string; endTime: string }
>(
  blocks: T[],
  now: Date = new Date()
): {
  block: T | null;
  isHappeningNow: boolean;
  dayOffset: number;
  dayLabel: string;
  minutesUntilStart: number;
  countdownLabel: string;
} {
  if (blocks.length === 0) {
    return {
      block: null,
      isHappeningNow: false,
      dayOffset: 0,
      dayLabel: "Hoy",
      minutesUntilStart: 0,
      countdownLabel: "",
    };
  }

  const bogota = getBogotaNowParts(now);
  const sorted = [...blocks].sort((a, b) => {
    if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
    return a.startTime.localeCompare(b.startTime);
  });

  // 1. Revisar hoy (dayOffset = 0): en curso primero, luego siguiente de hoy
  const todayBlocks = sorted.filter((b) => b.dayOfWeek === bogota.dayOfWeek);
  const runningNow = todayBlocks.find(
    (b) => b.startTime <= bogota.currentTime && b.endTime >= bogota.currentTime
  );
  if (runningNow) {
    return {
      block: runningNow,
      isHappeningNow: true,
      dayOffset: 0,
      dayLabel: "Hoy",
      minutesUntilStart: 0,
      countdownLabel: "En curso ahora",
    };
  }

  const nextToday = todayBlocks.find((b) => b.startTime > bogota.currentTime);
  if (nextToday) {
    const mins = Math.max(
      1,
      parseTimeToMinutes(nextToday.startTime) - bogota.totalMinutes
    );
    return {
      block: nextToday,
      isHappeningNow: false,
      dayOffset: 0,
      dayLabel: "Hoy",
      minutesUntilStart: mins,
      countdownLabel: formatTimeUntilClass(mins, false),
    };
  }

  // 2. Próximo día con clase (dayOffset = 1..7)
  for (let offset = 1; offset <= 7; offset += 1) {
    const candidateDay = ((bogota.dayOfWeek - 1 + offset) % 7) + 1;
    const dayBlocks = sorted.filter((b) => b.dayOfWeek === candidateDay);
    if (dayBlocks.length > 0) {
      const first = dayBlocks[0]!;
      const mins = Math.max(
        1,
        offset * 1440 + parseTimeToMinutes(first.startTime) - bogota.totalMinutes
      );
      return {
        block: first,
        isHappeningNow: false,
        dayOffset: offset,
        dayLabel: getScheduleDayLabel(candidateDay, offset),
        minutesUntilStart: mins,
        countdownLabel: formatTimeUntilClass(mins, false),
      };
    }
  }

  return {
    block: sorted[0]!,
    isHappeningNow: false,
    dayOffset: 0,
    dayLabel: getScheduleDayLabel(sorted[0]!.dayOfWeek, 0),
    minutesUntilStart: 0,
    countdownLabel: "",
  };
}
