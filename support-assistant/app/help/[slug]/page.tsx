import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { articles } from "@/lib/articles";

type Props = { params: Promise<{ slug: string }> };

const find = async ({ params }: Props) => {
  const { slug } = await params;
  return articles.find((a) => a.slug === slug);
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await find(props))?.title };
}

export default async function ArticlePage(props: Props) {
  const article = await find(props);
  if (!article) notFound();
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-8 md:px-8">
      <Link href="/help" className="font-medium text-door underline underline-offset-2">Help center</Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight text-balance">{article.title}</h1>
      <p className="mt-2 text-slate">
        {article.kind}, updated {new Date(article.updated).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}
      </p>
      {article.sections.map((s) => (
        <section key={s.id} id={s.id} className="mt-9 scroll-mt-36">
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
