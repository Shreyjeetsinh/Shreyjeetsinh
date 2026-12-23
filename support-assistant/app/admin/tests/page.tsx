import type { Metadata } from "next";
import { Tests } from "@/components/tests";
import { evalCases } from "@/lib/evals";

export const metadata: Metadata = { title: "Answer tests" };

export default function TestsPage() {
  return <Tests cases={evalCases.map(({ id, group, question, as }) => ({ id, group, question, as }))} />;
}
