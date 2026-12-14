import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Anchorline Capital | Paper-trading pilot",
  description: "News-driven US equity paper-trading pilot. No real money. Not investment advice.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const demo = process.env.DEMO_MODE !== "false";
  return (
    <html lang="en">
      <body>
        {demo && (
          <div role="status" className="bg-warn-soft px-4 py-2 text-center text-sm font-semibold text-warn">
            DEMO MODE: every figure here is synthetic. This is not the Alpaca paper account.
          </div>
        )}
        {children}
        <footer className="px-4 py-8 text-center text-xs text-muted">Paper trading only. No real money is connected. Nothing here is investment advice.</footer>
      </body>
    </html>
  );
}
