import type { Metadata } from "next";
import { ForgotFlow } from "@/components/auth/forgot-flow";

export const metadata: Metadata = { title: "Forgot password" };
export default function ForgotPage() {
  return <ForgotFlow />;
}
