import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Admin } from "@/components/admin";
import { Chat } from "@/components/chat";
import { Dashboard } from "@/components/dashboard";
import { ArticleView, HelpCenter } from "@/components/help";
import { Tests } from "@/components/tests";
import { TopBar } from "@/components/top-bar";
import { articles } from "@/lib/articles";
import { evalCases } from "@/lib/evals";
import { useUser } from "./api";
import { turnClaude, useClaude } from "./claude";
import { useHash } from "./route";

function WhoWrites() {
  const { available, on, problem } = useClaude();
  return (
    <div className="mb-2 text-sm text-slate">
      {available ? (
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={on} onChange={(e) => turnClaude(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-door" />
          Let Claude write the answers, using your own Claude account. Otherwise guides are quoted word for word.
        </label>
      ) : (
        <p>No AI model is connected to this copy. It finds the right guide and quotes it word for word.</p>
      )}
      {problem && <p role="status" className="mt-1">{problem}</p>}
    </div>
  );
}

function App() {
  const hash = useHash();
  const user = useUser();
  const [slug, section] = hash.split("--");
  const article = articles.find((a) => a.slug === slug);

  useEffect(() => {
    const target = section ?? (hash === "tickets" ? "tickets" : undefined);
    if (target) document.getElementById(target)?.scrollIntoView();
    else scrollTo(0, 0);
  }, [hash, section]);

  const page = hash === "admin" || hash === "tickets" || hash === "tests" || hash === "help";
  return (
    <>
      <TopBar userId={user.id} />
      {(hash === "admin" || hash === "tickets") && <Admin limitNote="This copy spends nothing: guides are quoted for free, and Claude, if you turn it on, runs on your own account. Set the limit to 0 to see what the assistant does when it is reached." />}
      {hash === "tests" && <Tests cases={evalCases} />}
      {hash === "help" && <HelpCenter />}
      {/* The chat stays mounted, so the conversation is still there after a look at another page. */}
      <div className={page ? "hidden" : "flex flex-1 items-start"}>
        {article ? <ArticleView article={article} active={section} /> : <Dashboard user={user} />}
        <Chat key={user.id} user={user} notice={<WhoWrites />} />
      </div>
    </>
  );
}

createRoot(document.getElementById("app")!).render(<App />);
