import { z } from "https://esm.sh/zod@4";
import {
  authenticatedClient,
  authenticatedUser,
  corsHeaders,
  errorResponse,
  json,
  serviceClient,
} from "../_shared/http.ts";
import {
  platformEmailAccount,
  platformSmsAccount,
  sendEmail,
  sendSms,
  teamAccounts,
  textToHtml,
} from "../_shared/delivery.ts";
import { checkResend, checkSendGrid, checkTwilio, IntegrationCheckError } from "../_shared/integrations.ts";
import { stripeConfigured, stripeKeyMode } from "../_shared/stripe.ts";

/**
 * Settings › Integrations. Managers connect their team's own email (Resend or SendGrid) and SMS
 * (Twilio) accounts; every connection is checked with the provider before it's saved, and secrets
 * never come back to the browser. Stripe is connected with Stripe Connect (ticketing-finance).
 * The platform owner also sees the platform's setup checklist.
 */
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({
    action: z.literal("connect_email"),
    provider: z.enum(["resend", "sendgrid"]),
    apiKey: z.string().min(1).max(400),
    fromEmail: z.string().min(3).max(254),
    fromName: z.string().max(80).default(""),
  }),
  z.object({
    action: z.literal("connect_sms"),
    accountSid: z.string().min(1).max(64),
    authToken: z.string().min(1).max(128),
    from: z.string().min(1).max(64),
  }),
  z.object({
    action: z.literal("test"),
    channel: z.enum(["email", "sms"]),
    to: z.string().min(3).max(254),
  }),
  z.object({ action: z.literal("disconnect"), channel: z.enum(["email", "sms"]) }),
]);

type Listed = { organizationId: string; integrations: Record<string, unknown>[] };

