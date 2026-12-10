import { useState } from "react";
import type { TeamInvitation } from "../types";

/**
 * Invitations waiting for the signed-in person. Nobody joins a team until they choose Join here;
 * Decline turns the invitation down for good (the team can invite them again).
 */
export function InvitationPrompt({
  invitations,
  onAccept,
  onDecline,
  onLater,
}: {
  invitations: TeamInvitation[];
  onAccept: (organizationId: string) => Promise<void>;
  onDecline: (organizationId: string) => Promise<void>;
  onLater: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const act = async (organizationId: string, action: (id: string) => Promise<void>) => {
    setBusy(organizationId);
    setError(null);
    try {
      await action(organizationId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn't work. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-5 text-foreground">
      <div className="w-full max-w-[420px] space-y-4">
        <div>
          <h1 className="text-[20px] font-bold">
            {invitations.length === 1 ? "You're invited to a team" : "You're invited to teams"}
          </h1>
          <p className="mt-1 text-[13px] text-[#8C92A0]">
            Joining gives the team's staff access to your name and lets them give you access to
            their events.
          </p>
        </div>
        {invitations.map((invite) => (
          <div
            key={invite.organizationId}
            className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#111] p-4"
          >
            <div className="flex items-center gap-3">
              {invite.logoUrl ? (
                <img
                  src={invite.logoUrl}
                  alt=""
                  className="size-10 shrink-0 rounded-xl object-cover"
                />
              ) : (
                <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#F5A524]/15 text-[15px] font-bold text-[#F5A524]">
                  {invite.organizationName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate text-[15px] font-bold text-white">
                  {invite.organizationName}
                </p>
                <p className="truncate text-[12px] text-white/50">Invited by {invite.invitedBy}</p>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void act(invite.organizationId, onAccept)}
                className="min-h-10 flex-1 rounded-[10px] bg-[#F5A524] px-4 text-[13px] font-bold text-black disabled:opacity-40"
              >
                {busy === invite.organizationId ? "Working…" : `Join ${invite.organizationName}`}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void act(invite.organizationId, onDecline)}
                className="min-h-10 rounded-[10px] border border-white/10 px-4 text-[13px] font-semibold text-white/80 disabled:opacity-40"
              >
                Decline
              </button>
            </div>
          </div>
        ))}
        {error && (
          <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={onLater}
          className="w-full text-center text-[12px] font-semibold text-white/50"
        >
          Not now
        </button>
      </div>
    </div>
  );
}

/** Someone who followed an invitation link chooses their own password before anything else. */
export function ChoosePasswordScreen({
  email,
  onSave,
}: {
  email: string;
  onSave: (password: string) => Promise<void>;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooShort = password.length > 0 && password.length < 8;
  const mismatch = confirm.length > 0 && confirm !== password;
  const ready = password.length >= 8 && password.length <= 72 && confirm === password;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave(password);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Your password couldn't be saved. Try again.",
      );
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-5 text-foreground">
      <form
        className="w-full max-w-[380px] space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && !busy) void save();
        }}
      >
        <div>
          <h1 className="text-[20px] font-bold">Choose your password</h1>
          <p className="mt-1 text-[13px] text-[#8C92A0]">You'll sign in to EventLink as {email}.</p>
        </div>
        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-white/50">
            Password (8 or more characters)
          </span>
          <input
            className="co-input"
            name="new-password"
            type="password"
            autoComplete="new-password"
            value={password}
            maxLength={72}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-white/50">Type it again</span>
          <input
            className="co-input"
            name="confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirm}
            maxLength={72}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </label>
        {(tooShort || mismatch) && (
          <p className="text-[12px] text-[#F87171]">
            {tooShort ? "Use at least 8 characters." : "The passwords don't match."}
          </p>
        )}
        {error && (
          <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={!ready || busy}
          className="min-h-11 w-full rounded-xl bg-[#F5A524] px-5 text-[13px] font-bold text-black disabled:opacity-40"
        >
          {busy ? "Saving…" : "Save password"}
        </button>
      </form>
    </div>
  );
}
