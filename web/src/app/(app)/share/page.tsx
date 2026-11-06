import type { Metadata } from "next";
import { Suspense } from "react";
import { ShareView } from "@/components/documents/share-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Send on WhatsApp" };
export default function SharePage() {
  return (
    <Suspense>
      <ShareView />
    </Suspense>
  );
}
