"use client";
import { create } from "zustand";
import { api } from "@/lib/api";
import { clearAppData } from "@/stores/app-store";
import { useAgentStore } from "@/stores/agent-store";

interface AuthState {
  loggedIn: boolean;
  identifier: string;
  login: (identifier: string) => void;
  logout: () => void;
}

/**
 * The real session is the access token (memory) + the refresh cookie set by the API;
 * this only mirrors "logged in" for the UI and is never stored in the browser.
 */
export const useAuthStore = create<AuthState>()((set) => ({
  loggedIn: false,
  identifier: "",
  login: (identifier) => set({ loggedIn: true, identifier }),
  logout: () => {
    set({ loggedIn: false, identifier: "" });
    useAgentStore.getState().disconnect();
    useAgentStore.getState().resetConversation();
    clearAppData();
    void api.auth.logout().catch(() => undefined);
  },
}));
