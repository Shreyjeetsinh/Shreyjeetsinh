export type Block = { type: "text"; text: string } | { type: "steps"; items: string[] } | { type: "note"; text: string } | { type: "rows"; rows: [string, string][] };

export type Source = { key: string; title: string; heading: string; kind: string; quote: string };

export type Reply = {
  /** answered: from the guides. account: from the user's own data. unknown: not covered. refused: not allowed. chat: a greeting. */
  kind: "answered" | "account" | "unknown" | "refused" | "chat";
  /** Who wrote the words: a model, the guide itself, or fixed product text. */
  writer: "ai" | "guide" | "app";
  blocks: Block[];
  sources: Source[];
  /** For unknown replies: the nearest guides, offered as reading and never as an answer. */
  related?: { key: string; title: string }[];
  topic: string;
  usage?: { model: string; input: number; output: number; costUsd: number };
  /** Set when a model draft failed the source check and was thrown away. */
  rejectedDraft?: string;
};
