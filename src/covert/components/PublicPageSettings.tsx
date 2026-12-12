import React, { useCallback, useEffect, useState } from "react";
import { Copy, ExternalLink, EyeOff, Eye, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import type {
  EventbriteEventSummary,
  ExternalListing,
  ExternalListingInput,
  MyOrganization,
  ProfileLink,
  ProfileLinkKind,
} from "../types";
import { getTicketingService } from "../services";
import { Button, Card, MobileHeader, MobileScreen } from "./MobileShell";
import { LINK_LABEL } from "../promoterPage";
import { isValidOrgSlug } from "../fanRoutes";
import { formatDateTime } from "../dates";

const KINDS = Object.keys(LINK_LABEL) as ProfileLinkKind[];
const PLATFORM_LABEL: Record<ExternalListing["platform"], string> = {
  posh: "Posh",
  eventbrite: "Eventbrite",
  other: "Other site",
};

/** "2027-03-01T19:00" for a datetime-local input, in the browser's time zone. */
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const blankListing = (): ExternalListingInput => ({
  platform: "posh",
  title: "",
  startsAt: "",
  venue: "",
  city: "",
  ticketUrl: "",
});

/**
 * Settings › Public page: the promoter's link-in-bio page at /<slug>. Owners edit the name, address,
 * logo, bio and links; managers add their events on Posh, Eventbrite or other sites (they link out).
 */
export function PublicPageSettings({
  onBack,
  bottomNav,
  showToast,
}: {
  onBack: () => void;
  bottomNav?: React.ReactNode;
  /** Where messages go; without it they show at the top of this screen. */
  showToast?: (message: string) => void;
}) {
  const service = getTicketingService();
  const [notice, setNotice] = useState<string | null>(null);
  const toast = (message: string) => (showToast ? showToast(message) : setNotice(message));
  const [me, setMe] = useState<MyOrganization | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugOk, setSlugOk] = useState<boolean | null>(null);
  const [bio, setBio] = useState("");
  const [links, setLinks] = useState<ProfileLink[]>([]);
  const [logoUrl, setLogoUrl] = useState<string | undefined>(undefined);
  const [listings, setListings] = useState<ExternalListing[]>([]);
  const [editing, setEditing] = useState<ExternalListingInput | null>(null);
  const [eventbrite, setEventbrite] = useState<EventbriteEventSummary[] | null>(null);

  const show = (org: MyOrganization) => {
    setMe(org);
    setName(org.name);
    setSlug(org.slug);
    setBio(org.bio);
    setLinks(org.links);
    setLogoUrl(org.logoUrl);
    setSlugOk(null);
  };

  const loadListings = useCallback(async () => {
    try {
      setListings(await service.listExternalListings());
    } catch {
      setListings([]);
    }
  }, [service]);

  useEffect(() => {
    service
      .getMyOrganization()
      .then((org) => {
        show(org);
        if (org.canManageListings) void loadListings();
      })
      .catch((cause) =>
        setError(cause instanceof Error ? cause.message : "Couldn't load your page."),
      );
  }, [service, loadListings]);

  // Is the new address free? (checked as they type, after a pause)
  useEffect(() => {
    if (!me || slug === me.slug) {
      setSlugOk(null);
      return;
    }
    if (!isValidOrgSlug(slug)) {
      setSlugOk(false);
      return;
    }
    const timer = window.setTimeout(() => {
      service
        .checkSlugAvailable(slug)
        .then(setSlugOk)
        .catch(() => setSlugOk(null));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [service, me, slug]);

  const run = async (work: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await work();
      toast(done);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  if (!me) {
    return (
      <MobileScreen
        header={<MobileHeader title="Public page" onBack={onBack} />}
        bottomBar={bottomNav}
      >
        <p
          role={error ? "alert" : undefined}
          className={`py-12 text-center text-[13px] ${error ? "text-red-200" : "text-[#8C92A0]"}`}
        >
          {error || "Loading…"}
        </p>
      </MobileScreen>
    );
  }

  const pageUrl = `${window.location.origin}/${me.slug}`;
  const canEdit = me.canEditProfile;
  const dirty =
    name !== me.name ||
    slug !== me.slug ||
    bio !== me.bio ||
    logoUrl !== me.logoUrl ||
    JSON.stringify(links) !== JSON.stringify(me.links);
  const linksValid = links.every((l) => /^https:\/\/\S+$/.test(l.url.trim()));

  const saveProfile = () =>
    run(async () => {
      show(
        await service.updateOrganization({
          ...(name !== me.name ? { name } : {}),
          ...(slug !== me.slug ? { slug } : {}),
          ...(bio !== me.bio ? { bio } : {}),
          ...(logoUrl !== me.logoUrl ? { logoUrl: logoUrl ?? null } : {}),
          links: links.map((l) => ({ kind: l.kind, url: l.url.trim() })),
        }),
      );
    }, "Saved. Your page is updated.");

  const upload = (apply: (url: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void run(async () => apply(await service.uploadBrandImage(file)), "Image added.");
  };

  const saveListing = () =>
    run(async () => {
      if (!editing) return;
      await service.saveExternalListing({
        ...editing,
        startsAt: new Date(editing.startsAt).toISOString(),
      });
      setEditing(null);
      await loadListings();
    }, "Saved to your page.");

  const listingValid =
    editing &&
    editing.title.trim() &&
    !Number.isNaN(new Date(editing.startsAt).getTime()) &&
    /^https:\/\/\S+$/.test(editing.ticketUrl.trim());

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Public page"
          subtitle={pageUrl.replace(/^https?:\/\//, "")}
          onBack={onBack}
        />
      }
      bottomBar={bottomNav}
    >
      <div className="space-y-5">
        {notice && (
          <p
            role="status"
            className="rounded-xl border border-white/[0.08] bg-white/[0.04] p-3 text-[12px] text-white/80"
          >
            {notice}
          </p>
        )}
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void navigator.clipboard
                ?.writeText(pageUrl)
                .then(() => toast("Link copied. Put it in your bio."))
            }
          >
            <Copy size={14} /> Copy link
          </Button>
          <a
            href={pageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-white/[0.12] px-3 text-[12px] font-semibold text-white"
          >
            <ExternalLink size={14} /> View page
          </a>
        </div>

        <Card className="space-y-3">
          <p className="text-[13px] font-bold text-[#F0F1F5]">Profile</p>
          {!canEdit && (
            <p className="text-[12px] text-[#8C92A0]">
              Only your organization's owner can change the profile and address.
            </p>
          )}
          <div className="flex items-center gap-3">
            {logoUrl ? (
              <img src={logoUrl} alt="Logo" className="size-14 rounded-full object-cover" />
            ) : (
              <div className="grid size-14 place-items-center rounded-full bg-white/[0.06] text-[20px] font-bold text-white">
                {name.slice(0, 1).toUpperCase()}
              </div>
            )}
            {canEdit && (
              <div className="flex gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/[0.12] px-3 py-2 text-[12px] font-semibold text-white">
                  <Upload size={14} /> Logo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    aria-label="Upload logo"
                    onChange={upload(setLogoUrl)}
                  />
                </label>
                {logoUrl && (
                  <Button variant="ghost" size="sm" onClick={() => setLogoUrl(undefined)}>
                    Remove
                  </Button>
                )}
              </div>
            )}
          </div>
          <label className="block text-[11px] font-semibold text-[#8C92A0]">
            Name
            <input
              disabled={!canEdit}
              value={name}
              maxLength={160}
              onChange={(e) => setName(e.target.value)}
              className="co-input mt-1 py-2.5 text-[13px]"
            />
          </label>
          <label className="block text-[11px] font-semibold text-[#8C92A0]">
            Page address
            <div className="mt-1 flex items-center gap-1 text-[13px] text-white/50">
              <span className="shrink-0">{window.location.host}/</span>
              <input
                disabled={!canEdit}
                aria-label="Page address"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                className="co-input py-2.5 text-[13px]"
              />
            </div>
          </label>
          {slug !== me.slug && (
            <p
              className={`text-[11px] ${slugOk ? "text-[#34D399]" : "text-amber-200"}`}
              role="status"
            >
              {slugOk === null
                ? "Checking…"
                : slugOk
                  ? "Available. Old links to your page will stop working."
                  : "Not available: use 3–48 letters, numbers or dashes, and pick another."}
            </p>
          )}
          <label className="block text-[11px] font-semibold text-[#8C92A0]">
            Bio ({bio.length}/300)
            <textarea
              disabled={!canEdit}
              value={bio}
              maxLength={300}
              rows={3}
              onChange={(e) => setBio(e.target.value)}
              className="co-input mt-1 resize-none text-[13px]"
            />
          </label>
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-[#8C92A0]">Links ({links.length}/6)</p>
            {links.map((link, i) => (
              <div key={i} className="flex gap-2">
                <select
                  disabled={!canEdit}
                  aria-label="Link type"
                  value={link.kind}
                  onChange={(e) =>
                    setLinks(
                      links.map((l, j) =>
                        j === i ? { ...l, kind: e.target.value as ProfileLinkKind } : l,
                      ),
                    )
                  }
                  className="co-input w-32 shrink-0 py-2 text-[12px]"
                >
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {LINK_LABEL[k]}
                    </option>
                  ))}
                </select>
                <input
                  disabled={!canEdit}
                  aria-label={`${LINK_LABEL[link.kind]} link`}
                  value={link.url}
                  placeholder="https://"
                  onChange={(e) =>
                    setLinks(links.map((l, j) => (j === i ? { ...l, url: e.target.value } : l)))
                  }
                  className="co-input min-w-0 flex-1 py-2 text-[12px]"
                />
                {canEdit && (
                  <button
                    type="button"
                    aria-label="Remove link"
                    onClick={() => setLinks(links.filter((_, j) => j !== i))}
                    className="px-1 text-white/50"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            ))}
            {canEdit && links.length < 6 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setLinks([...links, { kind: "instagram", url: "" }])}
              >
                <Plus size={14} /> Add a link
              </Button>
            )}
            {!linksValid && <p className="text-[11px] text-amber-200">Links start with https://</p>}
          </div>
          {canEdit && (
            <Button
              variant="primary"
              disabled={
                busy || !dirty || !name.trim() || !linksValid || (slug !== me.slug && !slugOk)
              }
              onClick={() => void saveProfile()}
            >
              Save profile
            </Button>
          )}
        </Card>

        {me.canManageListings && (
          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[13px] font-bold text-[#F0F1F5]">Events on other platforms</p>
                <p className="text-[11px] text-[#8C92A0]">
                  Shown on your page next to your EventLink events; they open Posh, Eventbrite or
                  your other ticket site.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => setEditing(blankListing())}>
                <Plus size={14} /> Add an event
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const status = await service.getEventbriteStatus();
                    if (!status.connected)
                      throw new Error("Connect Eventbrite first (Event › Door › Eventbrite).");
                    setEventbrite(await service.listEventbriteEvents());
                  }, "Pick the Eventbrite events to show.")
                }
              >
                Add from Eventbrite
              </Button>
            </div>

            {eventbrite && (
              <div className="space-y-1.5 rounded-xl border border-white/[0.08] p-2.5">
                {eventbrite.length === 0 && (
                  <p className="text-[12px] text-[#8C92A0]">No Eventbrite events found.</p>
                )}
                {eventbrite.map((ev) => {
                  const added = listings.some(
                    (l) => l.platform === "eventbrite" && l.externalRef === ev.id,
                  );
                  return (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between gap-2 text-[12px]"
                    >
                      <span className="min-w-0 truncate text-white/80">
                        {ev.name} {ev.start ? `· ${ev.start.slice(0, 10)}` : ""}
                      </span>
                      <Button
                        variant={added ? "ghost" : "secondary"}
                        size="sm"
                        disabled={busy || !ev.url.startsWith("https://") || !ev.start}
                        onClick={() =>
                          void run(
                            async () => {
                              await service.saveExternalListing({
                                platform: "eventbrite",
                                title: ev.name.slice(0, 160),
                                startsAt: new Date(ev.start).toISOString(),
                                venue: "",
                                city: "",
                                ticketUrl: ev.url,
                                externalRef: ev.id,
                              });
                              await loadListings();
                            },
                            added ? "Updated on your page." : "Added to your page.",
                          )
                        }
                      >
                        {added ? "Update" : "Add"}
                      </Button>
                    </div>
                  );
                })}
                <Button variant="ghost" size="sm" onClick={() => setEventbrite(null)}>
                  Done
                </Button>
              </div>
            )}

            {listings.length === 0 && !editing && (
              <p className="text-[12px] text-[#8C92A0]">None yet.</p>
            )}
            <div className="divide-y divide-white/[0.06]">
              {listings.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p
                      className={`truncate text-[13px] font-semibold ${l.hidden ? "text-white/40" : "text-white"}`}
                    >
                      {l.title}
                    </p>
                    <p className="truncate text-[11px] text-[#8C92A0]">
                      {PLATFORM_LABEL[l.platform]} · {formatDateTime(l.startsAt)}
                      {l.hidden ? " · hidden" : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      aria-label={l.hidden ? `Show ${l.title}` : `Hide ${l.title}`}
                      onClick={() =>
                        void run(
                          async () => {
                            await service.saveExternalListing({ ...l, hidden: !l.hidden });
                            await loadListings();
                          },
                          l.hidden ? "Shown on your page." : "Hidden from your page.",
                        )
                      }
                      className="p-1.5 text-white/60"
                    >
                      {l.hidden ? <Eye size={15} /> : <EyeOff size={15} />}
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit ${l.title}`}
                      onClick={() => setEditing({ ...l, startsAt: toLocalInput(l.startsAt) })}
                      className="p-1.5 text-white/60"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${l.title}`}
                      onClick={() =>
                        void run(async () => {
                          await service.deleteExternalListing(l.id);
                          await loadListings();
                        }, "Removed from your page.")
                      }
                      className="p-1.5 text-red-300"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {editing && (
              <div
                className="space-y-2 rounded-xl border border-white/[0.08] bg-black/40 p-3"
                role="group"
                aria-label="Event on another platform"
              >
                <select
                  aria-label="Platform"
                  value={editing.platform}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      platform: e.target.value as ExternalListing["platform"],
                    })
                  }
                  className="co-input py-2 text-[13px]"
                >
                  {(Object.keys(PLATFORM_LABEL) as ExternalListing["platform"][]).map((p) => (
                    <option key={p} value={p}>
                      {PLATFORM_LABEL[p]}
                    </option>
                  ))}
                </select>
                <input
                  aria-label="Event name"
                  placeholder="Event name"
                  maxLength={160}
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  className="co-input py-2 text-[13px]"
                />
                <input
                  aria-label="Date and time"
                  type="datetime-local"
                  value={editing.startsAt}
                  onChange={(e) => setEditing({ ...editing, startsAt: e.target.value })}
                  className="co-input py-2 text-[13px]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    aria-label="Venue"
                    placeholder="Venue"
                    value={editing.venue}
                    onChange={(e) => setEditing({ ...editing, venue: e.target.value })}
                    className="co-input py-2 text-[13px]"
                  />
                  <input
                    aria-label="City"
                    placeholder="City"
                    value={editing.city}
                    onChange={(e) => setEditing({ ...editing, city: e.target.value })}
                    className="co-input py-2 text-[13px]"
                  />
                </div>
                <input
                  aria-label="Ticket link"
                  placeholder="https://posh.vip/e/…"
                  value={editing.ticketUrl}
                  onChange={(e) => setEditing({ ...editing, ticketUrl: e.target.value.trim() })}
                  className="co-input py-2 text-[13px]"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/[0.12] px-3 py-2 text-[12px] font-semibold text-white">
                  <Upload size={14} /> {editing.imageUrl ? "Change flyer" : "Flyer (optional)"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    aria-label="Upload flyer"
                    onChange={upload((url) =>
                      setEditing((cur) => (cur ? { ...cur, imageUrl: url } : cur)),
                    )}
                  />
                </label>
                <div className="flex gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={busy || !listingValid}
                    onClick={() => void saveListing()}
                  >
                    Save
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </Card>
        )}
      </div>
    </MobileScreen>
  );
}
