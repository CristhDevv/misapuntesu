"use client";

import { useEffect, useState } from "react";
import { Play, Pause, Square, Volume2, X } from "lucide-react";

interface ReaderTtsBarProps {
  isOpen: boolean;
  onClose: () => void;
  textToRead: string;
}

export function ReaderTtsBar({ isOpen, onClose, textToRead }: ReaderTtsBarProps) {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [rate, setRate] = useState(1);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState("");

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      const esVoices = list.filter((v) => v.lang.startsWith("es"));
      const finalVoices = esVoices.length > 0 ? esVoices : list;
      setVoices(finalVoices);
      if (!selectedVoiceURI && finalVoices[0]) {
        setSelectedVoiceURI(finalVoices[0].voiceURI);
      }
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.cancel();
    };
  }, [selectedVoiceURI]);

  if (!isOpen) return null;

  const supported = typeof window !== "undefined" && "speechSynthesis" in window;

  const handlePlay = () => {
    if (!supported) return;
    if (isPaused) {
      window.speechSynthesis.resume();
      setIsPaused(false);
      setIsSpeaking(true);
      return;
    }
    window.speechSynthesis.cancel();
    const clean = textToRead.trim().slice(0, 8000);
    if (!clean) return;
    const utter = new SpeechSynthesisUtterance(clean);
    utter.rate = rate;
    const voice = voices.find((v) => v.voiceURI === selectedVoiceURI);
    if (voice) utter.voice = voice;
    utter.onend = () => {
      setIsSpeaking(false);
      setIsPaused(false);
    };
    utter.onerror = () => {
      setIsSpeaking(false);
      setIsPaused(false);
    };
    window.speechSynthesis.speak(utter);
    setIsSpeaking(true);
    setIsPaused(false);
  };

  const handlePause = () => {
    if (!supported) return;
    window.speechSynthesis.pause();
    setIsPaused(true);
    setIsSpeaking(false);
  };

  const handleStop = () => {
    if (!supported) return;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
    setIsPaused(false);
  };

  return (
    <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 bg-white/95 backdrop-blur-xl border border-black/10 shadow-xl rounded-full px-4 py-2 flex items-center gap-3 text-[#1C1C1E]">
      <Volume2 className="w-4 h-4 text-[#007AFF] shrink-0" />
      {!supported ? (
        <span className="text-xs text-[#8E8E93]">
          Tu navegador no soporta lectura en voz alta.
        </span>
      ) : (
        <>
          {isSpeaking ? (
            <button
              type="button"
              onClick={handlePause}
              className="w-8 h-8 rounded-full bg-[#007AFF] text-white flex items-center justify-center"
              aria-label="Pausar"
            >
              <Pause className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handlePlay}
              className="w-8 h-8 rounded-full bg-[#007AFF] text-white flex items-center justify-center"
              aria-label="Reproducir"
            >
              <Play className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={handleStop}
            className="w-8 h-8 rounded-full bg-[#F2F2F7] text-[#3A3A3C] flex items-center justify-center"
            aria-label="Detener"
          >
            <Square className="w-3.5 h-3.5" />
          </button>

          <select
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
            className="bg-[#F2F2F7] rounded-xl px-2 py-1 text-xs font-semibold outline-none"
          >
            {[0.75, 1, 1.25, 1.5, 2].map((r) => (
              <option key={r} value={r}>
                {r}x
              </option>
            ))}
          </select>

          {voices.length > 0 && (
            <select
              value={selectedVoiceURI}
              onChange={(e) => setSelectedVoiceURI(e.target.value)}
              className="hidden sm:block max-w-[140px] bg-[#F2F2F7] rounded-xl px-2 py-1 text-xs outline-none truncate"
            >
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name}
                </option>
              ))}
            </select>
          )}
        </>
      )}
      <button
        type="button"
        onClick={() => {
          handleStop();
          onClose();
        }}
        className="p-1 rounded-full text-[#8E8E93] hover:bg-black/5"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
