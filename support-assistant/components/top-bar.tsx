"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { users } from "@/lib/users";

const pages = [
  { href: "/", label: "Dashboard" },
  { href: "/help", label: "Help center" },
  { href: "/admin", label: "Support admin" },
  { href: "/admin/tests", label: "Answer tests" },
];

export function TopBar({ userId }: { userId: string }) {
  const path = usePathname();
  const router = useRouter();
  const [pending, start] = useTransition();

  const current = pages.findLast((p) => (p.href === "/" ? path === "/" : path.startsWith(p.href)))?.href;

  const switchUser = (id: string) =>
    start(async () => {
      await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
      router.refresh();
    });

  return (
    <header className="sticky top-0 z-20 bg-door-deep text-white">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 pt-2 md:h-14 md:flex-nowrap md:px-6 md:pt-0">
        <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight">
          <svg width="20" height="22" viewBox="0 0 20 22" aria-hidden="true">
            <path d="M0 0h20v5H0z" fill="#f7e7be" />
            <path d="M3 8h14v14H3z" fill="none" stroke="#f7e7be" strokeWidth="2" />
            <circle cx="13" cy="15.5" r="1.4" fill="#f7e7be" />
          </svg>
          Lintel
        </Link>
        <label className="ml-auto flex items-center gap-2 text-sm md:order-3">
          <span className="text-white/80 max-sm:sr-only">Signed in as</span>
          <select
            value={userId}
            disabled={pending}
            onChange={(e) => switchUser(e.target.value)}
            className="max-w-52 md:max-w-80 rounded border border-white/40 bg-door-deep px-2 py-1 font-medium focus-visible:outline-white"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>{`${u.name}, ${u.role}, ${u.company}`}</option>
            ))}
          </select>
        </label>
        <nav aria-label="Main" className="-mx-4 flex w-screen overflow-x-auto px-2 md:mx-0 md:w-auto md:self-stretch md:px-0">
          {pages.map((p) => (
            <Link
              key={p.href}
              href={p.href}
              aria-current={current === p.href ? "page" : undefined}
              className="flex items-center border-b-[3px] border-transparent px-2.5 py-2 text-sm whitespace-nowrap text-white/85 hover:text-white focus-visible:outline-offset-[-3px] focus-visible:outline-white aria-[current]:border-tag aria-[current]:font-semibold aria-[current]:text-white"
            >
              {p.label}
            </Link>
          ))}
        </nav>
      </div>
      <p className="bg-tag px-4 py-1.5 text-[13px] text-tag-ink md:px-6">
        This is a demo. Lintel, its customers and its data are made up. Switch the signed-in person to see how answers change.
      </p>
    </header>
  );
}
