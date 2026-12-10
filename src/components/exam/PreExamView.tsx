"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarClock,
  Film,
  Play,
  AlertOctagon,
  Brain,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Sparkles,
  ChevronRight,
} from "lucide-react";
import {
  formatClipRange,
  type SessionVideoClipViewItem,
} from "@/lib/session-clips";
import { parseDoseQuickQuiz } from "@/lib/daily-dose";
import { SessionClipPlayerModal } from "@/components/sessions/SessionClipPlayerModal";

export interface PreExamErrorLogItem {
  id: string;
  conceptLabel: string | null;
  whatIAnswered: string;
  correctAnswer: string;
  whyWrong: string;
  createdAtIso: string;
}

export interface WeakConceptItem {
  id: string;
  topicId: string;
  topicTitle: string;
  conceptId: string;
  title: string;
  plainExplanation: string;
  everydayExample: string;
  quickQuizJson: string | null;
  tier: "LOCKED" | "BRONZE";
  masteryStage: number;
}

interface PreExamViewProps {
  subject: {
    id: string;
    name: string;
    emoji: string;
    color: string;
  };
  upcomingExam: {
    id: string;
    title: string;
    daysRemaining: number;
    dueDateIso: string;
  } | null;
  clips: SessionVideoClipViewItem[];
  errorLogs: PreExamErrorLogItem[];
  weakConcepts: WeakConceptItem[];
}

