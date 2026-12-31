import { useHash } from "./route";

/** Stands in for next/navigation. */
const paths: Record<string, string> = { home: "/", admin: "/admin", tickets: "/admin", tests: "/admin/tests" };

export const usePathname = () => paths[useHash()] ?? "/help";
export const useRouter = () => ({ refresh() {} });
