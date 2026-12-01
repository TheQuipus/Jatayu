"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type NotesSavedStatus = "idle" | "saving" | "saved";

export function getSessionNotesStorageKey(
  role: "seeker" | "expert",
  sessionId: string,
): string {
  return `jatayu_session_notes_${role}_${sessionId}`;
}

function readStoredNotes(storageKey: string): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(storageKey) ?? "";
  } catch {
    return "";
  }
}

function writeStoredNotes(storageKey: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    if (value) {
      window.localStorage.setItem(storageKey, value);
    } else {
      window.localStorage.removeItem(storageKey);
    }
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

/**
 * Persists private session notes in localStorage per role and booking/request ID
 * so progress is restored across page reloads and room re-entries.
 */
export function usePersistentSessionNotes(
  role: "seeker" | "expert",
  sessionId: string,
) {
  const storageKey = getSessionNotesStorageKey(role, sessionId);
  const [notes, setNotesState] = useState("");
  const [notesSavedStatus, setNotesSavedStatus] = useState<NotesSavedStatus>("idle");
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const restored = sessionId ? readStoredNotes(storageKey) : "";
    setNotesState(restored);
    setNotesSavedStatus(restored ? "saved" : "idle");
  }, [sessionId, storageKey]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const setNotes = useCallback(
    (nextNotes: string) => {
      setNotesState(nextNotes);
      if (sessionId) {
        writeStoredNotes(storageKey, nextNotes);
      }

      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      if (!nextNotes) {
        setNotesSavedStatus("idle");
        return;
      }

      setNotesSavedStatus("saving");
      saveTimerRef.current = setTimeout(() => {
        setNotesSavedStatus("saved");
        saveTimerRef.current = null;
      }, 500);
    },
    [sessionId, storageKey],
  );

  return { notes, setNotes, notesSavedStatus };
}