export function PreExamView({
  subject,
  upcomingExam,
  clips,
  errorLogs,
  weakConcepts,
}: PreExamViewProps) {
  const [activeClip, setActiveClip] = useState<SessionVideoClipViewItem | null>(null);

  // Mini-Simulacro Rápido sobre hasta 5 conceptos débiles
  const quizQuestions = useMemo(() => {
    return weakConcepts.slice(0, 5).map((concept) => ({
      concept,
      quiz: parseDoseQuickQuiz(concept.quickQuizJson, {
        title: concept.title,
        plainExplanation: concept.plainExplanation,
        everydayExample: concept.everydayExample,
      }),
    }));
  }, [weakConcepts]);

  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [correctTotal, setCorrectTotal] = useState(0);
  const [quizFinished, setQuizFinished] = useState(false);

  const currentQuestion = quizQuestions[quizIndex] ?? null;
  const hasAnswered = selectedOptionId !== null;
  const isCorrect =
    hasAnswered && currentQuestion
      ? selectedOptionId === currentQuestion.quiz.correctOptionId
      : false;

  const handleSelectOption = (optionId: string) => {
    if (hasAnswered || !currentQuestion) return;
    setSelectedOptionId(optionId);
    if (optionId === currentQuestion.quiz.correctOptionId) {
      setCorrectTotal((prev) => prev + 1);
    }
  };

  const handleNextQuestion = () => {
    if (quizIndex + 1 >= quizQuestions.length) {
      setQuizFinished(true);
    } else {
      setQuizIndex((prev) => prev + 1);
      setSelectedOptionId(null);
    }
  };

  const handleRestartQuiz = () => {
    setQuizIndex(0);
    setSelectedOptionId(null);
    setCorrectTotal(0);
    setQuizFinished(false);
  };

  return (
    <div
      data-testid="pre-exam-view"
      className="space-y-6 sm:space-y-8 animate-in fade-in duration-200"
    >
      {/* 1. Cabecera Modo Pre-Parcial */}
      <div
        className="apple-card p-5 sm:p-6 rounded-3xl border border-black/5 space-y-4 relative overflow-hidden"
        style={{
          background: `linear-gradient(135deg, ${subject.color}12 0%, #FFFFFF 100%)`,
        }}
      >
        <div
          className="absolute top-0 left-0 right-0 h-1.5"
          style={{ backgroundColor: subject.color }}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <Link
            href={`/subjects/${subject.id}`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#007AFF] hover:underline min-h-[44px] px-1"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Volver a {subject.name}</span>
          </Link>

          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-[#1C1C1E] text-white">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>Modo Pre-Parcial</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-3xl sm:text-4xl p-2.5 rounded-2xl bg-white shadow-2xs border border-black/5 shrink-0">
              {subject.emoji}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider">
                Repaso Enfocado de Parcial
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1C1C1E] truncate">
                {subject.name}
              </h1>
            </div>
          </div>

          {upcomingExam && (
            <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900">
              <CalendarClock className="w-4 h-4 text-amber-600 shrink-0" />
              <div className="text-xs">
                <span className="font-bold block">{upcomingExam.title}</span>
                <span className="text-amber-700 font-medium">
                  {upcomingExam.daysRemaining === 0
                    ? "¡Es hoy!"
                    : upcomingExam.daysRemaining === 1
                    ? "Mañana (1 día)"
                    : `En ${upcomingExam.daysRemaining} días`}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2. Clips de video del profe */}
      <section className="apple-card p-5 sm:p-6 rounded-3xl border border-black/5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Film className="w-5 h-5 text-[#007AFF]" />
            <h2 className="text-base sm:text-lg font-bold text-[#1C1C1E]">
              Clips de video del profe
            </h2>
          </div>
          <span className="text-xs font-semibold text-[#8E8E93]">
            {clips.length} {clips.length === 1 ? "clip" : "clips"}
          </span>
        </div>

        {clips.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#F2F2F7]/70 text-center text-xs text-[#8E8E93]">
            Aún no hay clips de video registrados para esta materia.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {clips.map((clip) => (
              <div
                key={clip.id}
                className="p-4 rounded-2xl bg-[#F2F2F7]/70 border border-black/5 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white text-[#007AFF] border border-black/5">
                      {formatClipRange(clip.startSeconds, clip.endSeconds)}
                    </span>
                    {clip.topicTitle && (
                      <span className="text-[11px] text-[#8E8E93] truncate max-w-[160px]">
                        {clip.topicTitle}
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-bold text-[#1C1C1E] leading-snug">
                    {clip.title}
                  </h3>
                  {clip.summary && (
                    <p className="text-xs text-[#8E8E93] line-clamp-2">
                      {clip.summary}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setActiveClip(clip)}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-blue-600 transition-colors active:scale-[0.98]"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Reproducir clip</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Tus Errores Registrados en esta materia */}
      <section className="apple-card p-5 sm:p-6 rounded-3xl border border-black/5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertOctagon className="w-5 h-5 text-red-500" />
            <h2 className="text-base sm:text-lg font-bold text-[#1C1C1E]">
              Tus Errores Registrados en esta materia
            </h2>
          </div>
          <span className="text-xs font-semibold text-[#8E8E93]">
            {errorLogs.length} {errorLogs.length === 1 ? "error" : "errores"}
          </span>
        </div>

        {errorLogs.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#F2F2F7]/70 text-center text-xs text-[#8E8E93]">
            No tienes errores registrados en esta materia. ¡Excelente señal!
          </div>
        ) : (
          <div className="space-y-3">
            {errorLogs.map((err) => (
              <div
                key={err.id}
                className="p-4 rounded-2xl bg-white border border-black/5 space-y-2.5 shadow-2xs"
              >
                {err.conceptLabel && (
                  <span className="inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
                    {err.conceptLabel}
                  </span>
                )}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-red-50/70 border border-red-100">
                    <span className="text-[11px] font-bold text-red-700 uppercase block mb-0.5">
                      Lo que respondí
                    </span>
                    <p className="text-[#1C1C1E]">{err.whatIAnswered}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-100">
                    <span className="text-[11px] font-bold text-emerald-700 uppercase block mb-0.5">
                      Respuesta correcta
                    </span>
                    <p className="text-[#1C1C1E]">{err.correctAnswer}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-100">
                    <span className="text-[11px] font-bold text-amber-800 uppercase block mb-0.5">
                      Por qué fallé
                    </span>
                    <p className="text-[#1C1C1E]">{err.whyWrong}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Conceptos débiles por reforzar + Mini-Simulacro Rápido */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Lista de conceptos débiles */}
        <div className="apple-card p-5 sm:p-6 rounded-3xl border border-black/5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Brain className="w-5 h-5 text-amber-600" />
              <h2 className="text-base sm:text-lg font-bold text-[#1C1C1E]">
                Conceptos débiles por reforzar
              </h2>
            </div>
            <span className="text-xs font-semibold text-[#8E8E93]">
              {weakConcepts.length} pendientes
            </span>
          </div>

          {weakConcepts.length === 0 ? (
            <div className="p-6 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-center text-xs text-emerald-800 font-medium">
              ¡No tienes conceptos débiles pendientes! Todos tus conceptos están en nivel Plata u Oro.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {weakConcepts.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-2xl bg-[#F2F2F7]/70 border border-black/5 space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#1C1C1E]">
                      {item.title}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        item.tier === "LOCKED"
                          ? "bg-slate-200 text-slate-700"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {item.tier === "LOCKED" ? "Sin repasar" : "Bronce"}
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-[#007AFF]">
                    {item.topicTitle}
                  </p>
                  <p className="text-xs text-[#3A3A3C] leading-relaxed">
                    {item.plainExplanation}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Mini-Simulacro Rápido */}
        <div className="apple-card p-5 sm:p-6 rounded-3xl border border-black/5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#5856D6]" />
              <h2 className="text-base sm:text-lg font-bold text-[#1C1C1E]">
                Mini-Simulacro Rápido
              </h2>
            </div>
            {quizQuestions.length > 0 && !quizFinished && (
              <span className="text-xs font-bold text-[#5856D6] bg-[#5856D6]/10 px-2.5 py-1 rounded-full">
                Pregunta {quizIndex + 1} de {quizQuestions.length}
              </span>
            )}
          </div>

          {quizQuestions.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#F2F2F7]/70 text-center text-xs text-[#8E8E93]">
              Agrega temas de estudio con conceptos débiles para activar el mini-simulacro rápido.
            </div>
          ) : quizFinished ? (
            <div className="p-6 rounded-2xl bg-[#F2F2F7]/70 border border-black/5 text-center space-y-4">
              <div className="text-3xl font-bold text-[#1C1C1E]">
                {correctTotal} / {quizQuestions.length}
              </div>
              <p className="text-xs sm:text-sm text-[#3A3A3C]">
                {correctTotal === quizQuestions.length
                  ? "¡Perfecto! Dominaste los conceptos clave de este repaso."
                  : "Buen repaso. Revisa los conceptos en los que dudaste antes del parcial."}
              </p>
              <button
                type="button"
                onClick={handleRestartQuiz}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-blue-600 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Reintentar simulacro</span>
              </button>
            </div>
          ) : currentQuestion ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-[#F2F2F7]/70 border border-black/5">
                <p className="text-[11px] font-semibold text-[#8E8E93] uppercase mb-1">
                  {currentQuestion.concept.title}
                </p>
                <p className="text-sm font-bold text-[#1C1C1E] leading-snug">
                  {currentQuestion.quiz.prompt}
                </p>
              </div>

              <div className="space-y-2">
                {currentQuestion.quiz.options.map((opt) => {
                  const isThisSelected = selectedOptionId === opt.id;
                  const isThisCorrect =
                    opt.id === currentQuestion.quiz.correctOptionId;

                  let btnStyle =
                    "bg-white border-black/10 text-[#1C1C1E] hover:bg-[#F2F2F7]";
                  if (hasAnswered) {
                    if (isThisCorrect) {
                      btnStyle =
                        "bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold";
                    } else if (isThisSelected) {
                      btnStyle =
                        "bg-red-50 border-red-300 text-red-900 font-semibold";
                    } else {
                      btnStyle = "bg-white/60 border-black/5 text-[#8E8E93]";
                    }
                  }

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={hasAnswered}
                      onClick={() => handleSelectOption(opt.id)}
                      className={`w-full min-h-[44px] text-left px-4 py-3 rounded-2xl border text-xs sm:text-sm transition-all flex items-center justify-between gap-3 ${btnStyle}`}
                    >
                      <span>{opt.text}</span>
                      {hasAnswered && isThisCorrect && (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      )}
                      {hasAnswered && isThisSelected && !isThisCorrect && (
                        <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>

              {hasAnswered && (
                <div className="space-y-3">
                  <div
                    className={`p-3.5 rounded-2xl border text-xs ${
                      isCorrect
                        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                        : "bg-amber-50 border-amber-200 text-amber-900"
                    }`}
                  >
                    <span className="font-bold block mb-0.5">
                      {isCorrect ? "¡Correcto!" : "Para tener en cuenta:"}
                    </span>
                    <p>{currentQuestion.quiz.explanation}</p>
                  </div>

                  <button
                    type="button"
                    onClick={handleNextQuestion}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold hover:bg-blue-600 transition-colors"
                  >
                    <span>
                      {quizIndex + 1 >= quizQuestions.length
                        ? "Ver resultado"
                        : "Siguiente pregunta"}
                    </span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </section>

      <SessionClipPlayerModal
        clip={activeClip}
        isOpen={Boolean(activeClip)}
        onClose={() => setActiveClip(null)}
        showSessionLink={true}
      />
    </div>
  );
}
