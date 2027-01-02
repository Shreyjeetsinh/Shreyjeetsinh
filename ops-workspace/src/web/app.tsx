import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "../core/types.ts";
import { api, signIn, where } from "./client.ts";
import { Connections } from "./connections.tsx";
import { Performance } from "./performance.tsx";
import { Review } from "./review.tsx";
import { Worklist } from "./worklist.tsx";

const views = [["worklist", "Worklist"], ["review", "Review"], ["performance", "Performance"], ["connections", "Connections"]] as const;
type View = (typeof views)[number][0];
const fromHash = (): View => views.find(([id]) => `#${id}` === location.hash)?.[0] ?? "worklist";

/** Loads a path, and again whenever `again` is called. Late replies for an old path are dropped. */
export function useLoad<T>(path: string, query?: Record<string, string>) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const latest = useRef(0);
  const key = JSON.stringify(query);
  const again = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const result = await api<T>("GET", path, { query: key ? JSON.parse(key) : undefined });
      if (mine === latest.current) { setData(result); setError(""); }
    } catch (e) {
      if (mine === latest.current) setError((e as Error).message);
    }
  }, [path, key]);
  useEffect(() => { void again(); }, [again]);
  return { data, error, again };
}

export function App() {
  const [view, setView] = useState(fromHash);
  const [me, setMe] = useState<{ user: User; users: User[] }>();
  const [message, setMessage] = useState("");

  useEffect(() => {
    const move = () => setView(fromHash());
    addEventListener("hashchange", move);
    return () => removeEventListener("hashchange", move);
  }, []);
  const enter = useCallback(async (id: string) => {
    await signIn(id);
    setMe(await api("GET", "/me"));
    setMessage("");
  }, []);
  useEffect(() => { enter("marta").catch((e: Error) => setMessage(e.message)); }, [enter]);

  const View = { worklist: Worklist, review: Review, performance: Performance, connections: Connections }[view];
  return (
    <>
      <header>
        <strong>Mezzanine</strong>
        <nav aria-label="Main">
          {views.map(([id, name]) => <a key={id} href={`#${id}`} aria-current={view === id ? "page" : undefined}>{name}</a>)}
        </nav>
        {me && (
          <label className="person">
            <span>Viewing as</span>
            <select id="person" value={me.user.id} onChange={(e) => void enter(e.target.value)}>
              {me.users.map((u) => <option key={u.id} value={u.id}>{u.name}, {u.role.toLowerCase()}</option>)}
            </select>
          </label>
        )}
      </header>
      <main>{me && <View key={me.user.id} me={me.user} users={me.users} say={setMessage} />}</main>
      <footer>
        <p>
          This is a demo. Corrie Lifts, its customers and its numbers are made up, the four tools are stand-ins, and the AI’s answers were saved ahead of time.{" "}
          {where === "page" ? "Everything here runs in your browser and resets when you reload. The full version runs the same code on Node.js and PostgreSQL." : "Running on Node.js and PostgreSQL."}
        </p>
      </footer>
      <div className="toast" role="status" hidden={!message}>
        {message}
        <button className="quiet" onClick={() => setMessage("")}>Close</button>
      </div>
    </>
  );
}

export type ViewProps = { me: User; users: User[]; say: (message: string) => void };
