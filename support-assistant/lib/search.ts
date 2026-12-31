import { allSections, sectionText, type SectionRef } from "./articles";

const STOP = new Set(
  "a an the i we you they he she it me my our your their is are was were be been am do does did can could would should will may might to of in on at for from with by as and or but if then than so that this these those there here how what when where which who why whom please help want need like get got have has had just about into out up down not no any some one lintel app tell show know way possible thing things im ive id dont cant doesnt make let use using us them its really also".split(" "),
);

/** Light stemming: enough to match "invoices" with "invoice" and "importing" with "import". */
export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith("ies")) w = w.slice(0, -3) + "y";
  else if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  if (w.length > 4 && /([bdglmnprt])\1$/.test(w)) w = w.slice(0, -1);
  if (w.length > 4 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}

export function terms(text: string): string[] {
  return (text.toLowerCase().replace(/['’]/g, "").match(/[a-z0-9]+/g) ?? [])
    .filter((w) => !STOP.has(w) && (w.length > 1 || /\d/.test(w)))
    .map(stem);
}

type Doc = { ref: SectionRef; counts: Map<string, number>; length: number };

const docs: Doc[] = allSections.map((ref) => {
  const { article, section } = ref;
  const counts = new Map<string, number>();
  const add = (text: string, weight: number) => {
    for (const t of terms(text)) counts.set(t, (counts.get(t) ?? 0) + weight);
  };
  add(section.heading, 3);
  add(article.title, 1.5);
  add(section.aka ?? "", 2);
  add(sectionText(section), 1);
  return { ref, counts, length: [...counts.values()].reduce((a, b) => a + b, 0) };
});

const averageLength = docs.reduce((a, d) => a + d.length, 0) / docs.length;

const documentFrequency = new Map<string, number>();
for (const d of docs) for (const t of d.counts.keys()) documentFrequency.set(t, (documentFrequency.get(t) ?? 0) + 1);

const idf = (t: string) => {
  const df = documentFrequency.get(t) ?? 0;
  return Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
};

export type Hit = {
  ref: SectionRef;
  score: number;
  /** Share of the question's meaning-carrying words this section covers, 0 to 1. */
  coverage: number;
};

/** BM25 over help sections. Words that appear nowhere in the guides lower coverage, which is what triggers "I don't know". */
export function search(question: string, limit = 8): Hit[] {
  const query = [...new Set(terms(question))];
  if (!query.length) return [];
  const total = query.reduce((a, t) => a + idf(t), 0);
  return docs
    .map(({ ref, counts, length }) => {
      let score = 0;
      let covered = 0;
      for (const t of query) {
        const tf = counts.get(t);
        if (!tf) continue;
        covered += idf(t);
        score += (idf(t) * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * length) / averageLength));
      }
      return { ref, score, coverage: covered / total };
    })
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
