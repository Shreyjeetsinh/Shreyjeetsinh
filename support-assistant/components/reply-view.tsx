"use client";

import { useState } from "react";
import type { Block, Reply, Source } from "@/lib/types";

export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <div className="space-y-2">
      {blocks.map((b, i) => {
        if (b.type === "text") return <p key={i}>{b.text}</p>;
        if (b.type === "note") return <p key={i} className="border-l-[3px] border-brass pl-3 text-sm text-slate">{b.text}</p>;
        if (b.type === "steps")
          return (
            <ol key={i} className="list-decimal space-y-1 pl-5 marker:font-semibold marker:text-door">
              {b.items.map((s) => <li key={s}>{s}</li>)}
            </ol>
          );
        return (
          <dl key={i} className="divide-y divide-line border-y border-line text-sm">
            {b.rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 py-1.5">
                <dt className="text-slate">{k}</dt>
                <dd className="text-right font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        );
      })}
    </div>
  );
}

/** Guide links open in a new tab so the conversation stays where it is. */
function GuideLink({ to, children }: { to: string; children: React.ReactNode }) {
  return <a href={`/help/${to}`} target="_blank" rel="noopener" className="font-medium text-door underline underline-offset-2">{children}</a>;
}

function SourceTag({ source, showQuote }: { source: Source; showQuote: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="key-tag max-w-full truncate text-left text-[13px] font-semibold hover:brightness-95 focus-visible:underline">
        {source.heading}
      </button>
      {open && (
        <div className="mt-1.5 border-l-[3px] border-brass pl-3 text-sm">
          <p className="text-slate">{source.kind}: {source.title}</p>
          {showQuote && <blockquote className="my-1">“{source.quote}”</blockquote>}
          <GuideLink to={source.key}>Open the full guide</GuideLink>
        </div>
      )}
    </div>
  );
}

export const writerLabel = (r: Pick<Reply, "kind" | "writer">) => {
  if (r.kind === "account") return "Read from your account, not written by AI";
  if (r.kind !== "answered") return undefined;
  return r.writer === "ai" ? "Written by AI and checked against this guide" : "Quoted word for word from this guide";
};

export function ReplyView({ reply }: { reply: Reply }) {
  const label = writerLabel(reply);
  return (
    <div className="space-y-2.5">
      <Blocks blocks={reply.blocks} />
      {!!reply.related?.length && (
        <div className="text-sm">
          <p className="text-slate">Closest guides, in case one helps:</p>
          <ul>
            {reply.related.map((r) => (
              <li key={r.key}><GuideLink to={r.key}>{r.title}</GuideLink></li>
            ))}
          </ul>
        </div>
      )}
      {reply.sources.map((s) => <SourceTag key={s.key} source={s} showQuote={reply.writer !== "guide"} />)}
      {label && <p className="text-[13px] text-slate">{label}</p>}
    </div>
  );
}
