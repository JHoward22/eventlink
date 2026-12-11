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
import { safeAppUrl, withQuery } from "../_shared/stripe.ts";
import { eventbriteTicket, type ExternalTicketInput } from "../_shared/externalTickets.ts";

/**
 * Event › Door › Other platforms › Eventbrite. A manager connects their Eventbrite account (OAuth),
 * picks an Eventbrite event and imports its attendees into the EventLink event whose door scans them.
 *
 * READ-ONLY: this function only ever GETs from Eventbrite (attendees, events, the account name). It
 * never checks anyone in on Eventbrite or changes anything there. EventLink's scan log is the record.
 *
 * Secrets: EVENTBRITE_CLIENT_ID, EVENTBRITE_CLIENT_SECRET, EVENTBRITE_STATE_SECRET. The Eventbrite
 * app's redirect URI is this function's URL (…/functions/v1/ticketing-eventbrite). verify_jwt is off
 * because Eventbrite's redirect (GET) carries no Supabase session; every POST checks the session itself.
 *
 * Connecting is bound to the signed-in person: the redirect only hands the code back to the app, and
 * the app finishes ("complete") with the manager's own session, which must be the person who started.
 * So a connect link sent to someone else can't attach their Eventbrite account to another team.
 */
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status") }),
  z.object({ action: z.literal("start"), returnUrl: z.string().url().max(500) }),
  z.object({ action: z.literal("events") }),
  z.object({
    action: z.literal("import"),
    eventId: z.string().min(1).max(200),
    eventbriteEventId: z.string().regex(/^\d{1,30}$/),
  }),
  z.object({ action: z.literal("disconnect") }),
  z.object({
    action: z.literal("complete"),
    code: z.string().min(1).max(500),
    state: z.string().min(1).max(2000),
  }),
]);

const API = "https://www.eventbriteapi.com/v3";
const STATE_TTL_MS = 10 * 60 * 1000;
const IMPORT_BUDGET_MS = 90 * 1000;
const MAX_ATTENDEES = 20000;

const env = (name: string) => (Deno.env.get(name) || "").trim();
const configured = () =>
  Boolean(
    env("EVENTBRITE_CLIENT_ID") &&
    env("EVENTBRITE_CLIENT_SECRET") &&
    env("EVENTBRITE_STATE_SECRET"),
  );
const redirectUri = () =>
  `${env("SUPABASE_URL").replace(/\/$/, "")}/functions/v1/ticketing-eventbrite`;

class EventbriteNotConfigured extends Error {}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const fromB64url = (value: string) => {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4)), (c) =>
    c.charCodeAt(0),
  );
};

async function stateKey() {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env("EVENTBRITE_STATE_SECRET")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  return key;
}

type State = { org: string; user: string; returnUrl: string; nonce: string; exp: number };

async function signState(state: State) {
  const body = b64url(new TextEncoder().encode(JSON.stringify(state)));
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", await stateKey(), new TextEncoder().encode(body)),
  );
  return `${body}.${b64url(signature)}`;
}

async function readState(value: string): Promise<State> {
  const [body, signature] = value.split(".");
  if (!body || !signature) throw new Error("Invalid state");
  const valid = await crypto.subtle.verify(
    "HMAC",
    await stateKey(),
    fromB64url(signature),
    new TextEncoder().encode(body),
  );
  if (!valid) throw new Error("Invalid state");
  const state = JSON.parse(new TextDecoder().decode(fromB64url(body))) as State;
  if (typeof state.exp !== "number" || state.exp < Date.now())
    throw new Error("The connection link expired");
  return state;
}

/** GET from Eventbrite (the only kind of call this function makes to their API). */
async function eventbriteGet(token: string, path: string) {
  const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401) throw new Error("Eventbrite disconnected. Connect it again.");
  if (response.status === 429) throw new Error("Eventbrite is busy. Try again in a few minutes.");
  if (!response.ok) throw new Error(`Eventbrite returned ${response.status}`);
  return (await response.json()) as Record<string, unknown>;
}

type Admin = ReturnType<typeof serviceClient>;

async function storedToken(admin: Admin, org: string) {
  const { data, error } = await admin.rpc("ticketing_integration_credentials", {
    p_org: org,
    p_channel: "eventbrite",
  });
  if (error) throw error;
  const secret = (data as { secret?: string } | null)?.secret;
  if (!secret) throw new Error("Connect Eventbrite first.");
  return secret;
}

