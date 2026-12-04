"use client";

import { useState, useRef } from "react";
import {
  X,
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  Loader2,
  BookOpen,
  HardDrive,
  Cloud,
} from "lucide-react";
import {
  extractBookMetadata,
  detectBookFormat,
} from "@/lib/books/metadata-extractor";
import {
  saveBookFileToCache,
  SUPABASE_MAX_FILE_BYTES,
} from "@/lib/books/file-store";
import { createLibraryBookAction } from "@/server/actions";

interface SubjectOption {
  id: string;
  name: string;
  emoji: string;
  color: string;
}

interface ImportBookModalProps {
  isOpen: boolean;
  onClose: () => void;
  subjects: SubjectOption[];
  initialFiles?: File[];
  onImported: () => void;
}

interface ImportQueueItem {
  id: string;
  file: File;
  status: "pending" | "processing" | "done" | "error";
  stepLabel: string;
  storageMode?: "SUPABASE_CLOUD" | "LOCAL_INDEXEDDB";
  error?: string;
}

const ACCEPTED_EXTENSIONS =
  ".pdf,.epub,.mobi,.azw3,.fb2,.cbz,.docx,.md,.txt,.html,.htm";

function generateBookId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return "lib_" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  }
  return "lib_" + Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
}

export function ImportBookModal({
  isOpen,
  onClose,
  subjects,
  initialFiles,
  onImported,
}: ImportBookModalProps) {
  const [subjectId, setSubjectId] = useState<string>("");
  const [collectionName, setCollectionName] = useState<string>("");
  const [queue, setQueue] = useState<ImportQueueItem[]>(() =>
    (initialFiles || []).map((file, idx) => ({
      id: `q_${idx}_${file.name}`,
      file,
      status: "pending",
      stepLabel: "Listo para importar",
    }))
  );
  const [isImporting, setIsImporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const addFiles = (filesList: FileList | File[]) => {
    const incoming = Array.from(filesList).filter((f) => detectBookFormat(f.name) !== null);
    if (incoming.length === 0) return;
    setQueue((prev) => [
      ...prev,
      ...incoming.map((file, idx) => ({
        id: `q_${Date.now()}_${idx}_${file.name}`,
        file,
        status: "pending" as const,
        stepLabel: "Listo para importar",
      })),
    ]);
  };

  const updateItem = (id: string, patch: Partial<ImportQueueItem>) => {
    setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const handleStartImport = async () => {
    const pendingItems = queue.filter((i) => i.status === "pending" || i.status === "error");
    if (pendingItems.length === 0) return;

    setIsImporting(true);
    let anySuccess = false;

    for (const item of pendingItems) {
      try {
        updateItem(item.id, {
          status: "processing",
          stepLabel: "Extrayendo portada y metadatos...",
          error: undefined,
        });

        const meta = await extractBookMetadata(item.file);
        const bookId = generateBookId();

        updateItem(item.id, { stepLabel: "Guardando copia offline local..." });
        await saveBookFileToCache(
          bookId,
          item.file,
          item.file.name,
          item.file.type || "application/octet-stream"
        );

        let storageMode: "SUPABASE_CLOUD" | "LOCAL_INDEXEDDB" = "LOCAL_INDEXEDDB";
        let storagePath: string | null = null;

        if (item.file.size <= SUPABASE_MAX_FILE_BYTES) {
          try {
            updateItem(item.id, { stepLabel: "Subiendo a tu nube privada..." });
            const signRes = await fetch("/api/books/upload-url", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                bookId,
                fileName: item.file.name,
                contentType: item.file.type || "application/octet-stream",
              }),
            });

            if (signRes.ok) {
              const { signedUrl, storagePath: path } = (await signRes.json()) as {
                signedUrl: string;
                storagePath: string;
              };
              const uploadRes = await fetch(signedUrl, {
                method: "PUT",
                headers: {
                  "Content-Type": item.file.type || "application/octet-stream",
                  "x-upsert": "true",
                },
                body: item.file,
              });

              if (uploadRes.ok) {
                storageMode = "SUPABASE_CLOUD";
                storagePath = path;
              }
            }
          } catch {
            // Fallback silencioso a LOCAL_INDEXEDDB si hay problema de red
            storageMode = "LOCAL_INDEXEDDB";
            storagePath = null;
          }
        }

        updateItem(item.id, { stepLabel: "Registrando en biblioteca..." });
        const createRes = await createLibraryBookAction({
          id: bookId,
          title: meta.title,
          author: meta.author,
          format: meta.format,
          fileName: item.file.name,
          fileSizeBytes: item.file.size,
          fileHash: meta.fileHash,
          storagePath,
          storageMode,
          coverDataUrl: meta.coverDataUrl,
          subjectId: subjectId || null,
          collectionName: collectionName.trim() || null,
          totalPages: meta.totalPages,
        });

        if (!createRes.success) {
          throw new Error(createRes.error);
        }

        anySuccess = true;
        updateItem(item.id, {
          status: "done",
          storageMode,
          stepLabel:
            storageMode === "SUPABASE_CLOUD"
              ? "Sincronizado en nube y caché"
              : "Guardado localmente (IndexedDB)",
        });
      } catch (err: unknown) {
        updateItem(item.id, {
          status: "error",
          stepLabel: "Error al importar",
          error: (err as Error).message || "No se pudo importar este archivo",
        });
      }
    }

    setIsImporting(false);
    if (anySuccess) {
      onImported();
    }
  };

  const allDone =
    queue.length > 0 && queue.every((item) => item.status === "done");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-xs"
        onClick={() => !isImporting && onClose()}
      />
      <div className="relative z-10 w-full max-w-xl bg-white rounded-3xl shadow-2xl border border-black/5 overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-black/5 bg-white/80 backdrop-blur-xl">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-[#007AFF]/10 flex items-center justify-center">
              <BookOpen className="w-5 h-5 text-[#007AFF]" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#1C1C1E]">
                Importar libros y documentos
              </h2>
              <p className="text-xs text-[#8E8E93]">
                PDF, EPUB, MOBI, AZW3, FB2, CBZ, DOCX, MD, TXT, HTML
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl text-[#8E8E93] hover:text-[#1C1C1E] hover:bg-black/5 transition-colors"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.length) {
                addFiles(e.dataTransfer.files);
              }
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition-all ${
              isDragging
                ? "border-[#007AFF] bg-[#007AFF]/5"
                : "border-black/10 hover:border-[#007AFF]/50 hover:bg-[#F2F2F7]/60"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_EXTENSIONS}
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  addFiles(e.target.files);
                  e.target.value = "";
                }
              }}
            />
            <UploadCloud className="w-9 h-9 text-[#007AFF] mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#1C1C1E]">
              Arrastra tus libros aquí o haz clic para seleccionarlos
            </p>
            <p className="text-xs text-[#8E8E93] mt-1">
              Hasta 50 MB en la nube privada; archivos mayores se guardan en este dispositivo.
            </p>
          </div>

          {/* Materia & Colección opcionales */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#3A3A3C]">
                Vincular a materia (opcional)
              </label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                disabled={isImporting}
                className="w-full min-h-[44px] px-3 rounded-2xl bg-[#F2F2F7] text-sm text-[#1C1C1E] outline-none focus:ring-2 focus:ring-[#007AFF]/30"
              >
                <option value="">Sin materia vinculada</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.emoji} {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#3A3A3C]">
                Colección / Estante (opcional)
              </label>
              <input
                type="text"
                value={collectionName}
                onChange={(e) => setCollectionName(e.target.value)}
                disabled={isImporting}
                placeholder="Ej. Bibliografía Semestre 3"
                className="w-full min-h-[44px] px-3.5 rounded-2xl bg-[#F2F2F7] text-sm text-[#1C1C1E] outline-none focus:ring-2 focus:ring-[#007AFF]/30"
              />
            </div>
          </div>

          {/* Cola */}
          {queue.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#8E8E93] uppercase tracking-wider">
                  Archivos ({queue.length})
                </span>
                {!isImporting && !allDone && (
                  <button
                    type="button"
                    onClick={() => setQueue([])}
                    className="text-xs font-medium text-[#FF3B30] hover:underline"
                  >
                    Limpiar lista
                  </button>
                )}
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {queue.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[#F2F2F7] border border-black/5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#1C1C1E] truncate">
                        {item.file.name}
                      </p>
                      <p className="text-xs text-[#8E8E93] truncate">
                        {(item.file.size / (1024 * 1024)).toFixed(2)} MB ·{" "}
                        {item.error || item.stepLabel}
                      </p>
                    </div>
                    <div className="shrink-0 flex items-center gap-1.5">
                      {item.status === "processing" && (
                        <Loader2 className="w-5 h-5 text-[#007AFF] animate-spin" />
                      )}
                      {item.status === "done" && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#34C759]">
                          {item.storageMode === "SUPABASE_CLOUD" ? (
                            <Cloud className="w-4 h-4" />
                          ) : (
                            <HardDrive className="w-4 h-4" />
                          )}
                          <CheckCircle2 className="w-4 h-4" />
                        </span>
                      )}
                      {item.status === "error" && (
                        <AlertCircle className="w-5 h-5 text-[#FF3B30]" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-black/5 bg-[#F2F2F7]/50">
          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-2xl text-sm font-medium text-[#3A3A3C] hover:bg-black/5 transition-colors"
          >
            {allDone ? "Cerrar" : "Cancelar"}
          </button>
          {!allDone && (
            <button
              type="button"
              disabled={isImporting || queue.length === 0}
              onClick={handleStartImport}
              className="min-h-[44px] px-5 rounded-2xl bg-[#007AFF] text-white text-sm font-semibold shadow-sm hover:bg-[#0066D6] disabled:opacity-50 transition-all inline-flex items-center gap-2"
            >
              {isImporting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {isImporting
                  ? "Importando..."
                  : `Importar ${queue.length > 0 ? `(${queue.length})` : ""}`}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
