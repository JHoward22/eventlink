import React, { useEffect, useState } from "react";
import { Users } from "lucide-react";
import type { AudienceDefinition, AudiencePreview, Event } from "../types";

type Kind = AudienceDefinition["kind"];

const KINDS: { kind: Kind; label: string; hint: string }[] = [
  {
    kind: "event_ticket_holders",
    label: "Ticket holders",
    hint: "People with tickets to one event",
  },
  { kind: "all_subscribers", label: "Everyone subscribed", hint: "Every fan who opted in" },
  { kind: "past_attendees", label: "Past attendees", hint: "Fans who checked in at a show" },
  { kind: "repeat_buyers", label: "Repeat buyers", hint: "Fans who bought for 2+ events" },
];

/**
 * Builds the audience the server resolves (ticketing_resolve_audience) and shows the live count
 * of people who can actually be reached on the chosen channel (opted in, verified contact).
 */
export function AudiencePicker({
  value,
  onChange,
  events,
  channel,
  onPreview,
  onReachable,
  lockedEventId,
  hideEventSelect = false,
  onSuggestChannel,
}: {
  /** The event is picked elsewhere on the screen (Campaigns › About which event). */
  hideEventSelect?: boolean;
  /** Offer switching channel when nobody is reachable on this one but some are on the other. */
  onSuggestChannel?: (channel: "sms" | "email") => void;
  value: AudienceDefinition;
  onChange: (next: AudienceDefinition) => void;
  events: Event[];
  channel: "sms" | "email" | "both";
  onPreview: (
    definition: AudienceDefinition,
    channel: "sms" | "email" | "both",
  ) => Promise<AudiencePreview>;
  onReachable?: (count: number | null) => void;
  /** Event pages: the audience is always about this event. */
  lockedEventId?: string;
}) {
  const [preview, setPreview] = useState<AudiencePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** How many could get it on the other channel, when nobody can on this one. */
  const [other, setOther] = useState<{ channel: "sms" | "email"; count: number } | null>(null);
  const key = JSON.stringify(value) + channel;
  const selectableEvents = events.filter((e) => !e.isTemplate);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    onReachable?.(null);
    const timer = window.setTimeout(() => {
      onPreview(value, channel)
        .then((result) => {
          if (cancelled) return;
          setPreview(result);
          onReachable?.(result.unique);
          setOther(null);
          if (result.unique === 0 && result.matched > 0 && channel !== "both" && onSuggestChannel) {
            const alt = channel === "sms" ? "email" : "sms";
            onPreview(value, alt)
              .then(
                (r) => !cancelled && r.unique > 0 && setOther({ channel: alt, count: r.unique }),
              )
              .catch(() => undefined);
          }
        })
        .catch((cause) => {
          if (cancelled) return;
          setPreview(null);
          setError(cause instanceof Error ? cause.message : "Couldn't count this audience.");
          onReachable?.(0);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const setKind = (kind: Kind) => {
    if (kind === value.kind) return;
    const eventId =
      lockedEventId ||
      selectableEvents.find((e) => e.status === "Live")?.id ||
      selectableEvents[0]?.id ||
      "";
    if (kind === "event_ticket_holders") onChange({ kind, event_id: eventId });
    else if (kind === "repeat_buyers") onChange({ kind, min_orders: 2 });
    else if (kind === "past_attendees") onChange({ kind });
    else onChange({ kind: "all_subscribers" });
  };

  const kinds = lockedEventId
    ? KINDS.filter((k) => k.kind === "event_ticket_holders" || k.kind === "all_subscribers")
    : KINDS;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[#8C92A0]">Audience</span>
        <span
          className="flex items-center gap-1 text-[12px] font-semibold tabular-nums text-[#34D399]"
          aria-live="polite"
        >
          <Users size={12} />
          {error
            ? "—"
            : preview
              ? `${preview.unique} ${preview.unique === 1 ? "person" : "people"} will get this`
              : "Counting…"}
        </span>
      </div>

      {value.kind === "fan_ids" ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2.5 text-[12px] text-[#C8CDD8]">
          <span>
            {value.fan_ids.length === 1
              ? "1 selected person"
              : `${value.fan_ids.length} selected people`}
          </span>
          <button
            type="button"
            onClick={() => {
              const eventId =
                lockedEventId ||
                selectableEvents.find((e) => e.status === "Live")?.id ||
                selectableEvents[0]?.id;
              onChange(
                eventId
                  ? { kind: "event_ticket_holders", event_id: eventId }
                  : { kind: "all_subscribers" },
              );
            }}
            className="shrink-0 font-semibold text-[#F5A524]"
          >
            Use another audience
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {kinds.map((item) => (
              <button
                key={item.kind}
                type="button"
                title={item.hint}
                aria-pressed={value.kind === item.kind}
                onClick={() => setKind(item.kind)}
                className={`min-h-[40px] rounded-xl border px-2 text-[12px] font-semibold transition-colors ${
                  value.kind === item.kind
                    ? "border-[#F5A524]/50 bg-[#232734] text-[#F5A524]"
                    : "border-white/[0.08] bg-[#0B0C10] text-[#8C92A0] hover:text-[#F0F1F5]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {value.kind === "event_ticket_holders" && (
            <div className="grid gap-2 sm:grid-cols-2">
              {!lockedEventId && !hideEventSelect && (
                <select
                  aria-label="Event"
                  value={value.event_id}
                  onChange={(e) => onChange({ ...value, event_id: e.target.value })}
                  className="co-input py-2.5 text-[13px]"
                >
                  {selectableEvents.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name} ({ev.status})
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="Check-in"
                value={value.checked_in == null ? "any" : value.checked_in ? "in" : "out"}
                onChange={(e) =>
                  onChange({
                    ...value,
                    checked_in: e.target.value === "any" ? null : e.target.value === "in",
                  })
                }
                className="co-input py-2.5 text-[13px]"
              >
                <option value="any">Everyone with a ticket</option>
                <option value="in">Only checked in</option>
                <option value="out">Not checked in yet</option>
              </select>
            </div>
          )}

          {value.kind === "repeat_buyers" && (
            <select
              aria-label="Minimum events"
              value={value.min_orders || 2}
              onChange={(e) => onChange({ ...value, min_orders: Number(e.target.value) })}
              className="co-input py-2.5 text-[13px]"
            >
              {[2, 3, 5].map((n) => (
                <option key={n} value={n}>
                  Bought for {n}+ events
                </option>
              ))}
            </select>
          )}
        </>
      )}

      {error ? (
        <p className="text-[11px] text-[#F87171]">{error}</p>
      ) : preview && preview.unique === 0 ? (
        <div
          className="space-y-2 rounded-xl border border-white/[0.08] bg-[#0B0C10] p-3 text-[12px] text-[#C8CDD8]"
          role="status"
        >
          <p>{nobodyReason(value, preview, channel)}</p>
          {other && onSuggestChannel && (
            <button
              type="button"
              onClick={() => onSuggestChannel(other.channel)}
              className="font-semibold text-[#F5A524]"
            >
              Send by {other.channel === "sms" ? "SMS" : "email"} instead · {other.count}{" "}
              {other.count === 1 ? "person" : "people"} can get it
            </button>
          )}
        </div>
      ) : preview && preview.matched > preview.unique ? (
        <p className="text-[11px] text-[#676C7A]">
          {preview.matched - preview.unique} more match but haven't opted in to{" "}
          {channel === "both" ? "SMS or email" : channel === "sms" ? "SMS" : "email"}.
        </p>
      ) : null}
    </div>
  );
}

const channelWord = (channel: "sms" | "email" | "both") =>
  channel === "both" ? "SMS or email" : channel === "sms" ? "SMS" : "email";

/** Why nobody in the audience can get this message, in plain words. */
export function nobodyReason(
  value: AudienceDefinition,
  preview: AudiencePreview,
  channel: "sms" | "email" | "both",
) {
  if (preview.matched > 0) {
    const contact =
      channel === "sms"
        ? "a mobile number"
        : channel === "email"
          ? "an email address"
          : "a contact";
    return `${preview.matched} ${preview.matched === 1 ? "person matches" : "people match"}, but none of them have opted in to ${channelWord(channel)} with ${contact} on file.`;
  }
  switch (value.kind) {
    case "event_ticket_holders":
      return value.checked_in === true
        ? "Nobody has checked in at this event yet."
        : value.checked_in === false
          ? "Everyone with a ticket has already checked in."
          : "Nobody has a ticket to this event yet. Ticket buyers and RSVPs join this audience automatically.";
    case "past_attendees":
      return "Nobody has checked in at a show yet. People join this audience when their ticket is scanned.";
    case "repeat_buyers":
      return `No fan has bought tickets for ${value.min_orders || 2} or more events yet.`;
    case "fan_ids":
      return `The selected people can't be reached by ${channelWord(channel)}.`;
    default:
      return "No fans yet. People are added when they buy tickets or RSVP, and can opt in to messages then.";
  }
}
