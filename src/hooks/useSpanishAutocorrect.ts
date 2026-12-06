"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AUTOCORRECT_CHANGED_EVENT,
  addIgnoredAutocorrectWord,
  applyAutocorrectAtEnd,
  applyAutocorrectToInputValue,
  readAutocorrectEnabled,
  readIgnoredAutocorrectWords,
  writeAutocorrectEnabled,
} from "@/lib/spanish-autocorrect";

export interface InputCorrectionState {
  original: string;
  corrected: string;
  start: number;
}

export function useSpanishAutocorrect() {
  const [enabled, setEnabled] = useState(true);
  const [ignoredWords, setIgnoredWords] = useState<Set<string>>(() => new Set());
  const [lastCorrection, setLastCorrection] = useState<InputCorrectionState | null>(null);

  const enabledRef = useRef(enabled);
  const ignoredRef = useRef(ignoredWords);
  enabledRef.current = enabled;
  ignoredRef.current = ignoredWords;

  useEffect(() => {
    const sync = () => {
      setEnabled(readAutocorrectEnabled());
      setIgnoredWords(readIgnoredAutocorrectWords());
    };
    sync();
    window.addEventListener(AUTOCORRECT_CHANGED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(AUTOCORRECT_CHANGED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const toggleEnabled = useCallback(() => {
    const next = !enabledRef.current;
    enabledRef.current = next;
    setEnabled(next);
    setLastCorrection(null);
    writeAutocorrectEnabled(next);
  }, []);

  const ignoreWord = useCallback((word: string) => {
    const nextSet = addIgnoredAutocorrectWord(word);
    ignoredRef.current = nextSet;
    setIgnoredWords(nextSet);
  }, []);

  const clearLastCorrection = useCallback(() => {
    setLastCorrection(null);
  }, []);

  const createChangeHandler = useCallback(
    <T extends HTMLInputElement | HTMLTextAreaElement>(
      currentValue: string,
      setter: (next: string) => void
    ) => {
      return (e: React.ChangeEvent<T>) => {
        const el = e.target;
        const nextVal = el.value;

        if (!enabledRef.current || nextVal.length !== currentValue.length + 1) {
          setLastCorrection(null);
          setter(nextVal);
          return;
        }

        const cursor = el.selectionStart ?? nextVal.length;
        const result = applyAutocorrectToInputValue(nextVal, cursor, {
          ignoredWords: ignoredRef.current,
          capitalizeSentence: true,
        });

        if (result.correction) {
          setLastCorrection(result.correction);
          setter(result.nextValue);
          requestAnimationFrame(() => {
            try {
              el.setSelectionRange(result.nextCursor, result.nextCursor);
            } catch {
              // Some input types don't support setSelectionRange
            }
          });
          return;
        }

        setLastCorrection(null);
        setter(nextVal);
      };
    },
    []
  );

  const createKeyDownHandler = useCallback(
    <T extends HTMLInputElement | HTMLTextAreaElement>(
      currentValue: string,
      setter: (next: string) => void
    ) => {
      return (e: React.KeyboardEvent<T>) => {
        if (!enabledRef.current) return;
        const el = e.currentTarget;
        const cursor = el.selectionStart ?? currentValue.length;
        const selectionEnd = el.selectionEnd ?? cursor;
        if (cursor !== selectionEnd) return;

        // Backspace inmediato justo después de la corrección: revierte e ignora esa palabra
        if (
          e.key === "Backspace" &&
          lastCorrection &&
          cursor === lastCorrection.start + lastCorrection.corrected.length + 1
        ) {
          const expectedSegment = currentValue.slice(
            lastCorrection.start,
            lastCorrection.start + lastCorrection.corrected.length
          );
          if (expectedSegment === lastCorrection.corrected) {
            e.preventDefault();
            const delimiter = currentValue.charAt(cursor - 1);
            const restored =
              currentValue.slice(0, lastCorrection.start) +
              lastCorrection.original +
              delimiter +
              currentValue.slice(cursor);
            const nextPos = lastCorrection.start + lastCorrection.original.length + 1;
            ignoreWord(lastCorrection.original);
            setLastCorrection(null);
            setter(restored);
            requestAnimationFrame(() => {
              try {
                el.setSelectionRange(nextPos, nextPos);
              } catch {
                // ignore
              }
            });
            return;
          }
        }

        // Enter en textarea: corrige la última palabra antes del salto de línea
        if (
          e.key === "Enter" &&
          !e.shiftKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          el.tagName === "TEXTAREA"
        ) {
          const synthetic = `${currentValue.slice(0, cursor)}\n${currentValue.slice(cursor)}`;
          const result = applyAutocorrectToInputValue(synthetic, cursor + 1, {
            ignoredWords: ignoredRef.current,
            capitalizeSentence: true,
          });
          if (result.correction) {
            // Reemplazar solo la palabra; el Enter natural insertará el \n
            const beforeNewline = result.nextValue.slice(0, result.nextCursor - 1);
            const rest = currentValue.slice(cursor);
            const updated = `${beforeNewline}${rest}`;
            const updatedCursor = result.nextCursor - 1;
            setLastCorrection(result.correction);
            setter(updated);
            requestAnimationFrame(() => {
              try {
                el.setSelectionRange(updatedCursor, updatedCursor);
              } catch {
                // ignore
              }
            });
          }
        }
      };
    },
    [lastCorrection, ignoreWord]
  );

  const createBlurHandler = useCallback(
    <T extends HTMLInputElement | HTMLTextAreaElement>(setter: (next: string) => void) => {
      return (e: React.FocusEvent<T>) => {
        if (!enabledRef.current) return;
        const currentVal = e.currentTarget.value;
        const result = applyAutocorrectAtEnd(currentVal, {
          ignoredWords: ignoredRef.current,
          capitalizeSentence: true,
        });
        if (result.correction && result.nextText !== currentVal) {
          setter(result.nextText);
        }
      };
    },
    []
  );

  return {
    enabled,
    toggleEnabled,
    ignoreWord,
    lastCorrection,
    clearLastCorrection,
    createChangeHandler,
    createKeyDownHandler,
    createBlurHandler,
  };
}
