import { z } from "https://esm.sh/zod@4";
import {
  authenticatedClient,
  authenticatedUser,
  corsHeaders,
  errorResponse,
  json,
  requestedOrg,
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
import {
  checkResend,
  checkSendGrid,
  checkTwilio,
  IntegrationCheckError,
} from "../_shared/integrations.ts";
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
  // Campaigns › Message › Send a test to me: the message as written (sample names filled in).
  z.object({
    action: z.literal("send_test_message"),
    channel: z.enum(["email", "sms"]),
    to: z.string().min(3).max(254),
    subject: z.string().max(200).default(""),
    message: z.string().min(1).max(2000),
  }),
]);

type Listed = { organizationId: string; integrations: Record<string, unknown>[] };

const has = (name: string) => Boolean((Deno.env.get(name) || "").trim());

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = await authenticatedUser(request);
    const input = inputSchema.parse(await request.json());
    const mine = authenticatedClient(request);

    // Anyone who can send campaigns (managers and full-access staff) can test a message on
    // themselves, through the team's own account or the platform's default.
    if (input.action === "send_test_message") {
      const access = await mine.rpc("ticketing_my_access", { p_org: requestedOrg(request) });
      const me = access.data as { organizationId?: string; level?: string } | null;
      if (
        access.error ||
        !me?.organizationId ||
        !["owner", "manager", "full"].includes(String(me.level))
      ) {
        throw new Error("Access denied");
      }
      const admin = serviceClient();
      const scope = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(`test-message:${user.id}`),
          ),
        ),
        (b) => b.toString(16).padStart(2, "0"),
      ).join("");
      const to = input.to.trim().replace(input.channel === "sms" ? /[\s()-]/g : /^$/, "");
      if (input.channel === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        return json(
          { error: "This is an email: enter an email address to send the test to." },
          422,
        );
      }
      if (input.channel === "sms" && !/^\+[1-9]\d{7,14}$/.test(to)) {
        return json({ error: "This is a text: enter a mobile number like +15551234567." }, 422);
      }
      const accounts = await teamAccounts(admin, me.organizationId);
      // A test goes to the person sending it. Through the team's own accounts any address is theirs
      // to use; through EventLink's accounts it's only their own email or the phone on their profile.
      if (
        input.channel === "email" &&
        !accounts.email &&
        to.toLowerCase() !== String(user.email || "").toLowerCase()
      ) {
        return json({ error: `Tests go to your own email (${user.email}).` }, 422);
      }
      if (input.channel === "sms" && !accounts.sms) {
        const profile = await admin
          .from("profiles")
          .select("phone_e164")
          .eq("user_id", user.id)
          .maybeSingle();
        const own = String(profile.data?.phone_e164 || "");
        if (!own)
          return json(
            { error: "Add your mobile number to your profile to send yourself a test text." },
            422,
          );
        if (to !== own)
          return json({ error: `Test texts go to the number on your profile (${own}).` }, 422);
      }
      const allowed = await admin.rpc("ticketing_consume_rate_limit", {
        p_scope_hash: scope,
        p_max_requests: 10,
        p_window_seconds: 3600,
      });
      if (allowed.data !== true)
        return json({ error: "That's 10 tests this hour. Try again later." }, 429);
      const orgScope = Array.from(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(`test-message-org:${me.organizationId}`),
          ),
        ),
        (b) => b.toString(16).padStart(2, "0"),
      ).join("");
      const orgAllowed = await admin.rpc("ticketing_consume_rate_limit", {
        p_scope_hash: orgScope,
        p_max_requests: 30,
        p_window_seconds: 86400,
      });
      if (orgAllowed.data !== true)
        return json({ error: "Your team has sent 30 tests today. Try again tomorrow." }, 429);
      try {
        if (input.channel === "email") {
          await sendEmail(
            {
              to,
              subject: `[Test] ${input.subject.trim() || "Message preview"}`,
              text: input.message,
              html: textToHtml(input.message),
            },
            accounts.email,
          );
        } else {
          await sendSms(to, `[Test] ${input.message}`, {}, accounts.sms);
        }
        return json({ ok: true });
      } catch (error) {
        return json(
          { error: error instanceof Error ? error.message.slice(0, 500) : "The test didn't send." },
          422,
        );
      }
    }

    // Everything else is managers only: the database checks it (and names the team).
    const listed = await mine.rpc("ticketing_list_integrations", { p_org: requestedOrg(request) });
    if (listed.error) throw new Error("Access denied");
    const org = (listed.data as Listed).organizationId;
    const admin = serviceClient();

    if (input.action === "status") {
      const access = await mine.rpc("ticketing_my_access", { p_org: requestedOrg(request) });
      const platformOwner = Boolean(
        (access.data as { platformOwner?: boolean } | null)?.platformOwner,
      );
      // Each team sees its own delivery queue; the platform-wide one is for the platform owner.
      const [health, settings, payout] = await Promise.all([
        platformOwner
          ? admin.rpc("ticketing_delivery_health")
          : admin.rpc("ticketing_org_delivery_health", { p_org: org }),
        admin
          .from("ticketing_platform_settings")
          .select("stripe_mode")
          .eq("id", true)
          .maybeSingle(),
        admin
          .from("ticketing_payout_accounts")
          .select(
            "stripe_account,charges_enabled,payouts_enabled,details_submitted,requirements_due,disabled_reason,bank_name,bank_last4",
          )
          .eq("organization_id", org)
          .maybeSingle(),
      ]);
      const emailDefault = platformEmailAccount();
      const smsDefault = platformSmsAccount();
      const stripeMode = (settings.data as { stripe_mode?: string } | null)?.stripe_mode || "off";
      const platform = {
        email: emailDefault
          ? { provider: emailDefault.provider, fromEmail: emailDefault.fromEmail }
          : null,
        sms: smsDefault ? { provider: "twilio", from: smsDefault.from } : null,
        stripe: {
          ready: stripeConfigured() && stripeMode !== "off" && stripeKeyMode() === stripeMode,
          mode: stripeMode,
        },
      };
      const checklist = platformOwner
        ? [
            {
              key: "stripe_key",
              label: "Stripe secret key (STRIPE_SECRET_KEY)",
              done: stripeConfigured(),
              detail: stripeKeyMode() ? `${stripeKeyMode()} key` : "Not set",
            },
            {
              key: "stripe_mode",
              label: "Card payments mode matches the key",
              done: platform.stripe.ready,
              detail: `Payments are ${stripeMode}`,
            },
            {
              key: "stripe_webhook",
              label: "Stripe webhook secret (STRIPE_WEBHOOK_SECRET)",
              done: has("STRIPE_WEBHOOK_SECRET"),
              detail: "",
            },
            {
              key: "stripe_connect_webhook",
              label: "Connected-accounts webhook secret (STRIPE_CONNECT_WEBHOOK_SECRET)",
              done: has("STRIPE_CONNECT_WEBHOOK_SECRET"),
              detail: "",
            },
            {
              key: "app_url",
              label: "Public app address (TICKETING_PUBLIC_APP_URL)",
              done: has("TICKETING_PUBLIC_APP_URL"),
              detail: "",
            },
            {
              key: "email_default",
              label: "Default email for teams without their own",
              done: Boolean(emailDefault),
              detail: emailDefault
                ? emailDefault.fromEmail
                : "Optional when every team connects its own",
            },
            {
              key: "sms_default",
              label: "Default SMS for teams without their own",
              done: Boolean(smsDefault),
              detail: smsDefault ? smsDefault.from : "Optional when every team connects its own",
            },
            {
              key: "signing",
              label: "Ticket QR signing key",
              done: has("TICKETING_CREDENTIAL_PRIVATE_JWK") && has("TICKETING_CREDENTIAL_KEY_ID"),
              detail: "",
            },
            {
              key: "dispatcher",
              label: "Delivery runs every minute",
              done: Boolean((health.data as { scheduled?: boolean } | null)?.scheduled),
              detail: "",
            },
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
      if (!account)
        return json(
          { error: `Connect ${input.channel === "email" ? "an email account" : "Twilio"} first.` },
          422,
        );
      const to = input.to.trim();
      if (input.channel === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        return json({ error: "Enter an email address to send the test to." }, 422);
      }
      if (input.channel === "sms" && !/^\+[1-9]\d{7,14}$/.test(to.replace(/[\s()-]/g, ""))) {
        return json({ error: "Enter a mobile number like +15551234567." }, 422);
      }
      const text =
        "This is a test from EventLink. Your team's account is connected and messages will go out through it.";
      try {
        if (input.channel === "email") {
          await sendEmail(
            { to, subject: "EventLink test message", text, html: textToHtml(text) },
            accounts.email,
          );
        } else {
          await sendSms(to.replace(/[\s()-]/g, ""), text, {}, accounts.sms);
        }
        await admin.rpc("ticketing_note_integration", {
          p_org: org,
          p_channel: input.channel,
          p_ok: true,
          p_error: null,
          p_test: true,
        });
        return json({ ok: true });
      } catch (error) {
        const message =
          error instanceof Error ? error.message.slice(0, 500) : "The test didn't send";
        await admin.rpc("ticketing_note_integration", {
          p_org: org,
          p_channel: input.channel,
          p_ok: false,
          p_error: message,
          p_test: true,
        });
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