const has = (name: string) => Boolean((Deno.env.get(name) || "").trim());

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = await authenticatedUser(request);
    const input = inputSchema.parse(await request.json());
    // Managers only: the database checks it (and names the team) for every action.
    const mine = authenticatedClient(request);
    const listed = await mine.rpc("ticketing_list_integrations");
    if (listed.error) throw new Error("Access denied");
    const org = (listed.data as Listed).organizationId;
    const admin = serviceClient();

    if (input.action === "status") {
      const [health, access, settings, payout] = await Promise.all([
        admin.rpc("ticketing_delivery_health"),
        mine.rpc("ticketing_my_access"),
        admin.from("ticketing_platform_settings").select("stripe_mode").eq("id", true).maybeSingle(),
        admin
          .from("ticketing_payout_accounts")
          .select("stripe_account,charges_enabled,payouts_enabled,details_submitted,requirements_due,disabled_reason,bank_name,bank_last4")
          .eq("organization_id", org)
          .maybeSingle(),
      ]);
      const platformOwner = Boolean((access.data as { platformOwner?: boolean } | null)?.platformOwner);
      const emailDefault = platformEmailAccount();
      const smsDefault = platformSmsAccount();
      const stripeMode = (settings.data as { stripe_mode?: string } | null)?.stripe_mode || "off";
      const platform = {
        email: emailDefault ? { provider: emailDefault.provider, fromEmail: emailDefault.fromEmail } : null,
        sms: smsDefault ? { provider: "twilio", from: smsDefault.from } : null,
        stripe: {
          ready: stripeConfigured() && stripeMode !== "off" && stripeKeyMode() === stripeMode,
          mode: stripeMode,
        },
      };
      const checklist = platformOwner
        ? [
            { key: "stripe_key", label: "Stripe secret key (STRIPE_SECRET_KEY)", done: stripeConfigured(),
              detail: stripeKeyMode() ? `${stripeKeyMode()} key` : "Not set" },
            { key: "stripe_mode", label: "Card payments mode matches the key", done: platform.stripe.ready,
              detail: `Payments are ${stripeMode}` },
            { key: "stripe_webhook", label: "Stripe webhook secret (STRIPE_WEBHOOK_SECRET)", done: has("STRIPE_WEBHOOK_SECRET"), detail: "" },
            { key: "stripe_connect_webhook", label: "Connected-accounts webhook secret (STRIPE_CONNECT_WEBHOOK_SECRET)",
              done: has("STRIPE_CONNECT_WEBHOOK_SECRET"), detail: "" },
            { key: "app_url", label: "Public app address (TICKETING_PUBLIC_APP_URL)", done: has("TICKETING_PUBLIC_APP_URL"), detail: "" },
            { key: "email_default", label: "Default email for teams without their own", done: Boolean(emailDefault),
              detail: emailDefault ? emailDefault.fromEmail : "Optional when every team connects its own" },
            { key: "sms_default", label: "Default SMS for teams without their own", done: Boolean(smsDefault),
              detail: smsDefault ? smsDefault.from : "Optional when every team connects its own" },
            { key: "signing", label: "Ticket QR signing key", done: has("TICKETING_CREDENTIAL_PRIVATE_JWK") && has("TICKETING_CREDENTIAL_KEY_ID"), detail: "" },
            { key: "dispatcher", label: "Delivery runs every minute", done: Boolean((health.data as { scheduled?: boolean } | null)?.scheduled), detail: "" },
          ]
        : null;
      return json({
        organizationId: org,
        integrations: (listed.data as Listed).integrations,
        delivery: health.data,
        platform,
        stripeAccount: payout.data || null,
        checklist,
      });
    }

    if (input.action === "connect_email" || input.action === "connect_sms") {
      try {
        const checked =
          input.action === "connect_sms"
            ? await checkTwilio(input)
            : input.provider === "sendgrid"
              ? await checkSendGrid(input)
              : await checkResend(input);
        const channel = input.action === "connect_sms" ? "sms" : "email";
        const provider = input.action === "connect_sms" ? "twilio" : input.provider;
        const saved = await admin.rpc("ticketing_store_integration", {
          p_org: org,
          p_channel: channel,
          p_provider: provider,
          p_config: checked.config,
          p_secret: checked.secret,
          p_actor: user.id,
        });
        if (saved.error) throw saved.error;
        return json({ ok: true, channel, provider, config: checked.config });
      } catch (error) {
        if (error instanceof IntegrationCheckError) return json({ error: error.message }, 422);
        throw error;
      }
    }

    if (input.action === "test") {
      const accounts = await teamAccounts(admin, org);
      const account = input.channel === "email" ? accounts.email : accounts.sms;
      if (!account) return json({ error: `Connect ${input.channel === "email" ? "an email account" : "Twilio"} first.` }, 422);
      const to = input.to.trim();
      if (input.channel === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        return json({ error: "Enter an email address to send the test to." }, 422);
      }
      if (input.channel === "sms" && !/^\+[1-9]\d{7,14}$/.test(to.replace(/[\s()-]/g, ""))) {
        return json({ error: "Enter a mobile number like +15551234567." }, 422);
      }
      const text = "This is a test from Covert Tickets. Your team's account is connected and messages will go out through it.";
      try {
        if (input.channel === "email") {
          await sendEmail({ to, subject: "Covert Tickets test message", text, html: textToHtml(text) }, accounts.email);
        } else {
          await sendSms(to.replace(/[\s()-]/g, ""), text, {}, accounts.sms);
        }
        await admin.rpc("ticketing_note_integration", { p_org: org, p_channel: input.channel, p_ok: true, p_error: null, p_test: true });
        return json({ ok: true });
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 500) : "The test didn't send";
        await admin.rpc("ticketing_note_integration", { p_org: org, p_channel: input.channel, p_ok: false, p_error: message, p_test: true });
        return json({ error: message }, 422);
      }
    }

    const removed = await admin.rpc("ticketing_remove_integration", {
      p_org: org,
      p_channel: input.channel,
      p_actor: user.id,
    });
    if (removed.error) throw removed.error;
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
});
