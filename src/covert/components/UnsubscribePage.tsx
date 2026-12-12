import { useEffect, useState } from "react";
import { getTicketingService } from "../services";

/**
 * /unsubscribe?t=<token>: the link at the bottom of every marketing email. Opening it changes
 * nothing (mail scanners open links); the fan presses the button. Ticket emails still arrive.
 */
export function UnsubscribePage({ token }: { token: string }) {
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "ready"; organizationName: string }
    | { kind: "done"; organizationName: string }
    | { kind: "error"; message: string }
  >({ kind: "loading" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    if (!/^[0-9a-f]{48}$/.test(token) && token !== "demo") {
      setState({ kind: "error", message: "This unsubscribe link isn't valid." });
      return;
    }
    getTicketingService()
      .getUnsubscribeInfo(token)
      .then((info) => {
        if (!active) return;
        setState(
          info.unsubscribed
            ? { kind: "done", organizationName: info.organizationName }
            : { kind: "ready", organizationName: info.organizationName },
        );
      })
      .catch(
        (cause) =>
          active &&
          setState({
            kind: "error",
            message: cause instanceof Error ? cause.message : "This unsubscribe link isn't valid.",
          }),
      );
    return () => {
      active = false;
    };
  }, [token]);

  const confirm = async () => {
    setBusy(true);
    try {
      const result = await getTicketingService().unsubscribe(token);
      setState({ kind: "done", organizationName: result.organizationName });
    } catch (cause) {
      setState({
        kind: "error",
        message: cause instanceof Error ? cause.message : "Couldn't unsubscribe. Try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const who =
    state.kind === "ready" || state.kind === "done"
      ? state.organizationName || "this promoter"
      : "";

  return (
    <main className="flex min-h-screen items-center justify-center bg-black px-6 text-white">
      <div className="w-full max-w-sm space-y-4 text-center">
        <p className="text-[12px] font-semibold uppercase tracking-[0.2em] text-white/40">
          EventLink
        </p>
        {state.kind === "loading" && <p className="text-[14px] text-white/60">One moment…</p>}
        {state.kind === "error" && (
          <p role="alert" className="text-[15px] text-red-200">
            {state.message}
          </p>
        )}
        {state.kind === "ready" && (
          <>
            <h1 className="text-[22px] font-bold">Unsubscribe from {who} emails?</h1>
            <p className="text-[14px] leading-6 text-white/60">
              You'll stop getting news and offers from {who}. Emails with your tickets still arrive.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void confirm()}
              className="w-full rounded-xl bg-white px-4 py-3 text-[15px] font-semibold text-black disabled:opacity-50"
            >
              {busy ? "Unsubscribing…" : "Unsubscribe"}
            </button>
          </>
        )}
        {state.kind === "done" && (
          <>
            <h1 className="text-[22px] font-bold">You're unsubscribed</h1>
            <p className="text-[14px] leading-6 text-white/60">
              {who} won't send you marketing emails anymore. Emails with your tickets still arrive.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