/** Eventbrite's redirect back: check the state, then hand the code to the app to finish (see "complete"). */
async function callback(request: Request) {
  const url = new URL(request.url);
  try {
    if (!configured())
      throw new EventbriteNotConfigured("Eventbrite isn't set up on this platform yet.");
    const stateValue = url.searchParams.get("state") || "";
    const state = await readState(stateValue);
    const code = url.searchParams.get("code");
    if (!code) {
      const reason = encodeURIComponent(
        (url.searchParams.get("error") || "Eventbrite didn't connect").slice(0, 120),
      );
      return Response.redirect(
        withQuery(state.returnUrl, `eventbrite=error&reason=${reason}`),
        302,
      );
    }
    return Response.redirect(
      withQuery(
        state.returnUrl,
        `eventbrite=callback&code=${encodeURIComponent(code)}&state=${encodeURIComponent(stateValue)}`,
      ),
      302,
    );
  } catch {
    return new Response(
      "Eventbrite couldn't be connected. Close this tab and try again from EventLink.",
      { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }
}

/** The signed-in manager who started finishes: swap the code for a token and save it for their team. */
async function completeConnection(admin: Admin, userId: string, code: string, stateValue: string) {
  if (!configured())
    throw new EventbriteNotConfigured("Eventbrite isn't set up on this platform yet.");
  const state = await readState(stateValue);
  if (state.user !== userId) throw new Error("Access denied");
  const level = await admin.rpc("ticketing_member_access_level", {
    p_org: state.org,
    p_actor: state.user,
  });
  if (level.error || !["owner", "manager", "full"].includes(String(level.data)))
    throw new Error("Access denied");
  const exchange = await fetch("https://www.eventbrite.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: env("EVENTBRITE_CLIENT_ID"),
      client_secret: env("EVENTBRITE_CLIENT_SECRET"),
      code,
      redirect_uri: redirectUri(),
    }),
  });
  if (!exchange.ok) throw new Error(`Eventbrite returned ${exchange.status}`);
  const token = String(((await exchange.json()) as { access_token?: string }).access_token || "");
  if (!token) throw new Error("Eventbrite didn't return a token");
  const me = await eventbriteGet(token, "/users/me/");
  const stored = await admin.rpc("ticketing_store_integration", {
    p_org: state.org,
    p_channel: "eventbrite",
    p_provider: "eventbrite",
    p_config: {
      accountName: String(me.name || "").slice(0, 120),
      accountId: String(me.id || ""),
    },
    p_secret: token,
    p_actor: state.user,
  });
  if (stored.error) throw stored.error;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method === "GET") return callback(request);
  try {
    const user = await authenticatedUser(request);
    const input = inputSchema.parse(await request.json());
    const mine = authenticatedClient(request);
    if (input.action === "complete") {
      // The team is the one named in the signed state, checked again for this person.
      await completeConnection(serviceClient(), user.id, input.code, input.state);
      return json({ connected: true });
    }
    // Managers only: the status function checks ticketing.manage and names the organization.
    const status = await mine.rpc("ticketing_eventbrite_status", { p_org: requestedOrg(request) });
    if (status.error) throw status.error;
    const current = status.data as {
      organizationId: string;
      connected: boolean;
      account: string;
      connectedAt: string | null;
    };
    const org = current.organizationId;
    const admin = serviceClient();

    if (input.action === "status") return json({ ...current, available: configured() });

    if (input.action === "start") {
      if (!configured())
        throw new EventbriteNotConfigured("Eventbrite isn't set up on this platform yet.");
      const state = await signState({
        org,
        user: user.id,
        returnUrl: safeAppUrl(input.returnUrl, request),
        nonce: crypto.randomUUID(),
        exp: Date.now() + STATE_TTL_MS,
      });
      const authorize = new URL("https://www.eventbrite.com/oauth/authorize");
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("client_id", env("EVENTBRITE_CLIENT_ID"));
      authorize.searchParams.set("redirect_uri", redirectUri());
      authorize.searchParams.set("state", state);
      return json({ url: authorize.toString() });
    }

    if (input.action === "disconnect") {
      // Forgets the token here. (The promoter can also remove EventLink from their Eventbrite account.)
      const removed = await admin.rpc("ticketing_remove_integration", {
        p_org: org,
        p_channel: "eventbrite",
        p_actor: user.id,
      });
      if (removed.error) throw removed.error;
      return json({ connected: false });
    }

    const token = await storedToken(admin, org);

    if (input.action === "events") {
      const orgs = await eventbriteGet(token, "/users/me/organizations/");
      const list: { id: string; name: string; start: string; status: string; url: string }[] = [];
      for (const o of ((orgs.organizations as { id: string }[]) || []).slice(0, 5)) {
        const page = await eventbriteGet(
          token,
          `/organizations/${encodeURIComponent(o.id)}/events/?status=all&order_by=start_desc&page_size=50`,
        );
        for (const e of (page.events as Record<string, unknown>[]) || []) {
          const status = String(e.status || "");
          if (status === "draft" || status === "canceled") continue;
          list.push({
            id: String(e.id),
            name: String((e.name as { text?: string } | undefined)?.text || "Untitled"),
            start: String((e.start as { local?: string } | undefined)?.local || ""),
            status,
            url: String(e.url || ""),
          });
        }
      }
      return json({ events: list });
    }

    // import: page through the attendees (read-only), then save them in one go, as the manager,
    // so the database checks they manage this EventLink event.
    const started = Date.now();
    const rows: ExternalTicketInput[] = [];
    let continuation = "";
    let complete = false;
    while (Date.now() - started < IMPORT_BUDGET_MS && rows.length < MAX_ATTENDEES) {
      const page = await eventbriteGet(
        token,
        `/events/${input.eventbriteEventId}/attendees/${continuation ? `?continuation=${encodeURIComponent(continuation)}` : ""}`,
      );
      for (const attendee of (page.attendees as Parameters<typeof eventbriteTicket>[0][]) || []) {
        const ticket = eventbriteTicket(attendee, input.eventbriteEventId);
        if (ticket) rows.push(ticket);
      }
      const pagination = (page.pagination || {}) as {
        has_more_items?: boolean;
        continuation?: string;
      };
      if (!pagination.has_more_items || !pagination.continuation) {
        complete = true;
        break;
      }
      continuation = pagination.continuation;
    }
    const saved = await mine.rpc("ticketing_import_external_tickets", {
      p_event: input.eventId,
      p_platform: "eventbrite",
      p_rows: rows.slice(0, MAX_ATTENDEES),
      p_source: `eventbrite:${input.eventbriteEventId}`,
    });
    if (saved.error) throw saved.error;
    return json({ ...(saved.data as Record<string, unknown>), fetched: rows.length, complete });
  } catch (error) {
    if (error instanceof EventbriteNotConfigured) return json({ error: error.message }, 503);
    return errorResponse(error);
  }
});
