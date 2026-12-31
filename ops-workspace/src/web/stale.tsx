import { sourceName, type Source } from "../core/types.ts";
import { clock } from "./format.ts";

/** Old figures stay visible, with their age. Hiding them or passing them off as current would both be wrong. */
export function Stale({ sources, lastGood }: { sources: Source[]; lastGood: Partial<Record<Source, string>> }) {
  return sources.map((s) => (
    <p key={s} className="stale">
      <b>{sourceName[s]} isn't answering.</b> Anything that uses it is from {lastGood[s] ? clock(lastGood[s]) : "before today"}. <a href="#connections">Open connections</a>
    </p>
  ));
}
