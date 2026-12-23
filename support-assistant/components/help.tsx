import Link from "next/link";
import { articles, type Article } from "@/lib/articles";

export function HelpCenter() {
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

/** `active` marks one section, for when the address can't do it. */
export function ArticleView({ article, active }: { article: Article; active?: string }) {
  return (
    <main className="mx-auto w-full min-w-0 max-w-2xl px-4 py-8 md:px-8">
      <Link href="/help" className="font-medium text-door underline underline-offset-2">Help center</Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight text-balance">{article.title}</h1>
      <p className="mt-2 text-slate">
        {article.kind}, updated {new Date(article.updated).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}
      </p>
      {article.sections.map((s) => (
        <section key={s.id} id={s.id} className={`mt-9 scroll-mt-36 ${s.id === active ? "found" : ""}`}>
          <h2 className="text-xl font-bold">{s.heading}</h2>
          {s.body.map((p) => <p key={p} className="mt-2">{p}</p>)}
          {s.steps && (
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 marker:font-semibold marker:text-door">
              {s.steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
          )}
          {s.note && <p className="mt-3 border-l-[3px] border-brass pl-3 text-slate">{s.note}</p>}
        </section>
      ))}
    </main>
  );
}
