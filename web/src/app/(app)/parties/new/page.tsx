import type { Metadata } from "next";
import { AddPartyForm } from "@/components/parties/add-party-form";

// Rendered client-side once the local store hydrates (see AppShell).
export const instant = false;

export const metadata: Metadata = { title: "Add party" };
export default function AddPartyPage() {
  return <AddPartyForm />;
}
