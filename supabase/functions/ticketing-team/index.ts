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
import { sendEmail, teamAccounts, textToHtml } from "../_shared/delivery.ts";

/**
 * Team & access › Invite (Owner/Admin of the organization being worked in).
 *
 * Nobody joins a team without saying yes, and nobody gets a login they didn't set up:
 *  - A new email gets an invitation link (Supabase invite). Following it confirms the address and
 *    lets the person choose their own password; then they accept or decline in the app.
 *  - An email that already has an EventLink login gets an email saying they were invited; the
 *    invitation waits in the app until they accept or decline it.
 * The answer is the same either way, so inviting someone never reveals whether an email has an
 * EventLink login. Their ticketing access is prepared now (ticketing_prepare_new_member) and only
 * takes effect once they accept.
 */
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const INVITE_DAILY_LIMIT = 25;
const DAY_MS = 24 * 60 * 60 * 1000;

const inputSchema = z.object({
  action: z.literal("add_member"),
  email: z.string().trim().email().max(255),
  displayName: z.string().trim().min(1).max(100),
  level: z.enum(["full", "door", "events", "none"]),
  eventIds: z.array(z.string().min(1).max(64)).max(200).default([]),
});

class Refusal extends Error {}

/** The app's address for links in emails. Only the configured address is trusted. */
function appUrl(): string {
  const first = (Deno.env.get("TICKETING_PUBLIC_APP_URL") || "").split(",")[0]?.trim() || "";
  try {
    return new URL(first).origin;
  } catch {
    throw new Error("Invitations need TICKETING_PUBLIC_APP_URL set in the Supabase secrets.");
  }
}

