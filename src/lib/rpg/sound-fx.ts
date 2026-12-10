"use client";

export const RPG_SOUND_MUTE_KEY = "misapuntesu_rpg_muted";

export type RpgSoundKind =
  | "hit"
  | "crit"
  | "miss"
  | "coin"
  | "chest"
  | "levelup"
  | "click";

let sharedAudioCtx: AudioContext | null = null;

export function isRpgSoundMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(RPG_SOUND_MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setRpgSoundMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RPG_SOUND_MUTE_KEY, muted ? "1" : "0");
  } catch {
    // ignore
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === "suspended") {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType = "triangle",
  gainPeak = 0.08
) {
  const start = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.001, start);
  gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, start + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + durationSec + 0.02);
}

export function playRpgSound(kind: RpgSoundKind): void {
  if (isRpgSoundMuted()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    switch (kind) {
      case "click":
        playTone(ctx, 540, 0, 0.06, "sine", 0.04);
        break;
      case "hit":
        playTone(ctx, 392, 0, 0.09, "triangle", 0.07);
        playTone(ctx, 523.25, 0.07, 0.14, "triangle", 0.08);
        break;
      case "crit":
        playTone(ctx, 523.25, 0, 0.08, "sawtooth", 0.06);
        playTone(ctx, 659.25, 0.06, 0.09, "triangle", 0.08);
        playTone(ctx, 987.77, 0.12, 0.22, "triangle", 0.09);
        break;
      case "miss":
        playTone(ctx, 293.66, 0, 0.12, "sine", 0.06);
        playTone(ctx, 220, 0.1, 0.18, "sine", 0.05);
        break;
      case "coin":
        playTone(ctx, 987.77, 0, 0.07, "sine", 0.06);
        playTone(ctx, 1318.51, 0.06, 0.15, "sine", 0.07);
        break;
      case "chest":
        playTone(ctx, 440, 0, 0.09, "triangle", 0.07);
        playTone(ctx, 554.37, 0.08, 0.09, "triangle", 0.07);
        playTone(ctx, 659.25, 0.16, 0.1, "triangle", 0.08);
        playTone(ctx, 880, 0.24, 0.28, "triangle", 0.09);
        break;
      case "levelup":
        playTone(ctx, 523.25, 0, 0.1, "triangle", 0.08);
        playTone(ctx, 659.25, 0.09, 0.1, "triangle", 0.08);
        playTone(ctx, 783.99, 0.18, 0.1, "triangle", 0.08);
        playTone(ctx, 1046.5, 0.27, 0.35, "triangle", 0.1);
        break;
    }
  } catch {
    // Nunca romper el flujo si el navegador restringe audio
  }
}
