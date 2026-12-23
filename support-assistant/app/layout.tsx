import type { Metadata, Viewport } from "next";
import "@fontsource-variable/schibsted-grotesk";
import "./globals.css";
import { TopBar } from "@/components/top-bar";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = {
  title: { default: "Lintel support assistant demo", template: "%s | Lintel demo" },
  description: "A demo support assistant for a property management app. It answers from the help center, shows its source, and says when it doesn't know.",
  robots: { index: false },
};

export const viewport: Viewport = { themeColor: "#54152a" };

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col">
        <TopBar userId={user.id} />
        {children}
      </body>
    </html>
  );
}
