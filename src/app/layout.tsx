import type { Metadata } from "next";
import "./globals.css";
import { THEME_SCRIPT } from "./theme-script";
import ThemeToggle from "./theme-toggle";

export const metadata: Metadata = {
  title: "Anchorline Capital | Paper-trading pilot",
  description: "News-driven US equity paper-trading pilot. No real money. Not investment advice.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const demo = process.env.DEMO_MODE !== "false";
  return (
    // The script below sets data-theme before React loads, so the server and browser differ on purpose.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {demo && (
          <div role="status" className="bg-warn-soft px-4 py-2 text-center text-sm font-semibold text-warn">
            DEMO MODE: every figure here is synthetic. This is not the Alpaca paper account.
          </div>
        )}
        {children}
        <footer className="px-4 pt-8 pb-20 text-center text-xs text-muted">Paper trading only. No real money is connected. Nothing here is investment advice.</footer>
        <ThemeToggle />
      </body>
    </html>
  );
}
