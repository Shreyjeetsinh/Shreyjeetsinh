import { useSyncExternalStore } from "react";

/** The page has one address, so each view is a plain #name. A guide section is #slug--section. */
const names: Record<string, string> = { "/": "home", "/help": "help", "/admin": "admin", "/admin#tickets": "tickets", "/admin/tests": "tests" };

export const toHash = (href: string) => `#${names[href] ?? href.replace(/^\/help\//, "").replace("#", "--")}`;

const subscribe = (l: () => void) => {
  addEventListener("hashchange", l);
  return () => removeEventListener("hashchange", l);
};

export const useHash = () => useSyncExternalStore(subscribe, () => location.hash.slice(1) || "home");
