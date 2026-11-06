import type { Metadata } from "next";
import { DocumentView } from "@/components/documents/document-view";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "PDF preview" };
export default function DocumentPage() {
  return <DocumentView />;
}
