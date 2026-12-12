import {
  authenticatedClient,
  corsHeaders,
  errorResponse,
  json,
  requestedOrg,
  serviceClient,
} from "../_shared/http.ts";
import { publicPart, sha256, signCredential } from "../_shared/credentials.ts";
import {
  canDeliver,
  deliverEmail,
  deliverSms,
  escapeHtml,
  sendEmail,
  sendSms,
  teamAccounts,
  textToHtml,
  type TeamAccounts,
} from "../_shared/delivery.ts";
import { linksIn, openPixel, trackBase, withTrackedLinks } from "../_shared/tracking.ts";
import { isBlastTrigger, smsSegments, withOptOut } from "../_shared/smsSegments.ts";
import { admittedByPlatform, attendanceCsv, type AdmittedRow } from "../_shared/externalTickets.ts";
import { firstAppUrl, unsubscribeLinks, withUnsubscribe } from "../_shared/unsubscribe.ts";
import QRCode from "npm:qrcode@1.5.4";

type Admin = ReturnType<typeof serviceClient>;

/** A blast text past the organization's monthly texts: not sent (emails still go). */
class MonthlyTextsUsedUp extends Error {
  constructor() {
    super("Texts used up for the month (buy more in Campaigns)");
  }
}

/**
 * Blast texts (campaigns and marketing automations) carry the STOP line and count toward the
 * organization's monthly texts. The segments are reserved before sending; through EventLink's
 * Twilio a text past the allowance is refused (paused), through the team's own Twilio it is only
 * counted. Returns the final text and a release function in case the provider rejects it.
 */
async function reserveBlastText(
  admin: Admin,
  organizationId: string,
  text: string,
  ownAccount: boolean,
) {
  const message = withOptOut(text);
  const segments = smsSegments(message).segments;
  const reserved = await admin.rpc("ticketing_reserve_sms", {
    p_org: organizationId,
    p_segments: segments,
    p_capped: !ownAccount,
  });
  if (reserved.error) throw new Error(reserved.error.message);
  // "included" (the month's texts), "credit" (bought texts), "uncapped" (own Twilio) or "paused".
  const source = String(reserved.data);
  if (source === "paused") throw new MonthlyTextsUsedUp();
  return {
    message,
    release: async () => {
      await admin.rpc("ticketing_release_sms", {
        p_org: organizationId,
        p_segments: segments,
        p_source: source,
      });
    },
  };
}
type Recipient = {
  id?: string;
  fanId: string;
  channel: "email" | "sms";
  destination: string;
  variables: Record<string, string>;
  /** Marketing email only: the fan's unsubscribe token for this organization. */
  unsubscribeToken?: string;
};

/** Who a marketing email is from and where unsubscribing happens, loaded once per organization. */
const footerCache = new Map<string, Promise<{ organizationName: string; postalAddress: string }>>();
function footerFor(admin: Admin, organizationId: string) {
  if (!footerCache.has(organizationId)) {
    footerCache.set(
      organizationId,
      (async () => {
        const [org, settings] = await Promise.all([
          admin.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
          admin
            .from("ticketing_platform_settings")
            .select("postal_address")
            .eq("id", true)
            .maybeSingle(),
        ]);
        return {
          organizationName: String(org.data?.name || ""),
          postalAddress: String(settings.data?.postal_address || ""),
        };
      })(),
    );
  }
  return footerCache.get(organizationId)!;
}

/** Gives every marketing email recipient their unsubscribe token (one database call per batch). */
async function attachUnsubscribeTokens(
  admin: Admin,
  organizationId: string,
  recipients: Recipient[],
) {
  const fans = [...new Set(recipients.filter((r) => r.channel === "email").map((r) => r.fanId))];
  if (!fans.length) return recipients;
  const tokens = await admin.rpc("ticketing_unsubscribe_tokens_for", {
    p_org: organizationId,
    p_fans: fans,
  });
  if (tokens.error) throw tokens.error;
  const map = (tokens.data || {}) as Record<string, string>;
  return recipients.map((r) =>
    r.channel === "email" ? { ...r, unsubscribeToken: map[r.fanId] } : r,
  );
}

