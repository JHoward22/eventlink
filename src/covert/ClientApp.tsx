// @ts-nocheck -- ported prototype code; written for looser compiler settings than this project.
import { lazy, Suspense, useEffect, useState } from "react";

const App = lazy(() => import("./App"));

/** The ported app reads window/IndexedDB during render, so it only mounts in the browser. */
export function ClientApp() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const fallback = <div className="min-h-screen bg-obsidian" />;
  if (!ready) return fallback;
  return (
    <Suspense fallback={fallback}>
      <App />
    </Suspense>
  );
}
