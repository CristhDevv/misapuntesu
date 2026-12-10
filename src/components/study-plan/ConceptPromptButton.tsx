"use client";

import { useState } from "react";
import { Check, Copy, Eye, EyeOff } from "lucide-react";
import { buildConceptTutorPrompt } from "@/lib/study-plan";

interface ConceptPromptButtonProps {
  conceptTitle: string;
  topicTitle?: string;
  subjectName?: string;
  taskContext?: string;
  customPrompt?: string;
  testId?: string;
}

export function ConceptPromptButton({
  conceptTitle,
  topicTitle,
  subjectName,
  taskContext,
  customPrompt,
  testId,
}: ConceptPromptButtonProps) {
  const [copied, setCopied] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const promptText = buildConceptTutorPrompt({
    conceptTitle,
    topicTitle,
    subjectName,
    taskContext,
    customPrompt,
  });

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(promptText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setShowPreview(true);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCopy}
          data-testid={testId}
          className={`min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 border transition-colors ${
            copied
              ? "bg-emerald-600 text-white border-emerald-600"
              : "bg-[#007AFF]/10 text-[#007AFF] border-[#007AFF]/20 hover:bg-[#007AFF]/15"
          }`}
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>¡Prompt copiado! Pégalo en tu IA</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 shrink-0" />
              <span>Copiar prompt para tu IA</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowPreview((prev) => !prev)}
          className="min-h-[36px] px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-[#6E6E73] hover:text-[#1C1C1E] hover:bg-[#F2F2F7] inline-flex items-center gap-1 transition-colors"
        >
          {showPreview ? (
            <>
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
              <span>Ocultar prompt</span>
            </>
          ) : (
            <>
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span>Ver prompt</span>
            </>
          )}
        </button>
      </div>

      {showPreview && (
        <pre className="whitespace-pre-wrap select-all text-[11px] leading-relaxed bg-[#F2F2F7] text-[#1C1C1E] p-3 rounded-xl border border-black/5 font-sans">
          {promptText}
        </pre>
      )}
    </div>
  );
}