/** The footer and List-Unsubscribe headers every marketing email carries. Refuses to send without them. */
async function marketingEmail(
  admin: Admin,
  organizationId: string,
  recipient: Recipient,
  message: { text: string; html: string },
) {
  const appUrl = firstAppUrl(Deno.env.get("TICKETING_PUBLIC_APP_URL") || "");
  const functionsUrl = `${(Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "")}/functions/v1`;
  if (!appUrl)
    throw new Error(
      "Set TICKETING_PUBLIC_APP_URL so marketing emails can carry an unsubscribe link",
    );
  if (!recipient.unsubscribeToken)
    throw new Error("Missing unsubscribe link for a marketing email");
  const footer = await footerFor(admin, organizationId);
  return withUnsubscribe(message, {
    ...footer,
    links: unsubscribeLinks(appUrl, functionsUrl, recipient.unsubscribeToken),
  });
}

const publicAppUrl = () =>
  (Deno.env.get("TICKETING_PUBLIC_APP_URL") || "").trim().replace(/\/$/, "");

/** Fills {{merge_fields}} for one person. Unknown fields become empty, never the raw token. */
export function renderTemplate(template: string, variables: Record<string, string>) {
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_match, key: string) =>
    String(variables[key.toLowerCase()] ?? ""),
  );
}

function variablesFor(recipient: Recipient) {
  const base = publicAppUrl();
  return {
    ...recipient.variables,
    ticket_link: base ? `${base}/tickets` : "",
    event_link:
      base && recipient.variables.event_slug
        ? `${base}/events/${recipient.variables.event_slug}`
        : "",
  };
}

/** Each team's own accounts, loaded once per run. */
const accountCache = new Map<string, Promise<TeamAccounts>>();
function accountsFor(admin: Admin, organizationId: string) {
  if (!accountCache.has(organizationId))
    accountCache.set(organizationId, teamAccounts(admin, organizationId));
  return accountCache.get(organizationId)!;
}

/** A failure through the team's own account shows on its Integrations card. */
async function noteTeamFailure(
  admin: Admin,
  organizationId: string,
  channel: "email" | "sms",
  message: string,
) {
  const accounts = await accountsFor(admin, organizationId);
  if (channel === "email" ? accounts.email : accounts.sms) {
    await admin.rpc("ticketing_note_integration", {
      p_org: organizationId,
      p_channel: channel,
      p_ok: false,
      p_error: message,
      p_test: false,
    });
  }
}

async function sendMessage(
  admin: Admin,
  organizationId: string,
  recipient: Recipient,
  subject: string,
  template: string,
  meta: Record<string, unknown>,
  blast = false,
) {
  const accounts = await accountsFor(admin, organizationId);
  const variables = variablesFor(recipient);
  const message = renderTemplate(template, variables);
  if (recipient.channel === "sms") {
    // Service messages (order, refund, entry, event changes) are never counted or capped.
    if (!blast) return await sendSms(recipient.destination, message, meta, accounts.sms);
    const text = await reserveBlastText(admin, organizationId, message, Boolean(accounts.sms));
    try {
      return await sendSms(recipient.destination, text.message, meta, accounts.sms);
    } catch (error) {
      await text.release();
      throw error;
    }
  }
  const body = blast
    ? await marketingEmail(admin, organizationId, recipient, {
        text: message,
        html: textToHtml(message),
      })
    : { text: message, html: textToHtml(message) };
  return await sendEmail(
    {
      to: recipient.destination,
      subject: renderTemplate(subject, variables) || "An update from EventLink",
      ...body,
      relay: meta,
    },
    accounts.email,
  );
}

/**
 * A campaign message for one person, with results tracking: links become short tracked links,
 * emails carry an open pixel and texts ask Twilio for a delivery report. If tracking can't be set
 * up the message still goes out, just untracked.
 */
