"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ApiError, getSeekerMe } from "@/lib/api";
import { clearSeekerAuthOnly } from "@/lib/seekerAuth";
import {
  recordSeekerActivity,
  sanitizeSeekerNextPath,
  setCachedSeekerIdleConfig,
  type SeekerIdleConfig,
} from "@/lib/seekerIdleSession";

export default function SeekerAuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<"checking" | "ready" | "error">("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    void getSeekerMe()
      .then((user) => {
        if (!active) return;
        const idleConfig = user?.idleConfig as SeekerIdleConfig | undefined;
        if (idleConfig && typeof idleConfig.idleTimeoutMinutes === "number") {
          setCachedSeekerIdleConfig(idleConfig);
        }
        recordSeekerActivity(false);
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (!active) return;

        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          clearSeekerAuthOnly();
          const currentPath =
            typeof window !== "undefined"
              ? sanitizeSeekerNextPath(`${window.location.pathname}${window.location.search}`)
              : null;
          const params = new URLSearchParams({ role: "user", reason: "session_expired" });
          if (currentPath) params.set("next", currentPath);
          router.replace(`/login?${params.toString()}`);
          return;
        }

        setStatus("error");
      });

    return () => {
      active = false;
    };
  }, [attempt, router]);

  if (status !== "ready") {
    if (status === "error") {
      return (
        <main>
          <p>Unable to verify your session. Please try again.</p>
          <button
            type="button"
            onClick={() => {
              setStatus("checking");
              setAttempt((current) => current + 1);
            }}
          >
            Try again
          </button>
        </main>
      );
    }

    return null;
  }

  return children;
}
