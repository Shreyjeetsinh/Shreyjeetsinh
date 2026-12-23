import type { Metadata } from "next";
import Link from "next/link";
import { articles } from "@/lib/articles";

export const metadata: Metadata = { title: "Help center" };

export default function HelpCenter() {
  const groups = [...new Set(articles.map((a) => a.group))];
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 md:px-8">
      <h1 className="text-3xl font-bold tracking-tight">Help center</h1>
      <p className="mt-2 max-w-prose text-slate">These {articles.length} sample guides are the only thing the assistant may answer from.</p>
      <div className="mt-8 gap-10 md:columns-2">
        {groups.map((g) => (
          <section key={g} className="mb-8 break-inside-avoid">
            <h2 className="text-lg font-bold">{g}</h2>
            <ul className="mt-2 divide-y divide-line border-y border-line bg-white">
              {articles.filter((a) => a.group === g).map((a) => (
                <li key={a.slug}>
                  <Link href={`/help/${a.slug}`} className="flex justify-between gap-4 px-4 py-2.5 hover:bg-door-tint">
                    <span className="font-medium">{a.title}</span>
                    <span className="shrink-0 text-sm text-slate">{a.kind}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
