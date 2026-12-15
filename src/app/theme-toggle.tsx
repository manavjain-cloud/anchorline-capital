"use client";

import { useSyncExternalStore } from "react";

type Theme = "light" | "dark";

const subscribe = (changed: () => void) => {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
};

function choose(theme: Theme) {
  document.documentElement.setAttribute("data-theme", theme);
  try {
    localStorage.setItem("theme", theme);
  } catch {
    // Private browsing: the choice lasts for this visit only.
  }
}

export default function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, () => document.documentElement.getAttribute("data-theme") as Theme, () => "light" as Theme);
  return (
    <div role="group" aria-label="Colour mode" className="fixed right-3 bottom-3 z-50 flex gap-1 rounded-lg border border-line bg-card p-1 text-xs shadow-lg">
      {(["light", "dark"] as const).map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={theme === t}
          onClick={() => choose(t)}
          className={`rounded px-3 py-1.5 font-semibold ${theme === t ? "bg-navy text-white" : "text-muted"}`}
        >
          {t === "light" ? "☀ Light" : "☾ Dark"}
        </button>
      ))}
    </div>
  );
}
