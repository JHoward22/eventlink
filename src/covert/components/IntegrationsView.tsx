import React, { useEffect, useState } from "react";
import { AlertTriangle, Check, CreditCard, ExternalLink, Mail, MessageSquare, Send, ShieldCheck, Unplug } from "lucide-react";
import type { ConnectEmailInput, IntegrationConnection, IntegrationsStatus } from "../types";
import { getTicketingService } from "../services";
import { MobileHeader, MobileScreen, RevealStack, StickySectionHeader } from "./MobileShell";
import { HelpButton } from "./HelpButton";
import { formatDay } from "../dates";

const card = "rounded-2xl border border-white/[0.07] bg-[#111] p-4";
const PROVIDER_LABEL: Record<IntegrationConnection["provider"], string> = {
  resend: "Resend",
  sendgrid: "SendGrid",
  twilio: "Twilio",
};

function ago(iso: string | null | undefined) {
  if (!iso) return "never";
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : formatDay(iso);
}

const errorText = (cause: unknown, fallback: string) => (cause instanceof Error ? cause.message : fallback);

/**
 * Settings › Integrations (managers). The team connects its own Stripe (payouts), email (Resend or
 * SendGrid) and SMS (Twilio) accounts. Every connection is checked with the provider before it's
 * saved, a test message proves it, and keys are kept server-side only. Without a team account,
 * messages use the platform's default when there is one.
 */
