import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArticleView } from "@/components/help";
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
  return <ArticleView article={article} />;
}
