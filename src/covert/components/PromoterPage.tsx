import { ExternalLink, Globe, Instagram, Music, Twitter, Youtube } from "lucide-react";
import type { ExternalListing, ProfileLinkKind, PublicOrganization } from "../types";
import { EventImage } from "./MobileShell";
import { resolveEventImage } from "../eventAssets";
import { LINK_LABEL, PLATFORM_TICKETS_LABEL } from "../promoterPage";
import { formatDateTime } from "../dates";

const LINK_ICON: Record<ProfileLinkKind, typeof Globe> = {
  instagram: Instagram,
  tiktok: Music,
  x: Twitter,
  youtube: Youtube,
  spotify: Music,
  website: Globe,
};

/** The top of a promoter's page: logo, name, bio and their links. */
export function PromoterProfileHeader({ org }: { org: PublicOrganization }) {
  return (
    <section className="flex flex-col items-center gap-3 pt-2 text-center" aria-label={org.name}>
      {org.logoUrl ? (
        <img
          src={org.logoUrl}
          alt=""
          className="size-20 rounded-full border border-white/10 object-cover"
        />
      ) : (
        <div className="grid size-20 place-items-center rounded-full border border-white/10 bg-white/[0.06] text-[28px] font-extrabold text-white">
          {org.name.slice(0, 1).toUpperCase()}
        </div>
      )}
      <h1 className="font-display-title text-[28px] font-extrabold leading-tight tracking-[-0.03em] text-white">
        {org.name}
      </h1>
      {org.bio && <p className="max-w-md text-[14px] leading-6 text-white/60">{org.bio}</p>}
      {org.links.length > 0 && (
        <nav
          className="flex max-w-full gap-2 overflow-x-auto no-scrollbar"
          aria-label={`${org.name} links`}
        >
          {org.links.map((link) => {
            const Icon = LINK_ICON[link.kind] || Globe;
            return (
              <a
                key={`${link.kind}:${link.url}`}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 text-[13px] font-semibold text-white"
              >
                <Icon size={15} />
                {LINK_LABEL[link.kind] || "Link"}
              </a>
            );
          })}
        </nav>
      )}
    </section>
  );
}

/** An event the promoter sells on another platform: opens there in a new tab. */
export function ExternalListingCard({
  listing,
  past,
}: {
  listing: ExternalListing;
  past: boolean;
}) {
  const body = (
    <>
      <div className="absolute inset-0 h-full">
        <EventImage
          src={resolveEventImage(listing.imageUrl || "")}
          alt={listing.title}
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/30 to-transparent" />
        <div className="absolute bottom-14 left-5 right-5 z-10 md:left-6 md:right-6">
          <p className="text-[11px] font-bold leading-tight text-white/75">
            {formatDateTime(listing.startsAt)}
          </p>
          <h3 className="mt-2 font-display-title text-[30px] font-extrabold leading-[0.93] tracking-[-0.03em] text-white md:text-[36px]">
            {listing.title}
          </h3>
        </div>
      </div>
      <div className="absolute inset-x-5 bottom-0 z-10 flex items-center justify-between gap-3 border-t border-white/[0.1] py-3.5 md:inset-x-6">
        <p className="truncate text-[12px] font-semibold text-white/50">
          {[listing.venue, listing.city].filter(Boolean).join(" · ")}
        </p>
        <span
          className={`inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-extrabold ${past ? "text-white/35" : "text-white"}`}
        >
          {past ? (
            "Ended"
          ) : (
            <>
              {PLATFORM_TICKETS_LABEL[listing.platform]} <ExternalLink size={13} />
            </>
          )}
        </span>
      </div>
    </>
  );
  // Past events don't link anywhere; only https links are ever opened (checked by the database too).
  if (past || !/^https:\/\//.test(listing.ticketUrl)) {
    return <div className="co-poster-card w-full text-left">{body}</div>;
  }
  return (
    <a
      href={listing.ticketUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="co-poster-card block w-full text-left"
      aria-label={`${listing.title}: ${PLATFORM_TICKETS_LABEL[listing.platform]}`}
    >
      {body}
    </a>
  );
}
