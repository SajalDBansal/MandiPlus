import type { Metadata } from "next";
import { HomeView } from "@/components/home/home-view";

export const metadata: Metadata = { title: { absolute: "MandiKhata — voice khata for mandi traders" } };
export default function Home() {
  return <HomeView />;
}
