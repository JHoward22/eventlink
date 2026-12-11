// @ts-nocheck -- ported prototype code; strict types pending
import { z } from "@/lib/zod";
import { requireSupabase } from "../integrations/supabase/client";
import { isEventLinkCredential } from "../../../supabase/functions/_shared/externalTickets";

type Manifest = {
  eventId: string;
  deviceId: string;
  version: number;
  expiresAt: string;
  tickets: { id: string; status: string; credential_nonce_hash: string | null }[];
  /** Imported Eventbrite/Posh tickets with a code: a hash of the barcode, never the barcode. */
  externalTickets?: ExternalManifestTicket[];
  keys: { id: string; public_jwk: JsonWebKey; status: string; valid_until: string | null }[];
};
export type ExternalManifestTicket = {
  id: string;
  platform: "eventbrite" | "posh";
  barcodeHash: string;
  barcodeLength: number;
  admissionsLeft: number;
  status: string;
};
export type QueuedScan = {
  id: string;
  eventId: string;
  deviceId: string;
  manifestVersion: number;
  credential: string;
  occurredAt: string;
  /** Set when the code is an imported Eventbrite/Posh barcode rather than an EventLink credential. */
  externalTicketId?: string;
  platform?: "eventlink" | "eventbrite" | "posh";
};

const DB = "covert-ticket-door-v1";
const STORE = "secure";
const QUEUE = "queue";
const encoder = new TextEncoder();

const openDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
      request.result.createObjectStore(QUEUE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function read<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(store).objectStore(store).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

async function write(store: string, value: unknown, key?: IDBValidKey) {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    if (key === undefined) tx.objectStore(store).put(value);
    else tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function remove(store: string, key: IDBValidKey) {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function all<T>(store: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(store).objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
  });
}

async function keys() {
  let pair = await read<CryptoKeyPair>(STORE, "device-keypair");
  if (!pair) {
    const generated = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const privateJwk = await crypto.subtle.exportKey("jwk", generated.privateKey);
    const privateKey = await crypto.subtle.importKey(
      "jwk",
      privateJwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
    pair = { publicKey: generated.publicKey, privateKey };
    await write(STORE, pair, "device-keypair");
  }
  let aes = await read<CryptoKey>(STORE, "manifest-key");
  if (!aes) {
    aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    await write(STORE, aes, "manifest-key");
  }
  return { pair, aes };
}

export async function ensureScannerDevice(eventId: string) {
  const existing = await read<string>(STORE, "device-id");
  if (existing) return existing;
  const { pair } = await keys();
  const publicKeyJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const response = await requireSupabase().functions.invoke("ticketing-device", {
    body: { action: "enroll", eventId, name: navigator.userAgent.slice(0, 120), publicKeyJwk },
  });
  if (response.error) throw response.error;
  const { deviceId } = z.object({ deviceId: z.string().uuid() }).parse(response.data);
  await write(STORE, deviceId, "device-id");
  return deviceId;
}

export async function refreshManifest(eventId: string, deviceId: string) {
  const response = await requireSupabase().functions.invoke("ticketing-device", {
    body: { action: "manifest", eventId, deviceId },
  });
  if (response.error) throw response.error;
  const manifest = response.data as Manifest;
  const { aes } = await keys();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    aes,
    encoder.encode(JSON.stringify(manifest)),
  );
  await write(STORE, { iv: Array.from(iv), encrypted }, `manifest:${eventId}`);
  return manifest;
}

async function cachedManifest(eventId: string): Promise<Manifest> {
  const stored = await read<{ iv: number[]; encrypted: ArrayBuffer }>(STORE, `manifest:${eventId}`);
  if (!stored)
    throw new Error(
      "No offline manifest is available for this event. Connect before opening doors.",
    );
  const { aes } = await keys();
  const clear = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(stored.iv) },
    aes,
    stored.encrypted,
  );
  const manifest = JSON.parse(new TextDecoder().decode(clear)) as Manifest;
  if (new Date(manifest.expiresAt) <= new Date())
    throw new Error("The offline manifest expired. Reconnect to refresh it.");
  return manifest;
}

const decode = (value: string) => {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4)), (char) =>
    char.charCodeAt(0),
  );
};

const hash = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

/**
 * Which imported ticket does a scanned code belong to, offline? Same rule as the server: the code is
 * the barcode, or (for barcodes of 8+ characters) contains it. Only hashes are compared.
 */
