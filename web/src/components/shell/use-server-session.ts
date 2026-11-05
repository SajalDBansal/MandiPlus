"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api, currentUser, errorMessage, refreshSession, session } from "@/lib/api";
import { scheduleSync, syncNow } from "@/stores/app-store";
import { useAuthStore } from "@/stores/auth-store";

/**
 *  1. restore the session from the refresh cookie (or send the person to /login),
 *  2. load the firm's data (the shell shows skeletons until it arrives),
 *  3. keep it fresh: the server's live event stream triggers a re-sync, and so does
 *     coming back to the tab.
 */
export function useServerSession() {
  const router = useRouter();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    const listen = () => {
      if (stopped || !session.token) return;
      es = new EventSource(api.eventsUrl());
      es.addEventListener("change", () => scheduleSync(250));
      es.onerror = () => {
        // Usually an expired access token: refresh it, then reconnect.
        es?.close();
        es = null;
        if (retry) clearTimeout(retry);
        retry = setTimeout(async () => {
          if (await refreshSession()) {
            scheduleSync(0);
            listen();
          }
        }, 4000);
      };
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") scheduleSync(0);
    };

    (async () => {
      if (!session.token && !(await refreshSession())) {
        useAuthStore.setState({ loggedIn: false });
        router.replace("/login");
        return;
      }
      useAuthStore.setState({ loggedIn: true, identifier: currentUser()?.email ?? "" });
      try {
        await syncNow();
      } catch (e) {
        toast.error(`Couldn't load your khata: ${errorMessage(e)}`);
        return;
      }
      listen();
      document.addEventListener("visibilitychange", onVisible);
    })();

    return () => {
      stopped = true;
      es?.close();
      if (retry) clearTimeout(retry);
      document.removeEventListener("visibilitychange", onVisible);
      started.current = false;
    };
  }, [router]);
}
