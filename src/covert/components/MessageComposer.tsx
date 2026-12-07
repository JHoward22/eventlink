import React, { useRef } from "react";
import { Mail, MessageSquare, Send } from "lucide-react";
import type { Event } from "../types";
import {
  MERGE_FIELDS,
  REFUND_FIELD,
  renderTemplate,
  sampleVariables,
  smsParts,
} from "../messaging";

export type MessageChannel = "sms" | "email" | "both";

/**
 * One composer for blasts, automations and direct messages. It always saves the raw template
 * ({{first_name}} stays as written); the outbox fills fields for each person when it sends.
 */
export function MessageComposer({
  channel,
  onChannel,
  subject,
  onSubject,
  message,
  onMessage,
  sampleEvent,
  sampleName,
  channels = ["sms", "email", "both"],
  includeRefundField = false,
  showPreview = true,
  placeholder = "Write your message…",
}: {
  channel: MessageChannel;
  onChannel?: (channel: MessageChannel) => void;
  subject: string;
  onSubject: (subject: string) => void;
  message: string;
  onMessage: (message: string) => void;
  sampleEvent?: Event | undefined;
  sampleName?: string;
  channels?: MessageChannel[];
  includeRefundField?: boolean;
  showPreview?: boolean;
  placeholder?: string;
}) {
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const vars = sampleVariables(sampleEvent, sampleName);
  const preview = renderTemplate(message, vars);
  const previewSubject = renderTemplate(subject, vars);
  const fields = includeRefundField ? [...MERGE_FIELDS, REFUND_FIELD] : MERGE_FIELDS;
  const usesEmail = channel !== "sms";
  const usesSms = channel !== "email";

  const insertField = (key: string) => {
    const token = `{{${key}}}`;
    const el = bodyRef.current;
    if (!el) {
      onMessage(`${message}${message && !message.endsWith(" ") ? " " : ""}${token}`);
      return;
    }
    const start = el.selectionStart ?? message.length;
    const end = el.selectionEnd ?? message.length;
    const next = `${message.slice(0, start)}${token}${message.slice(end)}`;
    onMessage(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  return (
    <div className="space-y-3">
      {onChannel && channels.length > 1 && (
        <div className="space-y-1.5">
          <span className="block text-[11px] font-semibold text-[#8C92A0]">Send by</span>
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Channel">
            {channels.map((id) => {
              const Icon = id === "sms" ? MessageSquare : id === "email" ? Mail : Send;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={channel === id}
                  onClick={() => onChannel(id)}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-2 text-[12px] font-semibold transition-colors ${
                    channel === id
                      ? "border-[#F5A524]/50 bg-[#232734] text-[#F5A524]"
                      : "border-white/[0.08] bg-[#0B0C10] text-[#8C92A0] hover:text-[#F0F1F5]"
                  }`}
                >
                  <Icon size={13} />
                  {id === "sms" ? "SMS" : id === "email" ? "Email" : "Both"}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {usesEmail && (
        <label className="block space-y-1">
          <span className="block text-[11px] font-semibold text-[#8C92A0]">Email subject</span>
          <input
            value={subject}
            onChange={(e) => onSubject(e.target.value)}
            placeholder="e.g. Doors at 7 tonight for {{event_name}}"
            className="co-input py-2.5 text-[13px]"
          />
        </label>
      )}

      <label className="block space-y-1">
        <span className="flex items-center justify-between text-[11px] font-semibold text-[#8C92A0]">
          <span>Message</span>
          {usesSms && (
            <span className="font-normal tabular-nums">
              {preview.length} chars · {smsParts(preview)} SMS{" "}
              {smsParts(preview) === 1 ? "part" : "parts"}
            </span>
          )}
        </span>
        <textarea
          ref={bodyRef}
          value={message}
          onChange={(e) => onMessage(e.target.value)}
          rows={4}
          placeholder={placeholder}
          className="co-input resize-y text-[13px] leading-relaxed"
        />
      </label>

      <div className="flex flex-wrap gap-1.5" aria-label="Insert a field">
        {fields.map((field) => (
          <button
            key={field.key}
            type="button"
            onClick={() => insertField(field.key)}
            className="whitespace-nowrap rounded-lg border border-white/[0.08] bg-[#0B0C10] px-2.5 py-1 text-[11px] font-medium text-[#C8CDD8] hover:border-[#F5A524]/50 hover:text-[#F0F1F5]"
          >
            + {field.label}
          </button>
        ))}
      </div>

      {showPreview && (
        <div className="space-y-2 rounded-2xl border border-white/[0.08] bg-[#101218] p-3.5">
          <div className="flex items-center justify-between text-[11px] text-[#8C92A0]">
            <span className="font-semibold text-[#F5A524]">Preview</span>
            <span>
              As {vars.first_name}
              {sampleEvent ? ` · ${sampleEvent.name}` : ""}
            </span>
          </div>
          {usesEmail && (
            <p className="border-b border-white/[0.06] pb-2 text-[13px] font-semibold text-[#F0F1F5]">
              {previewSubject || <span className="text-[#676C7A]">Add a subject line</span>}
            </p>
          )}
          <div className="break-words rounded-2xl rounded-tl-sm bg-[#1C212E] px-4 py-3 text-[13px] leading-relaxed text-[#ECEEF2]">
            {preview || (
              <span className="text-[#676C7A]">Your message appears here as you type.</span>
            )}
          </div>
          <p className="text-[10px] text-[#676C7A]">Each person sees their own name and details.</p>
        </div>
      )}
    </div>
  );
}
