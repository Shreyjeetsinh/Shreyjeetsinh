import { z } from "zod";
import type { Customer, Job } from "./types.ts";

/**
 * Turns an engineer's note into invoice lines a person can trust.
 * The reader (an AI model) only says what was done, how many, and which words say so.
 * Everything it says is checked here, in plain code. It is never asked for a price.
 */
export type PriceItem = { code: string; name: string; unit: "hour" | "each"; price: number; kind: "visit" | "labour" | "part" };
export const priceList: PriceItem[] = [
  { code: "SVC", name: "Planned service visit", unit: "each", price: 38_000, kind: "visit" },
  { code: "CALL", name: "Breakdown call-out", unit: "each", price: 16_000, kind: "visit" },
  { code: "LAB", name: "Labour", unit: "hour", price: 9_000, kind: "labour" },
  { code: "DOP", name: "Door operator", unit: "each", price: 285_000, kind: "part" },
  { code: "ROL", name: "Door roller set", unit: "each", price: 13_500, kind: "part" },
  { code: "BRK", name: "Brake lining set", unit: "each", price: 171_000, kind: "part" },
  { code: "BTN", name: "Landing button", unit: "each", price: 6_500, kind: "part" },
  { code: "PNL", name: "Car wall panel", unit: "each", price: 30_000, kind: "part" },
  { code: "CTL", name: "Control board", unit: "each", price: 157_000, kind: "part" },
  { code: "EDG", name: "Door sensor strip", unit: "each", price: 18_000, kind: "part" },
  { code: "HYD", name: "Hydraulic pump", unit: "each", price: 145_000, kind: "part" },
];
export const planName: Record<Customer["plan"], string> = { none: "No cover. Everything is charged", callouts: "Breakdown call-outs and labour are included. Parts and damage are charged" };

/** What a reader may say. Anything else it adds, such as a price, is dropped. */
const reading = z.array(z.object({ code: z.string(), quantity: z.number().positive().max(1000), quote: z.string() })).max(40);
export interface NoteReader {
  read(note: string, trick?: Trick): Promise<unknown>;
}
/** Ways the demo can make the reader misbehave. */
export const tricks = ["invent", "quantity", "twice"] as const;
export type Trick = (typeof tricks)[number];

export type Line = {
  id: number; code: string; name: string; unit: "hour" | "each"; price: number;
  quantity: number | null; quote: string | null; cover: "charge" | "covered" | "undecided";
  refused: boolean; why: string | null; by: "ai" | "person";
};
export type Review = {
  jobId: string; version: number; status: "open" | "sending" | "invoiced";
  note: string; problem: string | null; lines: Line[]; invoice: string | null;
};
export type LineState = "ready" | "refused" | "quantity" | "cover";

export const stateOf = (l: Line): LineState => (l.refused ? "refused" : l.quantity === null ? "quantity" : l.cover === "undecided" ? "cover" : "ready");
export const amountOf = (l: Line) => (stateOf(l) === "ready" && l.cover === "charge" ? Math.round(l.quantity! * l.price) : 0);
export const totalOf = (r: Review) => r.lines.reduce((sum, l) => sum + amountOf(l), 0);
export const blockers = (r: Review) => r.lines.filter((l) => stateOf(l) !== "ready").length;

const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const numbersIn = (text: string) => [...new Set([...text.toLowerCase().matchAll(/\d+(?:[.,]\d+)?|[a-z]+/g)].flatMap(([t]) => (/\d/.test(t) ? [Number(t.replace(",", "."))] : words.includes(t) ? [words.indexOf(t)] : [])))];
export const sentencesOf = (note: string) => note.split(/(?<=[.!?])\s+/).filter(Boolean);

/** True when the quote cuts a number or a range in half, such as "5 hrs" out of "4-5 hrs". */
function cutsNumber(note: string, quote: string) {
  const at = note.indexOf(quote);
  return /\d\s*(?:[-–/.,]|to|or)?\s*$/i.test(/^\s*[\d]/.test(quote) ? note.slice(0, at) : "") || /^(?:\d|\s*(?:[-–/]|to|or)\s*\d)/i.test(/\d\s*$/.test(quote) ? note.slice(at + quote.length) : "");
}
export const coverWhy = "The contract covers this, unless the customer caused the damage.";
const doubt = /\b(?:not|no|never|without|didn'?t|couldn'?t|wasn'?t|quote|quotation|price)\b/i;
const damage = /\b(?:damaged?|vandal\w*|misuse|kicked)\b/i;

function checkLine(said: z.infer<typeof reading>[number], id: number, before: Line[], note: string, job: Pick<Job, "kind">, plan: Customer["plan"]): Line {
  const item = priceList.find((p) => p.code === said.code);
  const line: Line = {
    id, code: said.code, name: item?.name ?? said.code, unit: item?.unit ?? "each", price: item?.price ?? 0,
    quantity: said.quantity, quote: said.quote, cover: "charge", refused: false, why: null, by: "ai",
  };
  const refuse = (why: string) => ({ ...line, refused: true, why });
  if (!item) return refuse("This isn't in the price list.");
  if (!said.quote.trim() || !note.includes(said.quote)) return refuse("The note doesn't say this.");
  if (before.some((l) => l.code === said.code && !l.refused)) return refuse(`${item.name} is already on this invoice.`);

  const numbers = numbersIn(said.quote);
  const ask = (why: string) => Object.assign(line, { quantity: null, why });
  // Only the part around the quote counts, so "callout, doors not closing" doesn't put the call-out in doubt.
  const at = note.indexOf(said.quote), end = at + said.quote.length;
  const around = note.slice(0, at).split(/[.,;!?]\s/).at(-1)! + said.quote + note.slice(end).split(/[.,;!?](?:\s|$)/)[0]!;
  if (doubt.test(around)) ask("The note may mean this wasn't done.");
  else if (numbers.length > 1) ask(`The note says both ${numbers.join(" and ")}.`);
  else if (cutsNumber(note, said.quote)) ask("The note gives a range, and only part of it was read.");
  else if (numbers.length === 1 && numbers[0] !== said.quantity) return refuse(`The note says ${numbers[0]}, and the AI said ${said.quantity}.`);
  else if (!numbers.length && said.quantity !== 1) ask("The note doesn't give a number.");

  if (plan === "callouts" && job.kind === "breakdown" && item.kind !== "part") {
    line.cover = damage.test(note) ? "undecided" : "covered";
    if (line.cover === "undecided") line.why ??= coverWhy;
  }
  return line;
}

/** Reads a note and checks every line. A reader that fails leaves an empty review for a person to fill in. */
export async function readNote(reader: NoteReader, job: Job, plan: Customer["plan"], trick?: Trick): Promise<Pick<Review, "note" | "problem" | "lines">> {
  const note = job.note ?? "";
  if (!note.trim()) return { note, problem: "The engineer left no note. Add the lines by hand.", lines: [] };
  try {
    const lines: Line[] = [];
    for (const said of reading.parse(await reader.read(note, trick))) lines.push(checkLine(said, lines.length + 1, lines, note, job, plan));
    return { note, problem: lines.length ? null : "The AI found nothing to charge. Add the lines by hand.", lines };
  } catch {
    return { note, problem: "The AI couldn't read this note. Add the lines by hand.", lines: [] };
  }
}

/** Sentences that no line points to. They're shown, so nothing in a note goes missing quietly. */
export const unused = (r: Review) => sentencesOf(r.note).filter((s) => !r.lines.some((l) => !l.refused && l.quote && s.includes(l.quote)));
