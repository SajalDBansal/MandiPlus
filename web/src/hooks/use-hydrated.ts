"use client";
import { useAppStore } from "@/stores/app-store";
export const useHydrated = () => useAppStore((s) => s.hydrated);
