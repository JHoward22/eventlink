/**
 * Marketing email footers: every campaign or marketing-automation email says who sent it, carries the
 * platform's postal address and a one-click unsubscribe for that promoter (CAN-SPAM; Gmail/Yahoo bulk
 * sender rules). Plain functions with no imports, shared by the outbox and the app's tests.
 */

export type UnsubscribeLinks = {
  /** The app's page: shows the promoter's name and a confirm button (link scanners can't unsubscribe). */
  pageUrl: string;
  /** Mail apps' one-click unsubscribe (RFC 8058): a POST straight to the edge function. */
  oneClickUrl: string;
};

/** The first app address from TICKETING_PUBLIC_APP_URL (comma-separated), without a trailing slash. */
export function firstAppUrl(value: string): string | null {
  for (const part of value.split(",")) {
    try {
      const url = new URL(part.trim());
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      // not a URL
    }
  }
  return null;
}

export function unsubscribeLinks(
  appUrl: string,
  functionsUrl: string,
  token: string,
): UnsubscribeLinks {
  const t = encodeURIComponent(token);
  return {
    pageUrl: `${appUrl.replace(/\/$/, "")}/unsubscribe?t=${t}`,
    oneClickUrl: `${functionsUrl.replace(/\/$/, "")}/ticketing-unsubscribe?t=${t}`,
  };
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The email with its footer added, and the headers mail apps read. */
export function withUnsubscribe(
  message: { text: string; html: string },
  options: { organizationName: string; postalAddress: string; links: UnsubscribeLinks },
): { text: string; html: string; headers: Record<string, string> } {
  const who = options.organizationName.trim() || "this promoter";
  const address = options.postalAddress.trim();
  const textFooter = [
    "",
    "--",
    `You're getting this because you bought tickets from ${who}.`,
    `Unsubscribe from ${who} emails: ${options.links.pageUrl}`,
    ...(address ? [address] : []),
  ].join("\n");
  const htmlFooter =
    `<hr style="border:none;border-top:1px solid #ddd;margin:24px 0 12px" />` +
    `<p style="font-size:12px;color:#666;line-height:1.5">You're getting this because you bought tickets from ${escapeHtml(who)}.<br />` +
    `<a href="${escapeHtml(options.links.pageUrl)}" style="color:#666">Unsubscribe from ${escapeHtml(who)} emails</a>` +
    (address ? `<br />${escapeHtml(address)}` : "") +
    `</p>`;
  return {
    text: message.text + "\n" + textFooter,
    html: message.html + htmlFooter,
    headers: {
      "List-Unsubscribe": `<${options.links.oneClickUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}