async function sendCampaignMessage(
  admin: Admin,
  organizationId: string,
  recipient: Recipient,
  subject: string,
  template: string,
  meta: Record<string, unknown>,
) {
  const accounts = await accountsFor(admin, organizationId);
  const variables = variablesFor(recipient);
  let message = renderTemplate(template, variables);
  const base = trackBase();
  const tracked = Boolean(base && recipient.id);
  if (tracked) {
    const urls = linksIn(message);
    if (urls.length) {
      const links = await admin.rpc("ticketing_track_links", {
        p_recipient: recipient.id,
        p_urls: urls,
      });
      if (!links.error && Array.isArray(links.data)) {
        const keys = new Map(
          (links.data as { url: string; key: string }[]).map((link) => [link.url, link.key]),
        );
        message = withTrackedLinks(message, keys, base);
      }
    }
  }
  if (recipient.channel === "sms") {
    // A campaign is a blast: STOP line, counted, and paused past the monthly texts.
    const text = await reserveBlastText(admin, organizationId, message, Boolean(accounts.sms));
    try {
      return await deliverSms(
        recipient.destination,
        text.message,
        meta,
        accounts.sms,
        tracked ? { statusCallback: `${base}?s=${recipient.id}` } : {},
      );
    } catch (error) {
      await text.release();
      throw error;
    }
  }
  // Campaigns are always marketing: footer, postal address and one-click unsubscribe.
  const body = await marketingEmail(admin, organizationId, recipient, {
    text: message,
    html: textToHtml(message),
  });
  return await deliverEmail(
    {
      to: recipient.destination,
      subject: renderTemplate(subject, variables) || "An update from EventLink",
      ...body,
      html: body.html + (tracked ? openPixel(base, recipient.id!) : ""),
      relay: meta,
    },
    accounts.email,
  );
}

