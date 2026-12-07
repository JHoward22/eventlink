const encoder = new TextEncoder();

const base64url = (bytes: Uint8Array) => {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/g, "");
};

const decode64url = (value: string) => {
  const padded =
    value.replaceAll("-", "+").replaceAll("_", "/") +
    "=".repeat((4 - (value.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
};

export type TicketCredential = {
  v: 1;
  kid: string;
  eventId: string;
  ticketId: string;
  nonce: string;
  iat: number;
  exp: number;
};

export function credentialKeyId(value: string) {
  const header = value.split(".")[0];
  if (!header) throw new Error("Invalid ticket credential");
  const parsed = JSON.parse(new TextDecoder().decode(decode64url(header)));
  if (
    parsed.alg !== "ES256" ||
    parsed.typ !== "COVERT-TICKET" ||
    typeof parsed.kid !== "string"
  ) {
    throw new Error("Invalid ticket credential");
  }
  return parsed.kid as string;
}

export async function signCredential(
  payload: TicketCredential,
  privateJwk: JsonWebKey,
) {
  const header = base64url(
    encoder.encode(
      JSON.stringify({ alg: "ES256", typ: "COVERT-TICKET", kid: payload.kid }),
    ),
  );
  const body = base64url(encoder.encode(JSON.stringify(payload)));
  const input = `${header}.${body}`;
  const key = await crypto.subtle.importKey(
    "jwk",
    privateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      encoder.encode(input),
    ),
  );
  return `${input}.${base64url(signature)}`;
}

export async function verifyCredential(
  value: string,
  publicJwk: JsonWebKey,
): Promise<TicketCredential> {
  const [header, body, signature, extra] = value.split(".");
  if (!header || !body || !signature || extra)
    throw new Error("Invalid ticket credential");
  const parsedHeader = JSON.parse(
    new TextDecoder().decode(decode64url(header)),
  );
  if (parsedHeader.alg !== "ES256" || parsedHeader.typ !== "COVERT-TICKET")
    throw new Error("Invalid ticket credential");
  const key = await crypto.subtle.importKey(
    "jwk",
    publicJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    decode64url(signature),
    encoder.encode(`${header}.${body}`),
  );
  if (!valid) throw new Error("Invalid ticket signature");
  const payload = JSON.parse(
    new TextDecoder().decode(decode64url(body)),
  ) as TicketCredential;
  if (payload.v !== 1 || payload.exp <= Math.floor(Date.now() / 1000))
    throw new Error("Expired ticket credential");
  return payload;
}

export async function sha256(value: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", encoder.encode(value)),
    ),
  )
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function publicPart(privateJwk: JsonWebKey): JsonWebKey {
  const { kty, crv, x, y, alg, key_ops, ext } = privateJwk;
  return {
    kty,
    crv,
    x,
    y,
    alg: alg || "ES256",
    key_ops: key_ops?.filter((op) => op === "verify") || ["verify"],
    ext: ext ?? true,
  };
}
