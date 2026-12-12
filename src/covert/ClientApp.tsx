// @ts-nocheck -- ported prototype code; strict types pending
import { lazy, Suspense, useEffect, useState } from "react";

const App = lazy(() => import("./App"));
const UnsubscribePage = lazy(() =>
  import("./components/UnsubscribePage").then((m) => ({ default: m.UnsubscribePage })),
);

/** The ported app reads window/IndexedDB during render, so it only mounts in the browser. */
export function ClientApp() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const fallback = <div className="min-h-screen bg-obsidian" />;
  if (!ready) return fallback;
  // The unsubscribe link in marketing emails: a page of its own, no sign-in, no app around it.
  if (window.location.pathname === "/unsubscribe") {
    return (
      <Suspense fallback={fallback}>
        <UnsubscribePage token={new URLSearchParams(window.location.search).get("t") || ""} />
      </Suspense>
    );
  }
  return (
    <Suspense fallback={fallback}>
      <App />
    </Suspense>
  );
}