async function dispatchCampaign(admin: Admin, campaignId: string) {
  const batch = await admin.rpc("ticketing_campaign_dispatch_batch", { p_campaign: campaignId });
  if (batch.error) throw batch.error;
  const campaign = batch.data.campaign;
  if (!["queued", "sending"].includes(campaign.status)) return { delivered: 0, failed: 0 };
  await admin
    .from("ticketing_campaigns")
    .update({ status: "sending", updated_at: new Date().toISOString() })
    .eq("id", campaignId);
  let delivered = 0;
  let failed = 0;
  const recipients = await attachUnsubscribeTokens(
    admin,
    campaign.organizationId,
    (batch.data.recipients || []) as Recipient[],
  );
  for (const recipient of recipients) {
    try {
      const { provider, messageId } = await sendCampaignMessage(
        admin,
        campaign.organizationId,
        recipient,
        campaign.subject || "",
        campaign.message,
        { campaignId, eventId: campaign.eventId },
      );
      await admin.from("ticketing_delivery_attempts").insert({
        organization_id: campaign.organizationId,
        campaign_id: campaignId,
        recipient_id: recipient.id,
        fan_id: recipient.fanId,
        channel: recipient.channel,
        provider,
        status: "accepted",
      });
      if (messageId) {
        await admin
          .from("ticketing_campaign_recipients")
          .update({ provider_message_ref: messageId.slice(0, 200) })
          .eq("id", recipient.id);
      }
      // A delivery report may already have arrived; don't overwrite it.
      await admin
        .from("ticketing_campaign_recipients")
        .update({ status: "sent", updated_at: new Date().toISOString() })
        .eq("id", recipient.id)
        .in("status", ["pending", "queued"]);
      delivered += 1;
    } catch (error) {
      if (error instanceof MonthlyTextsUsedUp) {
        // Paused, not failed: no retry; the composer and the campaign show how many were held.
        await admin.from("ticketing_delivery_attempts").insert({
          organization_id: campaign.organizationId,
          campaign_id: campaignId,
          recipient_id: recipient.id,
          fan_id: recipient.fanId,
          channel: recipient.channel,
          provider: "none",
          status: "suppressed",
          error_message: error.message,
        });
        await admin
          .from("ticketing_campaign_recipients")
          .update({ status: "skipped", updated_at: new Date().toISOString() })
          .eq("id", recipient.id);
        continue;
      }
      const message =
        error instanceof Error ? error.message.slice(0, 1000) : "Campaign delivery failed";
      await noteTeamFailure(admin, campaign.organizationId, recipient.channel, message);
      await admin.from("ticketing_delivery_attempts").insert({
        organization_id: campaign.organizationId,
        campaign_id: campaignId,
        recipient_id: recipient.id,
        fan_id: recipient.fanId,
        channel: recipient.channel,
        provider: "none",
        status: "failed",
        error_message: message,
      });
      await admin
        .from("ticketing_campaign_recipients")
        .update({ status: "failed", updated_at: new Date().toISOString() })
        .eq("id", recipient.id);
      failed += 1;
    }
  }
  // Counts come from the recipients (sent, failed, delivered, opens, clicks).
  const stats = await admin.rpc("ticketing_refresh_campaign_stats", { p_campaign: campaignId });
  if (stats.error) throw stats.error;
  const sent = Number((stats.data as { sent?: number }).sent || 0);
  const failedTotal = Number((stats.data as { failed?: number }).failed || 0);
  await admin
    .from("ticketing_campaigns")
    .update({
      status: failedTotal > 0 && sent === 0 ? "failed" : "sent",
      sent_at: new Date().toISOString(),
      last_error:
        failedTotal > 0 ? `${failedTotal} of ${sent + failedTotal} deliveries failed` : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", campaignId);
  return { delivered, failed };
}

/** Sends one automation run. People already sent on an earlier attempt are left out by the
 * database, so a retry after a partial failure never messages anyone twice. */
async function dispatchAutomation(admin: Admin, runId: string) {
  const begin = await admin.rpc("ticketing_begin_automation_run", { p_run: runId });
  if (begin.error) throw begin.error;
  const run = begin.data;
  if (run.status !== "processing") return { delivered: 0, failed: 0 };
  let delivered = 0;
  let failed = 0;
  let lastError = "";
  const blast = isBlastTrigger(String(run.triggerKind || ""));
  const recipients = blast
    ? await attachUnsubscribeTokens(
        admin,
        run.organizationId,
        (run.recipients || []) as Recipient[],
      )
    : ((run.recipients || []) as Recipient[]);
  for (const recipient of recipients) {
    try {
      const provider = await sendMessage(
        admin,
        run.organizationId,
        recipient,
        run.subject || "",
        run.template,
        {
          automationRunId: runId,
          trigger: run.triggerKind,
          eventId: run.eventId,
        },
        blast,
      );
      await admin.from("ticketing_delivery_attempts").insert({
        organization_id: run.organizationId,
        automation_run_id: runId,
        fan_id: recipient.fanId,
        channel: recipient.channel,
        provider,
        status: "accepted",
      });
      delivered += 1;
    } catch (error) {
      if (error instanceof MonthlyTextsUsedUp) {
        await admin.from("ticketing_delivery_attempts").insert({
          organization_id: run.organizationId,
          automation_run_id: runId,
          fan_id: recipient.fanId,
          channel: recipient.channel,
          provider: "none",
          status: "suppressed",
          error_message: error.message,
        });
        continue;
      }
      lastError =
        error instanceof Error ? error.message.slice(0, 1000) : "Automation delivery failed";
      await noteTeamFailure(admin, run.organizationId, recipient.channel, lastError);
      await admin.from("ticketing_delivery_attempts").insert({
        organization_id: run.organizationId,
        automation_run_id: runId,
        fan_id: recipient.fanId,
        channel: recipient.channel,
        provider: "none",
        status: "failed",
        error_message: lastError,
      });
      failed += 1;
    }
  }
  const finish = await admin.rpc("ticketing_finish_automation_run", {
    p_run: runId,
    p_delivered: delivered,
    p_failed: failed,
    p_error: lastError || null,
  });
  if (finish.error) throw finish.error;
  return { delivered, failed };
}

type Entitlement = { code: string; name: string; entitlement_kind: string };

type Pass = {
  id: string;
  eventId: string;
  attendeeName: string;
  admissionNumber: number;
  credential: string;
  entitlements: { code: string; name: string; kind: string; quantity: number }[];
};

/** The tickets email: one scannable QR code per ticket, attached inline so it works offline. */
async function orderEmail(
  admin: Admin,
  order: { email: string; orderId: string; eventId: string; buyerName: string; passes: Pass[] },
) {
  const { data: workspace } = await admin
    .from("events")
    .select("data")
    .eq("id", order.eventId)
    .maybeSingle();
  const details = (workspace?.data || {}) as Record<string, unknown>;
  const eventName = String(details.name || "your event");
  const venue = String(details.venue || details.venueName || "");
  const when = String(details.date || details.startDate || "");
  const link = publicAppUrl() ? `${publicAppUrl()}/tickets` : "";
  const firstName = order.buyerName.split(" ")[0] || "there";
  const attachments = await Promise.all(
    order.passes.map(async (pass, index) => ({
      filename: `ticket-${index + 1}.png`,
      content: (
        await QRCode.toDataURL(pass.credential, {
          margin: 1,
          width: 360,
          errorCorrectionLevel: "M",
        })
      ).split(",")[1]!,
      contentId: `ticket-${index + 1}`,
      contentType: "image/png",
    })),
  );
  const lines = order.passes.map(
    (pass, index) =>
      `Ticket ${index + 1}: ${pass.attendeeName || order.buyerName} (#${pass.admissionNumber})` +
      (pass.entitlements.length ? ` · ${pass.entitlements.map((e) => e.name).join(", ")}` : ""),
  );
  const text = [
    `Hi ${firstName},`,
    "",
    `You're going to ${eventName}${venue ? ` at ${venue}` : ""}${when ? ` on ${when}` : ""}.`,
    `Show the QR code${order.passes.length > 1 ? "s" : ""} attached to this email at the door.`,
    "",
    ...lines,
    "",
    link ? `Your tickets are also here: ${link}` : "",
    `Order ${order.orderId}`,
  ].join("\n");
  const cards = order.passes
    .map(
      (pass, index) => `
      <div style="border:1px solid #e5e5e5;border-radius:14px;padding:16px;margin:0 0 14px;text-align:center">
        <p style="margin:0 0 4px;font-weight:700">${escapeHtml(pass.attendeeName || order.buyerName)}</p>
        <p style="margin:0 0 12px;color:#666;font-size:13px">Ticket ${index + 1} · Admission #${pass.admissionNumber}${
          pass.entitlements.length
            ? ` · ${escapeHtml(pass.entitlements.map((e) => e.name).join(", "))}`
            : ""
        }</p>
        <img src="cid:ticket-${index + 1}" width="220" height="220" alt="Ticket ${index + 1} QR code" style="display:block;margin:0 auto" />
      </div>`,
    )
    .join("");
  const html = `
    <div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:0 auto;color:#111">
      <h1 style="font-size:22px;margin:0 0 6px">You're going to ${escapeHtml(eventName)}</h1>
      <p style="margin:0 0 18px;color:#555">${escapeHtml([venue, when].filter(Boolean).join(" · "))}</p>
      <p style="margin:0 0 18px">Hi ${escapeHtml(firstName)}, show ${order.passes.length > 1 ? "these codes" : "this code"} at the door.</p>
      ${cards}
      ${link ? `<p style="margin:18px 0"><a href="${escapeHtml(link)}" style="background:#F5A524;color:#111;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:700">View my tickets</a></p>` : ""}
      <p style="color:#999;font-size:12px">Order ${escapeHtml(order.orderId)}</p>
    </div>`;
  return {
    to: order.email,
    subject: `Your tickets for ${eventName}`,
    text,
    html,
    attachments,
    relay: {
      template: "eventlink-ticket-delivery",
      data: { orderId: order.orderId, eventId: order.eventId, passes: order.passes },
    },
  };
}

const base64Utf8 = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

/**
 * After the event: everyone let in, by platform, to the organization's owners and managers, with a
 * CSV of each admission (name, platform, order number, ticket type, time, staff). Through the team's
 * own email account if they connected one.
 */
async function sendAttendanceReport(admin: Admin, organizationId: string, eventId: string) {
  if (!eventId) throw new Error("attendance_report job is missing its event");
  const report = await admin.rpc("ticketing_attendance_report", { p_event: eventId });
  if (report.error) throw report.error;
  const data = report.data as {
    event: { name: string; date: string; venue: string } | null;
    recipients: string[];
    admitted: AdmittedRow[];
  };
  if (!data.recipients.length) return;
  const accounts = await accountsFor(admin, organizationId);
  if (!canDeliver("email", accounts)) {
    throw new Error(
      "Email delivery is not set up. Connect an email account in Settings › Integrations.",
    );
  }
  const name = data.event?.name || "Your event";
  const totals = admittedByPlatform(data.admitted);
  const lines = totals.map((t) => `${t.label}: ${t.count}`);
  const text = [
    `Attendance for ${name}${data.event?.date ? ` (${data.event.date})` : ""}`,
    "",
    `${data.admitted.length} ${data.admitted.length === 1 ? "person" : "people"} let in.`,
    ...lines,
    "",
    "The attached file lists everyone scanned in, with platform, order number, time and staff.",
    "EventLink's scan log is your record; nothing was changed on Eventbrite or Posh.",
  ].join("\n");
  const html = `<p><strong>Attendance for ${escapeHtml(name)}</strong>${
    data.event?.date ? ` (${escapeHtml(data.event.date)})` : ""
  }</p><p>${data.admitted.length} ${data.admitted.length === 1 ? "person" : "people"} let in.</p><ul>${totals
    .map((t) => `<li>${escapeHtml(t.label)}: ${t.count}</li>`)
    .join(
      "",
    )}</ul><p>The attached file lists everyone scanned in, with platform, order number, time and staff. EventLink's scan log is your record; nothing was changed on Eventbrite or Posh.</p>`;
  const filename = `attendance-${(data.event?.date || "event").replace(/[^0-9A-Za-z-]/g, "")}.csv`;
  const attachment = {
    filename,
    content: base64Utf8(attendanceCsv(data.admitted)),
    contentType: "text/csv",
  };
  for (const to of data.recipients) {
    await deliverEmail(
      { to, subject: `Attendance: ${name}`, text, html, attachments: [attachment] },
      accounts.email,
    );
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const admin = serviceClient();
    // Callers: the every-minute scheduled call (token in Vault, or the legacy secret), or a signed-in
    // manager or full-access staff member who just pressed Send now (so it goes out right away).
    const token = request.headers.get("x-ticketing-dispatch-token") || "";
    const legacy = Deno.env.get("TICKETING_OUTBOX_DISPATCH_TOKEN") || "";
    let allowed = Boolean(token && legacy && token === legacy);
    if (!allowed && token) {
      const valid = await admin.rpc("ticketing_dispatch_token_valid", { p_token: token });
      allowed = valid.data === true;
    }
    // Run totals cover every team, so only the dispatcher and the platform owner see them.
    let showTotals = allowed;
    if (!allowed && request.headers.get("Authorization")) {
      const access = await authenticatedClient(request).rpc("ticketing_my_access", {
        p_org: requestedOrg(request),
      });
      const me = access.data as { level?: string; platformOwner?: boolean } | null;
      allowed = ["owner", "manager", "full"].includes(String(me?.level || ""));
      showTotals = Boolean(me?.platformOwner);
    }
    if (!allowed) throw new Error("Access denied");
    accountCache.clear();
    footerCache.clear();
    // Campaigns due now become jobs (the database also does this every minute).
    await admin.rpc("ticketing_materialize_due_campaigns");
    const jobs = await admin.rpc("ticketing_claim_outbox", { p_limit: 25 });
    if (jobs.error) throw jobs.error;
    let succeeded = 0;
    let failed = 0;
    let lastJobError = "";
    for (const job of jobs.data || []) {
      try {
        if (job.job_kind === "campaign_dispatch" || job.job_kind === "automation_dispatch") {
          const isCampaign = job.job_kind === "campaign_dispatch";
          const id = String(
            (isCampaign ? job.payload?.campaignId : job.payload?.automationRunId) || "",
          );
          if (!id) throw new Error(`${job.job_kind} job is missing its id`);
          const result = isCampaign
            ? await dispatchCampaign(admin, id)
            : await dispatchAutomation(admin, id);
          if (result.failed > 0) throw new Error(`${result.failed} deliveries failed; retrying`);
          await admin
            .from("ticketing_outbox_jobs")
            .update({
              status: "succeeded",
              locked_at: null,
              last_error: null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", job.id);
          succeeded += 1;
          continue;
        }
        if (job.job_kind === "attendance_report") {
          await sendAttendanceReport(
            admin,
            job.organization_id,
            String(job.payload?.eventId || job.event_id || ""),
          );
          await admin
            .from("ticketing_outbox_jobs")
            .update({
              status: "succeeded",
              locked_at: null,
              last_error: null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", job.id);
          succeeded += 1;
          continue;
        }
        if (job.job_kind !== "deliver_order" || !job.order_id)
          throw new Error(`Unsupported outbox job ${job.job_kind}`);
        const orderAccounts = await accountsFor(admin, job.organization_id);
        if (!canDeliver("email", orderAccounts)) {
          throw new Error(
            "Email delivery is not set up. Connect an email account in Settings › Integrations.",
          );
        }
        const privateJwk = JSON.parse(
          Deno.env.get("TICKETING_CREDENTIAL_PRIVATE_JWK") || "",
        ) as JsonWebKey;
        const keyId = Deno.env.get("TICKETING_CREDENTIAL_KEY_ID") || "";
        if (!keyId || !privateJwk.d) throw new Error("Ticket credential signing is not configured");
        await admin.from("ticketing_credential_keys").upsert({
          id: keyId,
          public_jwk: publicPart(privateJwk),
          algorithm: "ES256",
          status: "active",
        });
        const [orderResponse, ticketsResponse] = await Promise.all([
          admin
            .from("ticketing_orders")
            .select("id,event_id,purchaser_snapshot,created_at")
            .eq("id", job.order_id)
            .single(),
          admin
            .from("ticketing_tickets")
            .select(
              "id,event_id,attendee_name,admission_number,status,credential_payload,ticketing_order_items(ticketing_products(ticketing_product_entitlements(quantity,ticketing_entitlements(code,name,entitlement_kind))))",
            )
            .eq("order_id", job.order_id)
            // Refunded or revoked tickets never go out again (resends included).
            .eq("status", "valid"),
        ]);
        if (orderResponse.error) throw orderResponse.error;
        if (ticketsResponse.error) throw ticketsResponse.error;
        const now = Math.floor(Date.now() / 1000);
        const passes: Pass[] = [];
        for (const ticket of ticketsResponse.data || []) {
          let credential = ticket.credential_payload as string | null;
          if (!credential) {
            const nonce = crypto.randomUUID();
            const proposed = await signCredential(
              {
                v: 1,
                kid: keyId,
                eventId: ticket.event_id,
                ticketId: ticket.id,
                nonce,
                iat: now,
                exp: now + 60 * 60 * 24 * 180,
              },
              privateJwk,
            );
            const update = await admin
              .from("ticketing_tickets")
              .update({
                credential_nonce_hash: await sha256(nonce),
                credential_payload: proposed,
              })
              .eq("id", ticket.id)
              .is("credential_payload", null)
              .select("credential_payload")
              .maybeSingle();
            if (update.error) throw update.error;
            if (update.data?.credential_payload) credential = update.data.credential_payload;
            else {
              const raced = await admin
                .from("ticketing_tickets")
                .select("credential_payload")
                .eq("id", ticket.id)
                .single();
              if (raced.error || !raced.data.credential_payload)
                throw raced.error || new Error("Credential issuance failed");
              credential = raced.data.credential_payload;
            }
          }
          // A to-one embed is an object at runtime; the untyped client calls it an array.
          const one = <T>(value: T | T[] | null | undefined) =>
            Array.isArray(value) ? value[0] : value;
          const links =
            one(one(ticket.ticketing_order_items)?.ticketing_products)
              ?.ticketing_product_entitlements || [];
          const entitlements = (
            links as {
              quantity: number;
              ticketing_entitlements: Entitlement | Entitlement[];
            }[]
          ).map((link) => {
            const entitlement = one(link.ticketing_entitlements)!;
            return {
              code: entitlement.code,
              name: entitlement.name,
              kind: entitlement.entitlement_kind,
              quantity: link.quantity,
            };
          });
          passes.push({
            id: ticket.id,
            eventId: ticket.event_id,
            attendeeName: ticket.attendee_name,
            admissionNumber: ticket.admission_number,
            credential: credential!,
            entitlements,
          });
        }
        if (!passes.length) throw new Error("This order has no valid tickets to send");
        const email = String(orderResponse.data.purchaser_snapshot?.email || "");
        if (!email.includes("@")) throw new Error("Order has no deliverable email");
        await sendEmail(
          await orderEmail(admin, {
            email,
            orderId: job.order_id,
            eventId: orderResponse.data.event_id,
            buyerName: String(orderResponse.data.purchaser_snapshot?.name || ""),
            passes,
          }),
          orderAccounts.email,
        );
        await admin
          .from("ticketing_outbox_jobs")
          .update({
            status: "succeeded",
            locked_at: null,
            last_error: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", job.id);
        succeeded += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 1000) : "Delivery failed";
        lastJobError = message;
        await admin
          .from("ticketing_outbox_jobs")
          .update({
            status: "failed",
            locked_at: null,
            last_error: message,
            available_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", job.id);
        failed += 1;
      }
    }
    await admin.rpc("ticketing_refresh_operational_alerts");
    await admin.rpc("ticketing_note_dispatch", {
      p_claimed: (jobs.data || []).length,
      p_succeeded: succeeded,
      p_failed: failed,
      p_error: failed ? lastJobError : null,
    });
    if (!showTotals) return json({ ok: true });
    return json({ claimed: (jobs.data || []).length, succeeded, failed });
  } catch (error) {
    return errorResponse(error);
  }
});
