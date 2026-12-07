export interface PackEstimatorAudioInput {
  id?: string;
  fileSizeBytes?: number | null;
  durationSeconds?: number | null;
}

export interface PackBreakdownInput {
  textBytes: number;
  audioCapsules: PackEstimatorAudioInput[];
  textOnly?: boolean;
  availableQuotaBytes?: number | null;
}

export interface PackBreakdownEstimate {
  textBytes: number;
  audioCount: number;
  fullAudioBytes: number;
  selectedAudioBytes: number;
  totalBytes: number;
  savedBytes: number;
  textOnly: boolean;
  formattedText: string;
  formattedAudio: string;
  formattedFullAudio: string;
  formattedTotal: string;
  formattedSaved: string;
  exceedsQuota: boolean;
  summaryLabel: string;
}

export function formatBytesHuman(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe === 0) return "0 KB";
  if (safe < 1024) return `${Math.round(safe)} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export function slugifyUnitLabel(unitLabel: string): string {
  return unitLabel
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function buildOfflinePackKey(
  subjectId: string,
  unitLabel?: string | null
): string {
  const cleanSubjectId = subjectId.trim();
  const cleanUnit = unitLabel?.trim();
  if (!cleanUnit) {
    return `subject:${cleanSubjectId}`;
  }
  const slug = slugifyUnitLabel(cleanUnit) || "general";
  return `week:${cleanSubjectId}:${slug}`;
}

export function estimatePackBreakdown(
  input: PackBreakdownInput
): PackBreakdownEstimate {
  const textBytes = Math.max(0, Math.round(Number(input.textBytes) || 0));
  const audioCapsules = Array.isArray(input.audioCapsules) ? input.audioCapsules : [];
  const textOnly = Boolean(input.textOnly);

  const fullAudioBytes = audioCapsules.reduce((sum, item) => {
    const rawSize = Number(item?.fileSizeBytes);
    if (Number.isFinite(rawSize) && rawSize > 0) {
      return sum + Math.round(rawSize);
    }
    const duration = Number(item?.durationSeconds);
    if (Number.isFinite(duration) && duration > 0) {
      // Estimación conservadora para Opus ~32 kbps (~4 KB/s)
      return sum + Math.round(duration * 4000);
    }
    return sum;
  }, 0);

  const selectedAudioBytes = textOnly ? 0 : fullAudioBytes;
  const totalBytes = textBytes + selectedAudioBytes;
  const savedBytes = textOnly ? fullAudioBytes : 0;

  const formattedText = formatBytesHuman(textBytes);
  const formattedAudio = formatBytesHuman(selectedAudioBytes);
  const formattedFullAudio = formatBytesHuman(fullAudioBytes);
  const formattedTotal = formatBytesHuman(totalBytes);
  const formattedSaved = formatBytesHuman(savedBytes);

  const available = input.availableQuotaBytes;
  const exceedsQuota =
    typeof available === "number" && Number.isFinite(available) && available >= 0
      ? totalBytes > available
      : false;

  const audioCount = audioCapsules.length;
  const audioNoun = audioCount === 1 ? "audio-cápsula" : "audio-cápsulas";

  const summaryLabel = textOnly
    ? audioCount > 0
      ? `Solo texto: ${formattedText} (ahorras ${formattedSaved} en audio)`
      : `Solo texto: ${formattedText}`
    : audioCount > 0
      ? `Textos y ejercicios: ${formattedText} · ${audioCount} ${audioNoun}: ${formattedAudio} · Total: ${formattedTotal}`
      : `Textos y ejercicios: ${formattedText} · Total: ${formattedTotal}`;

  return {
    textBytes,
    audioCount,
    fullAudioBytes,
    selectedAudioBytes,
    totalBytes,
    savedBytes,
    textOnly,
    formattedText,
    formattedAudio,
    formattedFullAudio,
    formattedTotal,
    formattedSaved,
    exceedsQuota,
    summaryLabel,
  };
}