function inviteEmail(orgName: string, inviter: string, link: string, isNewLogin: boolean) {
  const subject = `${inviter} invited you to join ${orgName} on EventLink`;
  const text = isNewLogin
    ? `${inviter} invited you to join the ${orgName} team on EventLink.\n\nSet up your login and accept the invitation here:\n${link}\n\nThe link works for 24 hours. If you weren't expecting this, you can ignore this email.`
    : `${inviter} invited you to join the ${orgName} team on EventLink.\n\nSign in to accept or decline:\n${link}\n\nThe invitation is open for 7 days. If you weren't expecting this, you can ignore this email or decline it in the app.`;
  return { subject, text, html: textToHtml(text) };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = await authenticatedUser(request);
    const parsed = inputSchema.safeParse(await request.json());
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = String(issue?.path?.[0] || "");
      return json(
        {
          error:
            field === "email"
              ? "Enter a valid email address."
              : field === "displayName"
                ? "Enter their name."
                : "Check the details and try again.",
        },
        422,
      );
    }
    const input = parsed.data;
    if (input.level === "events" && input.eventIds.length === 0) {
      return json({ error: "Pick at least one event for door access." }, 422);
    }

    // Owner/Admin of the organization the app is working in.
    const mine = authenticatedClient(request);
    const access = await mine.rpc("ticketing_my_access", { p_org: requestedOrg(request) });
    const me = access.data as {
      organizationId?: string;
      organization?: { name?: string } | null;
    } | null;
    const org = me?.organizationId;
    if (access.error || !org) throw new Error("Access denied");
    const role = await mine.rpc("current_org_role", { target_organization_id: org });
    if (role.data !== "owner_admin")
      return json({ error: "Only an Owner/Admin can invite team members." }, 403);
    const orgName = me?.organization?.name || "a team";

    const admin = serviceClient();
    const email = input.email.toLowerCase();
    const nowIso = new Date().toISOString();
    const base = appUrl();

    const open = await admin
      .from("invitations")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org)
      .eq("email", email)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .gt("expires_at", nowIso);
    if (open.error) throw new Error("Could not check existing invitations");
    if ((open.count ?? 0) > 0) throw new Refusal("This person already has an open invitation.");
    const recent = await admin
      .from("invitations")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org)
      .gte("created_at", new Date(Date.now() - DAY_MS).toISOString());
    if (recent.error) throw new Error("Could not check the invitation limit");
    if ((recent.count ?? 0) >= INVITE_DAILY_LIMIT) {
      throw new Refusal(
        `Limit reached (${INVITE_DAILY_LIMIT} invitations per day). Try again tomorrow.`,
      );
    }

    const inviterProfile = await admin
      .from("profiles")
      .select("display_name")
      .eq("user_id", user.id)
      .maybeSingle();
    const inviter = String(inviterProfile.data?.display_name || "").trim() || "A team owner";

    // Someone with a login is invited to it; anyone else gets an invitation link to make one.
    const known = await admin.rpc("auth_user_id_for_email", { p_email: email });
    if (known.error) throw new Error("Could not check the email");
    let invitee = (known.data as string | null) || "";
    const isNewLogin = !invitee;
    let link = `${base}/app`;
    let previous: { status: string; role: string; invited_by: string | null } | null = null;
    if (!isNewLogin) {
      const current = await admin
        .from("organization_memberships")
        .select("status,active,role,invited_by")
        .eq("organization_id", org)
        .eq("user_id", invitee)
        .maybeSingle();
      if (current.error) throw new Error("Could not check your team");
      if (current.data?.active) throw new Refusal("This person is already on your team.");
      previous = current.data
        ? {
            status: current.data.status,
            role: current.data.role,
            invited_by: current.data.invited_by,
          }
        : null;
    } else {
      // Creates an unconfirmed login with no password; following the link confirms the email.
      const generated = await admin.auth.admin.generateLink({
        type: "invite",
        email,
        options: {
          redirectTo: `${base}/app?invite=1`,
          data: { display_name: input.displayName, eventlink_set_password: true },
        },
      });
      const actionLink = generated.data?.properties?.action_link;
      if (generated.error || !generated.data?.user || !actionLink) {
        throw new Error(generated.error?.message ?? "Could not create the invitation");
      }
      invitee = generated.data.user.id;
      link = actionLink;
    }

    // Anything that fails from here undoes what this request made, so nothing is left half-made.
    try {
      const membership = await admin.from("organization_memberships").upsert({
        organization_id: org,
        user_id: invitee,
        role: "crew",
        status: "pending",
        active: false,
        invited_by: user.id,
      });
      if (membership.error) throw new Error(membership.error.message);
      const invitation = await admin.from("invitations").insert({
        organization_id: org,
        email,
        role: "crew",
        display_name: input.displayName,
        token_hash: crypto.randomUUID(),
        invited_by: user.id,
        expires_at: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
      });
      if (invitation.error) throw new Error(invitation.error.message);
      const prepared = await admin.rpc("ticketing_prepare_new_member", {
        p_org: org,
        p_user: invitee,
        p_actor: user.id,
        p_level: input.level,
        p_events: input.level === "events" ? input.eventIds : null,
      });
      if (prepared.error) throw new Refusal(prepared.error.message);
      const message = inviteEmail(orgName, inviter, link, isNewLogin);
      const accounts = await teamAccounts(admin, org);
      await sendEmail({ to: email, ...message }, accounts.email);
    } catch (error) {
      await admin
        .from("invitations")
        .delete()
        .eq("organization_id", org)
        .eq("email", email)
        .is("accepted_at", null)
        .gt("created_at", new Date(Date.now() - 5 * 60 * 1000).toISOString());
      if (previous) {
        await admin
          .from("organization_memberships")
          .update(previous)
          .eq("organization_id", org)
          .eq("user_id", invitee);
      } else {
        await admin
          .from("organization_memberships")
          .delete()
          .eq("organization_id", org)
          .eq("user_id", invitee)
          .eq("status", "pending");
      }
      if (isNewLogin) await admin.auth.admin.deleteUser(invitee);
      if (error instanceof Refusal) throw error;
      throw new Refusal(
        `The invitation couldn't be sent${error instanceof Error && error.message ? `: ${error.message.slice(0, 200)}` : "."}`,
      );
    }
    return json({ invited: true, email, level: input.level }, 201);
  } catch (error) {
    if (error instanceof Refusal) return json({ error: error.message }, 422);
    return errorResponse(error);
  }
});