export function IntegrationsView({
  onBack,
  bottomNav,
  canManageMoney,
}: {
  onBack?: (() => void) | undefined;
  bottomNav?: React.ReactNode;
  /** Managers with finance access connect Stripe. */
  canManageMoney: boolean;
}) {
  const service = getTicketingService();
  const [status, setStatus] = useState<IntegrationsStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const reload = () =>
    service
      .getIntegrations()
      .then((next) => {
        setStatus(next);
        setLoadError(null);
      })
      .catch((cause) => setLoadError(errorText(cause, "Integrations couldn't load.")));

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service]);

  const email = status?.integrations.find((i) => i.channel === "email") || null;
  const sms = status?.integrations.find((i) => i.channel === "sms") || null;

  return (
    <MobileScreen header={<MobileHeader title="Integrations" onBack={onBack} />} bottomBar={bottomNav}>
      <RevealStack className="max-w-[680px] space-y-5 pb-8">
        <HelpButton title="Integrations" label="How integrations work">
          <p>Connect your team’s own accounts. Ticket sales pay out to your Stripe account, and ticket emails, campaigns and automations go out through your email and Twilio accounts.</p>
          <p>Every key is checked with the provider before it’s saved, stored encrypted and never shown again. Change account replaces it; Disconnect deletes it.</p>
          <p>Without your own email or Twilio account, messages use the platform’s default if there is one.</p>
        </HelpButton>

        {loadError && (
          <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
            {loadError}
          </p>
        )}
        {!status && !loadError && (
          <div className="flex justify-center py-10">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#F5A524]/25 border-t-[#F5A524]" />
          </div>
        )}

        {status && (
          <>
            <DeliveryBanner status={status} />

            {canManageMoney && (
              <section className="space-y-2">
                <StickySectionHeader label="Payments" />
                <StripeCard status={status} />
              </section>
            )}

            <section className="space-y-2">
              <StickySectionHeader label="Messaging" />
              <EmailCard connection={email} platform={status.platform.email} onChange={setStatus} />
              <SmsCard connection={sms} platform={status.platform.sms} onChange={setStatus} />
            </section>

            {status.checklist && (
              <section className="space-y-2">
                <StickySectionHeader label="Platform setup (only you see this)" />
                <div className={`${card} space-y-2`}>
                  {status.checklist.map((item) => (
                    <div key={item.key} className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${
                          item.done ? "bg-emerald-400/15 text-emerald-300" : "bg-[#F5A524]/15 text-[#F5A524]"
                        }`}
                      >
                        {item.done ? <Check size={12} /> : <AlertTriangle size={11} />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] text-white">{item.label}</span>
                        {item.detail && <span className="block text-[11px] text-white/40">{item.detail}</span>}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </RevealStack>
    </MobileScreen>
  );
}

function DeliveryBanner({ status }: { status: IntegrationsStatus }) {
  const d = status.delivery;
  const stale = !d?.lastRunAt || Date.now() - new Date(d.lastRunAt).getTime() > 10 * 60 * 1000;
  if (!d?.scheduled || stale) {
    return (
      <div className="flex items-start gap-2.5 rounded-2xl border border-[#F5A524]/25 bg-[#F5A524]/10 p-4 text-[12px] text-white/80" role="status">
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#F5A524]" />
        <span>
          <span className="block font-semibold text-white">Automatic delivery isn't running yet</span>
          Campaigns, automations and ticket emails wait in the queue{d?.pendingJobs ? ` (${d.pendingJobs} waiting)` : ""} until it
          runs. The platform owner finishes this once; Send now still sends right away.
        </span>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-[12px] text-emerald-200" role="status">
      <Check size={16} className="mt-0.5 shrink-0" />
      <span>
        Delivery is running · last run {ago(d.lastRunAt)}
        {d.pendingJobs ? ` · ${d.pendingJobs} waiting` : ""}
        {d.lastFailed ? ` · ${d.lastFailed} failed last run (${d.lastError || "see the connection below"})` : ""}
      </span>
    </div>
  );
}

function StripeCard({ status }: { status: IntegrationsStatus }) {
  const service = getTicketingService();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const account = status.stripeAccount;
  const ready = Boolean(account?.charges_enabled && account.payouts_enabled);
  const open = async (kind: "onboard" | "dashboard") => {
    setBusy(true);
    setError(null);
    try {
      const url = kind === "onboard" ? await service.startPayoutOnboarding() : await service.openPayoutDashboard();
      window.location.assign(url);
    } catch (cause) {
      setError(errorText(cause, "Stripe couldn't be opened. Try again."));
      setBusy(false);
    }
  };
  return (
    <div className={`${card} space-y-3`}>
      <Heading icon={<CreditCard size={17} />} title="Stripe" subtitle="Card payments and payouts to your bank"
        state={ready ? "connected" : account ? "attention" : "off"}
        stateLabel={ready ? "Connected" : account ? "Finish setup" : "Not connected"} />
      {!status.platform.stripe.ready ? (
        <p className="text-[12px] text-white/45">
          Card payments aren't switched on for the platform yet. Free tickets and RSVPs work now; paid tickets open
          once the platform owner turns payments on.
        </p>
      ) : ready ? (
        <p className="text-[12px] text-white/55">
          Paying out to {account?.bank_name || "your bank"}
          {account?.bank_last4 ? ` ····${account.bank_last4}` : ""}. Balances and withdrawals are in Finances.
        </p>
      ) : (
        <p className="text-[12px] text-white/55">
          {account
            ? account.disabled_reason || account.requirements_due?.length
              ? "Stripe needs a few more details before you can take payments."
              : "Finish the Stripe form to start taking payments."
            : "Connect a Stripe account so ticket money lands in your own balance. It takes a few minutes."}
        </p>
      )}
      {error && <p className="text-[12px] text-red-300" role="alert">{error}</p>}
      {status.platform.stripe.ready && (
        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
          {!ready && (
            <ActionButton primary disabled={busy} onClick={() => void open("onboard")}>
              {account ? "Finish Stripe setup" : "Connect Stripe"} <ExternalLink size={14} />
            </ActionButton>
          )}
          {account && (
            <ActionButton disabled={busy} onClick={() => void open("dashboard")}>
              Open Stripe <ExternalLink size={14} />
            </ActionButton>
          )}
        </div>
      )}
    </div>
  );
}

function EmailCard({
  connection,
  platform,
  onChange,
}: {
  connection: IntegrationConnection | null;
  platform: IntegrationsStatus["platform"]["email"];
  onChange: (status: IntegrationsStatus) => void;
}) {
  const service = getTicketingService();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<ConnectEmailInput>({ provider: "resend", apiKey: "", fromEmail: "", fromName: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const showForm = editing || !connection;

  const connect = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      onChange(await service.connectEmailIntegration(form));
      setEditing(false);
      setForm((f) => ({ ...f, apiKey: "" }));
      setNotice("Connected. Send yourself a test to be sure.");
    } catch (cause) {
      setError(errorText(cause, "That didn't connect. Check the key and try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${card} space-y-3`}>
      <Heading icon={<Mail size={17} />} title="Email" subtitle="Ticket emails, campaigns and automations"
        state={connection ? (connection.status === "error" ? "attention" : "connected") : platform ? "platform" : "off"}
        stateLabel={connection ? (connection.status === "error" ? "Needs attention" : `${PROVIDER_LABEL[connection.provider]}`) : platform ? "Platform default" : "Not connected"} />
      {connection ? (
        <ConnectionSummary connection={connection} lines={[
          `From ${connection.config.fromName ? `${connection.config.fromName} <${connection.config.fromEmail}>` : connection.config.fromEmail}`,
        ]} />
      ) : (
        <p className="text-[12px] text-white/55">
          {platform
            ? `Emails go out from the platform's address (${platform.fromEmail}) until you connect your own.`
            : "No email account yet: ticket emails and email campaigns can't send until you connect one."}
        </p>
      )}
      {connection && !editing && (
        <TestAndManage channel="email" placeholder="you@example.com" onChange={onChange}
          onEdit={() => setEditing(true)} setNotice={setNotice} setError={setError} />
      )}
      {showForm && (
        <div className="space-y-2.5 border-t border-white/[0.06] pt-3">
          <div role="radiogroup" aria-label="Email provider" className="grid grid-cols-2 gap-1 rounded-full bg-white/[0.05] p-1">
            {(["resend", "sendgrid"] as const).map((provider) => (
              <button key={provider} type="button" role="radio" aria-checked={form.provider === provider}
                onClick={() => setForm((f) => ({ ...f, provider }))}
                className={`min-h-9 rounded-full text-[13px] font-semibold ${form.provider === provider ? "bg-[#F5A524] text-black" : "text-white/60"}`}>
                {PROVIDER_LABEL[provider]}
              </button>
            ))}
          </div>
          <Steps items={form.provider === "resend"
            ? ["In Resend, add and verify your domain (Domains).", "Create an API key with sending access (API Keys).", "Paste it here with the address emails come from."]
            : ["In SendGrid, verify your domain or sender (Settings › Sender Authentication).", "Create an API key with Mail Send access (Settings › API Keys).", "Paste it here with the address emails come from."]}
            link={form.provider === "resend" ? "https://resend.com/api-keys" : "https://app.sendgrid.com/settings/api_keys"} />
          <Input label="API key" name="email-api-key" type="password" value={form.apiKey} autoComplete="off"
            placeholder={form.provider === "resend" ? "re_…" : "SG.…"} onChange={(apiKey) => setForm((f) => ({ ...f, apiKey }))} />
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Input label="From name" name="email-from-name" value={form.fromName} placeholder="Your team name"
              onChange={(fromName) => setForm((f) => ({ ...f, fromName }))} />
            <Input label="From address" name="email-from" type="email" value={form.fromEmail} placeholder="tickets@yourdomain.com"
              onChange={(fromEmail) => setForm((f) => ({ ...f, fromEmail }))} />
          </div>
          <div className="flex gap-2">
            <ActionButton primary disabled={busy || !form.apiKey.trim() || !form.fromEmail.trim()} onClick={() => void connect()}>
              {busy ? "Checking…" : connection ? "Save" : "Connect email"}
            </ActionButton>
            {connection && <ActionButton onClick={() => setEditing(false)}>Cancel</ActionButton>}
          </div>
        </div>
      )}
      <Feedback notice={notice} error={error} />
    </div>
  );
}

function SmsCard({
  connection,
  platform,
  onChange,
}: {
  connection: IntegrationConnection | null;
  platform: IntegrationsStatus["platform"]["sms"];
  onChange: (status: IntegrationsStatus) => void;
}) {
  const service = getTicketingService();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ accountSid: "", authToken: "", from: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const showForm = editing || !connection;

  const connect = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      onChange(await service.connectSmsIntegration(form));
      setEditing(false);
      setForm((f) => ({ ...f, authToken: "" }));
      setNotice("Connected. Text yourself a test to be sure.");
    } catch (cause) {
      setError(errorText(cause, "That didn't connect. Check the details and try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${card} space-y-3`}>
      <Heading icon={<MessageSquare size={17} />} title="SMS · Twilio" subtitle="Text campaigns and automations"
        state={connection ? (connection.status === "error" ? "attention" : "connected") : platform ? "platform" : "off"}
        stateLabel={connection ? (connection.status === "error" ? "Needs attention" : "Twilio") : platform ? "Platform default" : "Not connected"} />
      {connection ? (
        <ConnectionSummary connection={connection} lines={[
          `From ${connection.config.from}`,
          `Account ${connection.config.accountSid}${connection.config.accountName ? ` · ${connection.config.accountName}` : ""}`,
        ]} />
      ) : (
        <p className="text-[12px] text-white/55">
          {platform
            ? `Texts go out from the platform's number (${platform.from}) until you connect your own.`
            : "No Twilio account yet: text campaigns and automations can't send until you connect one."}
        </p>
      )}
      {connection && !editing && (
        <TestAndManage channel="sms" placeholder="+15551234567" onChange={onChange}
          onEdit={() => setEditing(true)} setNotice={setNotice} setError={setError} />
      )}
      {showForm && (
        <div className="space-y-2.5 border-t border-white/[0.06] pt-3">
          <Steps items={[
            "In the Twilio Console, copy the Account SID and Auth Token (Account info).",
            "Buy or pick a number that can send SMS, or use a Messaging Service (MG…).",
            "Texting US numbers needs A2P 10DLC registration in Twilio first.",
          ]} link="https://console.twilio.com" />
          <Input label="Account SID" name="twilio-sid" value={form.accountSid} placeholder="AC…" autoComplete="off"
            onChange={(accountSid) => setForm((f) => ({ ...f, accountSid }))} />
          <Input label="Auth Token" name="twilio-token" type="password" value={form.authToken} autoComplete="off"
            onChange={(authToken) => setForm((f) => ({ ...f, authToken }))} />
          <Input label="Send from" name="twilio-from" value={form.from} placeholder="+15551234567 or MG…"
            onChange={(from) => setForm((f) => ({ ...f, from }))} />
          <div className="flex gap-2">
            <ActionButton primary disabled={busy || !form.accountSid.trim() || !form.authToken.trim() || !form.from.trim()} onClick={() => void connect()}>
              {busy ? "Checking…" : connection ? "Save" : "Connect Twilio"}
            </ActionButton>
            {connection && <ActionButton onClick={() => setEditing(false)}>Cancel</ActionButton>}
          </div>
        </div>
      )}
      <Feedback notice={notice} error={error} />
    </div>
  );
}

function TestAndManage({
  channel,
  placeholder,
  onChange,
  onEdit,
  setNotice,
  setError,
}: {
  channel: "email" | "sms";
  placeholder: string;
  onChange: (status: IntegrationsStatus) => void;
  onEdit: () => void;
  setNotice: (value: string | null) => void;
  setError: (value: string | null) => void;
}) {
  const service = getTicketingService();
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (task: () => Promise<IntegrationsStatus>, done: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      onChange(await task());
      setNotice(done);
    } catch (cause) {
      setError(errorText(cause, "That didn't work. Try again."));
      // The card shows the failure; reload so its status matches.
      void service.getIntegrations().then(onChange).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <input className="co-input text-[13px]" name={`test-${channel}`} aria-label={channel === "email" ? "Send a test email to" : "Send a test text to"}
          type={channel === "email" ? "email" : "tel"} placeholder={placeholder} value={to} onChange={(e) => setTo(e.target.value)} />
        <ActionButton disabled={busy || !to.trim()}
          onClick={() => void run(() => service.testIntegration(channel, to.trim()), `Test sent to ${to.trim()}.`)}>
          <Send size={14} /> Send test
        </ActionButton>
      </div>
      <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
        <ActionButton onClick={onEdit}>Change account</ActionButton>
        <ActionButton disabled={busy} onClick={() => {
          if (window.confirm(`Disconnect this ${channel === "email" ? "email account" : "Twilio account"}? Its key is deleted.`)) {
            void run(() => service.disconnectIntegration(channel), "Disconnected.");
          }
        }}>
          <Unplug size={14} /> Disconnect
        </ActionButton>
      </div>
    </div>
  );
}

function ConnectionSummary({ connection, lines }: { connection: IntegrationConnection; lines: string[] }) {
  return (
    <div className="space-y-0.5 text-[12px] text-white/60">
      {lines.map((line) => (
        <p key={line} className="truncate">{line}</p>
      ))}
      <p className="text-white/35">
        Checked {ago(connection.verifiedAt)}
        {connection.connectedBy ? ` by ${connection.connectedBy}` : ""} · last test {ago(connection.lastTestAt)}
      </p>
      {connection.config.note && <p className="text-white/40">{connection.config.note}</p>}
      {connection.status === "error" && connection.lastError && (
        <p className="rounded-lg bg-red-500/10 p-2 text-red-300" role="alert">{connection.lastError}</p>
      )}
    </div>
  );
}

function Heading({ icon, title, subtitle, state, stateLabel }: {
  icon: React.ReactNode; title: string; subtitle: string;
  state: "connected" | "attention" | "platform" | "off"; stateLabel: string;
}) {
  const tone = {
    connected: "bg-emerald-400/10 text-emerald-300",
    attention: "bg-red-500/10 text-red-300",
    platform: "bg-white/[0.06] text-white/60",
    off: "bg-[#F5A524]/10 text-[#F5A524]",
  }[state];
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/[0.05] text-white/80">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold text-white">{title}</span>
        <span className="block truncate text-[11px] text-white/40">{subtitle}</span>
      </span>
      <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${tone}`}>
        {state === "connected" && <ShieldCheck size={11} className="mr-1 inline" />}
        {stateLabel}
      </span>
    </div>
  );
}

/** Where to find the keys: behind a help button instead of always on screen. */
function Steps({ items, link }: { items: string[]; link: string }) {
  return (
    <HelpButton title="Where to find these" label="Where do I find these?">
      <ol className="list-decimal space-y-1 pl-5">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ol>
      <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-[#F5A524]">
        Open the provider <ExternalLink size={12} />
      </a>
    </HelpButton>
  );
}

function Input({ label, name, value, onChange, type = "text", placeholder, autoComplete }: {
  label: string; name: string; value: string; onChange: (value: string) => void;
  type?: string; placeholder?: string; autoComplete?: string;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-[12px] font-medium text-white/50">{label}</span>
      <input className="co-input" name={name} type={type} value={value} placeholder={placeholder}
        autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function ActionButton({ children, onClick, disabled, primary }: {
  children: React.ReactNode; onClick: () => void; disabled?: boolean; primary?: boolean;
}) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className={`flex min-h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] co-press px-4 text-[13px] font-semibold disabled:opacity-40 ${
        primary ? "bg-[#F5A524] text-black" : "border border-white/10 text-white/80 hover:bg-white/[0.06]"
      }`}>
      {children}
    </button>
  );
}

function Feedback({ notice, error }: { notice: string | null; error: string | null }) {
  if (error) return <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">{error}</p>;
  if (notice) return <p className="flex items-center gap-1.5 text-[12px] text-emerald-300" role="status"><Check size={14} /> {notice}</p>;
  return null;
}