export async function matchExternalOffline(
  code: string,
  tickets: ExternalManifestTicket[],
  digest: (value: string) => Promise<string> = hash,
): Promise<ExternalManifestTicket | undefined> {
  const scanned = code.trim();
  if (!scanned || !tickets.length) return undefined;
  const byHash = new Map(tickets.map((ticket) => [ticket.barcodeHash, ticket]));
  const exact = byHash.get(await digest(scanned));
  if (exact) return exact;
  const lengths = [...new Set(tickets.map((t) => t.barcodeLength))].filter(
    (length) => length >= 8 && length < scanned.length,
  );
  for (const length of lengths) {
    for (let start = 0; start + length <= scanned.length; start += 1) {
      const found = byHash.get(await digest(scanned.slice(start, start + length)));
      if (found) return found;
    }
  }
  return undefined;
}

/** An Eventbrite/Posh code scanned with no connection: admitted provisionally if it's on the list. */
async function acceptExternalOffline(
  manifest: Manifest,
  eventId: string,
  code: string,
  deviceId: string,
): Promise<QueuedScan> {
  const ticket = await matchExternalOffline(code, manifest.externalTickets || []);
  if (!ticket) throw new Error("Not on any list. Search the guest list.");
  if (ticket.status !== "valid") throw new Error("Ticket is cancelled or refunded");
  const pending = (await all<QueuedScan>(QUEUE)).filter(
    (scan) => scan.eventId === eventId && scan.externalTicketId === ticket.id,
  );
  if (pending.length >= ticket.admissionsLeft) throw new Error("Duplicate provisional scan");
  const scan: QueuedScan = {
    id: crypto.randomUUID(),
    eventId,
    deviceId,
    manifestVersion: manifest.version,
    credential: code.trim(),
    occurredAt: new Date().toISOString(),
    externalTicketId: ticket.id,
    platform: ticket.platform,
  };
  await write(QUEUE, scan);
  return scan;
}

export async function acceptOffline(
  eventId: string,
  credentialValue: string,
  deviceId: string,
): Promise<QueuedScan> {
  const manifest = await cachedManifest(eventId);
  if (!isEventLinkCredential(credentialValue))
    return acceptExternalOffline(manifest, eventId, credentialValue, deviceId);
  const [headerPart, bodyPart, signaturePart] = credentialValue.split(".");
  if (!headerPart || !bodyPart || !signaturePart) throw new Error("Invalid ticket credential");
  const header = JSON.parse(new TextDecoder().decode(decode(headerPart)));
  const payload = JSON.parse(new TextDecoder().decode(decode(bodyPart))) as {
    eventId: string;
    ticketId: string;
    nonce: string;
    exp: number;
  };
  const signingKey = manifest.keys.find(
    (key) => key.id === header.kid && ["active", "retired"].includes(key.status),
  );
  if (!signingKey) throw new Error("Ticket signing key is not in this manifest");
  const key = await crypto.subtle.importKey(
    "jwk",
    signingKey.public_jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    decode(signaturePart),
    encoder.encode(`${headerPart}.${bodyPart}`),
  );
  if (!valid || payload.eventId !== eventId || payload.exp <= Math.floor(Date.now() / 1000))
    throw new Error("Invalid or expired ticket credential");
  const ticket = manifest.tickets.find((item) => item.id === payload.ticketId);
  if (
    !ticket ||
    ticket.status !== "valid" ||
    ticket.credential_nonce_hash !== (await hash(payload.nonce))
  )
    throw new Error("Ticket is revoked or not in this manifest");
  const pending = await all<QueuedScan>(QUEUE);
  if (pending.some((scan) => scan.eventId === eventId && scan.credential === credentialValue))
    throw new Error("Duplicate provisional scan");
  const scan = {
    id: crypto.randomUUID(),
    eventId,
    deviceId,
    manifestVersion: manifest.version,
    credential: credentialValue,
    occurredAt: new Date().toISOString(),
  };
  await write(QUEUE, scan);
  return scan;
}

export const pendingScans = () => all<QueuedScan>(QUEUE);
export const removePendingScan = (id: string) => remove(QUEUE, id);

export async function signScannerRequest(
  deviceId: string,
  eventId: string,
  clientEventRef: string,
  occurredAt: string,
) {
  const { pair } = await keys();
  const payload = `${deviceId}.${eventId}.${clientEventRef}.${occurredAt}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      pair.privateKey,
      encoder.encode(payload),
    ),
  );
  let binary = "";
  signature.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}
