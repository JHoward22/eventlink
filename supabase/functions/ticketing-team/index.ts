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

/**
 * Team & access › Add team member (Owner/Admin of the organization being worked in). A new person
 * gets a login with a temporary password (no email is sent); someone who already has an EventLink
 * login (for example staff who also work for another promoter) keeps theirs. Either way they get a
 * pending Staff membership and an invitation, and become active the next time they sign in. Their
 * ticketing access is set in the same step (ticketing_prepare_new_member).
 */
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const INVITE_DAILY_LIMIT = 25;
const DAY_MS = 24 * 60 * 60 * 1000;

const inputSchema = z.object({
  action: z.literal("add_member"),
  email: z.string().trim().email().max(255),
  displayName: z.string().trim().min(1).max(100),
  password: z.string().min(8).max(72),
  level: z.enum(["full", "door", "events", "none"]),
  eventIds: z.array(z.string().min(1).max(64)).max(200).default([]),
});

class Refusal extends Error {}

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
              : field === "password"
                ? "The temporary password needs 8 to 72 characters."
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
    const org = (access.data as { organizationId?: string } | null)?.organizationId;
    if (access.error || !org) throw new Error("Access denied");
    const role = await mine.rpc("current_org_role", { target_organization_id: org });
    if (role.data !== "owner_admin")
      return json({ error: "Only an Owner/Admin can add team members." }, 403);

    const admin = serviceClient();
    const email = input.email.toLowerCase();
    const nowIso = new Date().toISOString();

    const open = await admin
      .from("invitations")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org)
      .ilike("email", email)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .gt("expires_at", nowIso);
    if (open.error) throw new Error("Could not check existing invitations");
    if ((open.count ?? 0) > 0) {
      throw new Refusal(
        "This person already has an open invitation. They just need to sign in with their temporary password.",
      );
    }
    const recent = await admin
      .from("invitations")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org)
      .gte("created_at", new Date(Date.now() - DAY_MS).toISOString());
    if (recent.error) throw new Error("Could not check the invitation limit");
    if ((recent.count ?? 0) >= INVITE_DAILY_LIMIT) {
      throw new Refusal(
        `Limit reached (${INVITE_DAILY_LIMIT} new accounts per day). Try again tomorrow.`,
      );
    }

    // Someone who already has an EventLink login joins with it; everyone else gets a new login.
    const known = await admin.rpc("auth_user_id_for_email", { p_email: email });
    if (known.error) throw new Error("Could not check the email");
    let newUser = (known.data as string | null) || "";
    const existingAccount = Boolean(newUser);
    if (existingAccount) {
      const current = await admin
        .from("organization_memberships")
        .select("status,active")
        .eq("organization_id", org)
        .eq("user_id", newUser)
        .maybeSingle();
      if (current.error) throw new Error("Could not check your team");
      if (current.data?.active) throw new Refusal("This person is already on your team.");
    } else {
      const created = await admin.auth.admin.createUser({
        email,
        password: input.password,
        email_confirm: true,
        user_metadata: { display_name: input.displayName, temporary_password: true },
      });
      if (created.error || !created.data.user)
        throw new Error(created.error?.message ?? "Could not add the account");
      newUser = created.data.user.id;
    }

    // Anything that fails from here removes the new login, so nothing is left half-made.
    try {
      const membership = await admin.from("organization_memberships").upsert({
        organization_id: org,
        user_id: newUser,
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
        token_hash: crypto.randomUUID(),
        invited_by: user.id,
        expires_at: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
      });
      if (invitation.error) throw new Error(invitation.error.message);
      const prepared = await admin.rpc("ticketing_prepare_new_member", {
        p_org: org,
        p_user: newUser,
        p_actor: user.id,
        p_level: input.level,
        p_events: input.level === "events" ? input.eventIds : null,
      });
      if (prepared.error) throw new Refusal(prepared.error.message);
    } catch (error) {
      await admin
        .from("invitations")
        .delete()
        .eq("organization_id", org)
        .ilike("email", email)
        .is("accepted_at", null);
      await admin
        .from("organization_memberships")
        .delete()
        .eq("organization_id", org)
        .eq("user_id", newUser);
      if (!existingAccount) await admin.auth.admin.deleteUser(newUser);
      throw error;
    }
    return json({ userId: newUser, email, level: input.level, existingAccount }, 201);
  } catch (error) {
    if (error instanceof Refusal) return json({ error: error.message }, 422);
    return errorResponse(error);
  }
});
