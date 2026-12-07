"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  RefreshCw,
  Trash2,
  Volume2,
  WifiOff,
} from "lucide-react";
import { OFFLINE_STATE_EVENT, type StudyItemRecord, type StudyPackRecord } from "@/lib/offline/db";
import { formatBytesHuman } from "@/lib/offline/pack-estimator";
import {
  getOfflineStudyItemsByKind,
  listOfflineStudyPacks,
  removeOfflineStudyPack,
  type OfflinePackPayload,
} from "@/lib/offline/pack-manager";
import { OfflineStatusBadge } from "@/components/offline/OfflineStatusBadge";
import { useOfflineStatus } from "@/hooks/useOfflineStatus";

type CachedTaskItem = OfflinePackPayload["tasks"][number];
type CachedSessionItem = OfflinePackPayload["sessions"][number];
type CachedTopicItem = OfflinePackPayload["topics"][number];

export default function OfflineStudyPage() {
  const { mounted, isOnline, syncNow } = useOfflineStatus();
  const [packs, setPacks] = useState<StudyPackRecord[]>([]);
  const [tasks, setTasks] = useState<Array<StudyItemRecord<CachedTaskItem>>>([]);
  const [sessions, setSessions] = useState<Array<StudyItemRecord<CachedSessionItem>>>([]);
  const [topics, setTopics] = useState<Array<StudyItemRecord<CachedTopicItem>>>([]);
  const [loading, setLoading] = useState(true);
  const [expandedPackKey, setExpandedPackKey] = useState<string | null>(null);

  const loadOfflineData = useCallback(async () => {
    try {
      const [loadedPacks, loadedTasks, loadedSessions, loadedTopics] = await Promise.all([
        listOfflineStudyPacks(),
        getOfflineStudyItemsByKind<CachedTaskItem>("task_mission"),
        getOfflineStudyItemsByKind<CachedSessionItem>("session_breakdown"),
        getOfflineStudyItemsByKind<CachedTopicItem>("study_topic"),
      ]);
      setPacks(loadedPacks);
      setTasks(loadedTasks);
      setSessions(loadedSessions);
      setTopics(loadedTopics);
      if (loadedPacks.length > 0) {
        setExpandedPackKey((prev) => prev ?? loadedPacks[0].packKey);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOfflineData();

    const handleStateChange = () => {
      loadOfflineData();
    };
    window.addEventListener(OFFLINE_STATE_EVENT, handleStateChange);
    return () => {
      window.removeEventListener(OFFLINE_STATE_EVENT, handleStateChange);
    };
  }, [loadOfflineData]);

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-[#1C1C1E] pb-24">
      <header className="sticky top-0 z-30 glass-nav border-b border-black/5 px-4 py-3">
        <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-amber-50 border border-amber-200/80 flex items-center justify-center shrink-0">
              <WifiOff className="w-4 h-4 text-[#B25E00]" />
            </span>
            <div className="min-w-0">
              <h1 className="text-base font-bold leading-tight truncate">
                Estudio sin conexión
              </h1>
              <p className="text-[11px] text-[#636366] truncate">
                Paquetes guardados en tu dispositivo
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <OfflineStatusBadge />
            {mounted && isOnline ? (
              <Link
                href="/"
                onClick={() => {
                  syncNow().catch(() => {});
                }}
                className="min-h-[40px] px-3.5 py-1.5 rounded-full bg-[#007AFF] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Volver a Hoy</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[40px] px-3.5 py-1.5 rounded-full bg-white border border-black/10 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reintentar conexión</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-5 space-y-5">
        {!mounted || loading ? (
          <div className="apple-card p-6 text-center text-xs text-[#636366]">
            Cargando tus paquetes descargados...
          </div>
        ) : packs.length === 0 ? (
          <div className="apple-card p-6 text-center space-y-3">
            <BookOpen className="w-8 h-8 mx-auto text-[#8E8E93]" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-[#1C1C1E]">
                Aún no tienes materias descargadas
              </h2>
              <p className="text-xs text-[#636366] max-w-md mx-auto">
                Cuando tengas conexión, entra a cualquier materia o unidad semanal y toca
                «Descargar para estudiar sin conexión» para tener tus apuntes, micro-checks y
                audio-cápsulas disponibles aquí.
              </p>
            </div>
            <div className="pt-1">
              <Link
                href="/subjects"
                className="min-h-[44px] px-4 py-2 rounded-2xl bg-[#007AFF] text-white text-xs font-semibold inline-flex items-center gap-2"
              >
                <span>Ir a Materias</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {packs.map((pack) => {
              const isExpanded = expandedPackKey === pack.packKey;
              const packTopics = topics.filter((t) => t.packKey === pack.packKey);
              const packSessions = sessions.filter((s) => s.packKey === pack.packKey);
              const packTasks = tasks.filter((t) => t.packKey === pack.packKey);

              return (
                <section
                  key={pack.packKey}
                  className="apple-card border border-black/5 overflow-hidden"
                >
                  <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedPackKey(isExpanded ? null : pack.packKey)
                      }
                      className="flex-1 min-w-0 text-left flex items-center justify-between gap-2 min-h-[44px]"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-sm font-bold text-[#1C1C1E] truncate">
                            {pack.title}
                          </h2>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{pack.textOnly ? "Solo texto" : "Completo"}</span>
                          </span>
                        </div>
                        <p className="text-[11px] text-[#636366] mt-0.5 flex flex-wrap items-center gap-2">
                          <span>{formatBytesHuman(pack.estimatedBytes)}</span>
                          <span>·</span>
                          <span>{packTopics.length} temas</span>
                          <span>·</span>
                          <span>{packSessions.length} clases</span>
                          <span>·</span>
                          <span>{packTasks.length} entregas</span>
                          {pack.audioIds.length > 0 && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                <Volume2 className="w-3 h-3" />
                                {pack.audioIds.length} audios
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-[#8E8E93] shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#8E8E93] shrink-0" />
                      )}
                    </button>

                    <div className="flex items-center gap-2">
                      <Link
                        href={`/subjects/${pack.subjectId}`}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#EFF6FF] text-[#007AFF] text-xs font-semibold inline-flex items-center"
                      >
                        Abrir materia
                      </Link>
                      <button
                        type="button"
                        onClick={() => removeOfflineStudyPack(pack.packKey)}
                        aria-label={`Liberar espacio de ${pack.title}`}
                        className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-black/10 text-[#636366] hover:text-[#D70015] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Liberar</span>
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="px-4 pb-4 pt-2 border-t border-black/5 space-y-4">
                      {packTasks.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-[#636366]">
                            Entregas y Parciales
                          </h3>
                          <div className="grid gap-2">
                            {packTasks.map(({ payload: task }) => (
                              <div
                                key={task.id}
                                className="p-3 rounded-xl bg-[#F2F2F7] space-y-1.5"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-[#1C1C1E]">
                                    {task.title}
                                  </p>
                                  <span className="text-[11px] font-medium text-[#636366]">
                                    {task.type} · {task.dueTime}
                                  </span>
                                </div>
                                {task.description && (
                                  <p className="text-xs text-[#3A3A3C] whitespace-pre-line">
                                    {task.description}
                                  </p>
                                )}
                                {task.survivalBlocks.length > 0 && (
                                  <div className="pt-1 space-y-1">
                                    <p className="text-[11px] font-semibold text-[#007AFF]">
                                      Bloques de supervivencia ({task.survivalBlocks.length})
                                    </p>
                                    {task.survivalBlocks.map((block) => (
                                      <div
                                        key={block.id}
                                        className="p-2 rounded-lg bg-white border border-black/5 text-[11px]"
                                      >
                                        <span className="font-semibold text-[#1C1C1E]">
                                          {block.title}
                                        </span>{" "}
                                        <span className="text-[#636366]">
                                          · {block.minutes} min (
                                          {block.mode === "OFFLINE_PAPEL"
                                            ? "En papel"
                                            : "Con PC"}
                                          )
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {packSessions.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-[#636366]">
                            Clases y Micro-checks
                          </h3>
                          <div className="grid gap-2">
                            {packSessions.map(({ payload: session }) => (
                              <div
                                key={session.id}
                                className="p-3 rounded-xl bg-[#F2F2F7] space-y-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-[#1C1C1E]">
                                    {session.title}
                                  </p>
                                  <span className="text-[11px] text-[#636366] inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3" />
                                    {Math.max(1, Math.round(session.durationSeconds / 60))} min
                                  </span>
                                </div>

                                {session.subtopics.map((sub) => (
                                  <div
                                    key={sub.id}
                                    className="p-2.5 rounded-xl bg-white border border-black/5 space-y-1"
                                  >
                                    <p className="text-xs font-semibold text-[#1C1C1E]">
                                      {sub.title}
                                    </p>
                                    {sub.plainSummary && (
                                      <p className="text-[11px] text-[#3A3A3C]">
                                        {sub.plainSummary}
                                      </p>
                                    )}
                                    {sub.microChecks.length > 0 && (
                                      <p className="text-[11px] font-semibold text-[#007AFF]">
                                        {sub.microChecks.length} preguntas rápidas guardadas
                                      </p>
                                    )}
                                  </div>
                                ))}

                                {session.audioCapsules.length > 0 && (
                                  <div className="space-y-1.5">
                                    {session.audioCapsules.map((audio) => (
                                      <div
                                        key={audio.id}
                                        className="p-2.5 rounded-xl bg-white border border-black/5 space-y-1.5"
                                      >
                                        <p className="text-xs font-semibold text-[#1C1C1E]">
                                          🎧 {audio.title}
                                        </p>
                                        <audio
                                          controls
                                          preload="metadata"
                                          src={audio.streamUrl}
                                          className="w-full h-9"
                                        />
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {packTopics.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-[#636366]">
                            Temario guardado
                          </h3>
                          <div className="grid gap-1.5">
                            {packTopics.map(({ payload: topic }) => (
                              <div
                                key={topic.id}
                                className="p-2.5 rounded-xl bg-[#F2F2F7] flex flex-wrap items-center justify-between gap-2"
                              >
                                <span className="text-xs font-semibold text-[#1C1C1E]">
                                  {topic.title}
                                </span>
                                <span className="text-[11px] text-[#636366]">
                                  {topic.unitLabel}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
