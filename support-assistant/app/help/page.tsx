import type { Metadata } from "next";
import { HelpCenter } from "@/components/help";

export const metadata: Metadata = { title: "Help center" };

export default function HelpPage() {
  return <HelpCenter />;
}
