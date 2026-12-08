import React, { useEffect, useState } from "react";
import { getTicketingService } from "../services";
import { Button, MobileHeader, MobileScreen } from "./MobileShell";
import { HelpButton } from "./HelpButton";

/** Settings › Fan Store › Contact email: the address behind "Contact organizer" on event pages. */
export function FanContactSettings({
  onBack,
  bottomNav,
}: {
  onBack: () => void;
  bottomNav: React.ReactNode;
}) {
  const [email, setEmail] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getTicketingService()
      .getPublicContactEmail()
      .then((value) => {
        if (!active) return;
        setSaved(value);
        setEmail(value || "");
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Couldn't load the contact email.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const trimmed = email.trim().toLowerCase();
  const valid = trimmed === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  const changed = trimmed !== (saved || "");

  const save = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await getTicketingService().setPublicContactEmail(trimmed);
      setSaved(next);
      setEmail(next || "");
      setNotice(next ? "Saved. Fans can now contact you from event pages." : "Removed. Event pages no longer show a contact link.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the contact email.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Fan contact email"
          onBack={onBack}
          rightAction={
            <HelpButton title="Fan contact email">
              <p>
                Event pages show a small "Contact organizer" link at the bottom. It opens the fan's
                email app addressed to this email, with the event name as the subject.
              </p>
              <p>Leave it empty to hide the link. Use a shared inbox rather than a personal address.</p>
            </HelpButton>
          }
        />
      }
      bottomBar={bottomNav}
    >
      <div className="max-w-[600px] space-y-4">
        <p className="text-[13px] text-white/45">
          Where fans' questions go from your event pages.
        </p>
        <label className="block space-y-1.5">
          <span className="text-[12px] font-semibold text-white/60">Email</span>
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            className="co-input"
            placeholder="hello@yourteam.com"
            value={email}
            disabled={loading}
            onChange={(e) => {
              setEmail(e.target.value);
              setNotice(null);
            }}
          />
        </label>
        {!valid && <p className="text-[12px] text-[#F87171]">Enter a valid email address.</p>}
        {error && (
          <p className="text-[12px] text-[#F87171]" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="text-[12px] text-[#34D399]" role="status">
            {notice}
          </p>
        )}
        <Button disabled={loading || busy || !valid || !changed} onClick={save}>
          {busy ? "Saving…" : trimmed === "" && saved ? "Remove email" : "Save"}
        </Button>
      </div>
    </MobileScreen>
  );
}
