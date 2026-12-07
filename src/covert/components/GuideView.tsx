import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Search } from "lucide-react";

import { guideFor, type GuideTopic } from "../guideContent";
import type { AccessInfo } from "../types";
import { MobileHeader, MobileScreen, Reveal, StickySectionHeader } from "./MobileShell";

/**
 * Settings › Guide (staff only; the fan store never links here). Shows the topics this person's
 * access covers, each opening to step-by-step help. Search looks through every topic.
 */
export function GuideView({
  access,
  onBack,
  bottomNav,
}: {
  access: AccessInfo;
  onBack: () => void;
  bottomNav: ReactNode;
}) {
  const topics = useMemo(() => guideFor(access), [access]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(topics[0]?.id ?? null);
  const needle = query.trim().toLowerCase();
  const shown = needle ? topics.map((topic) => matching(topic, needle)).filter(isTopic) : topics;

  return (
    <MobileScreen header={<MobileHeader title="Guide" onBack={onBack} />} bottomBar={bottomNav}>
      <div className="max-w-[640px] space-y-4">
        <p className="text-[13px] text-white/45">
          How to use Covert Tickets with your access. Tap a topic to open it.
        </p>
        <label className="flex min-h-11 items-center gap-2.5 rounded-2xl border border-white/[0.08] bg-white/[0.05] px-3.5">
          <Search size={16} className="shrink-0 text-white/40" aria-hidden />
          <input
            type="search"
            name="guide-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search the guide"
            aria-label="Search the guide"
            className="min-w-0 flex-1 bg-transparent text-[15px] text-white outline-none placeholder:text-white/35"
          />
        </label>

        {shown.length === 0 && (
          <p className="rounded-2xl border border-white/[0.07] bg-[#111] px-4 py-6 text-center text-[14px] text-white/45">
            Nothing in the guide matches “{query.trim()}”.
          </p>
        )}

        {shown.map((topic, index) => {
          const expanded = needle !== "" || open === topic.id;
          return (
            <Reveal as="section" key={topic.id} index={index} className="space-y-2">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded && !needle ? null : topic.id)}
                className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.07] bg-[#111] px-4 py-3.5 text-left transition-colors hover:bg-white/[0.03]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-bold text-white">{topic.title}</span>
                  <span className="mt-0.5 block text-[12px] text-white/40">{topic.summary}</span>
                </span>
                <ChevronDown
                  size={18}
                  className={`shrink-0 text-white/35 transition-transform ${expanded ? "rotate-180" : ""}`}
                />
              </button>
              {expanded && (
                <div className="space-y-4 px-1 pb-2">
                  {topic.sections.map((section) => (
                    <div key={section.heading} className="space-y-2">
                      <StickySectionHeader label={section.heading} />
                      {section.steps && (
                        <ol className="list-decimal space-y-1.5 pl-5 text-[14px] leading-relaxed text-white/80 marker:text-[#F5A524]">
                          {section.steps.map((step) => (
                            <li key={step}>{step}</li>
                          ))}
                        </ol>
                      )}
                      {section.points && (
                        <ul className="list-disc space-y-1.5 pl-5 text-[14px] leading-relaxed text-white/70 marker:text-white/30">
                          {section.points.map((point) => (
                            <li key={point}>{point}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Reveal>
          );
        })}
      </div>
    </MobileScreen>
  );
}

/** The topic with only the sections that mention the search, or null if none do. */
function matching(topic: GuideTopic, needle: string): GuideTopic | null {
  const inTopic = `${topic.title} ${topic.summary}`.toLowerCase().includes(needle);
  const sections = topic.sections.filter((section) =>
    [section.heading, ...(section.steps ?? []), ...(section.points ?? [])]
      .join(" ")
      .toLowerCase()
      .includes(needle),
  );
  if (inTopic) return topic;
  return sections.length ? { ...topic, sections } : null;
}

function isTopic(topic: GuideTopic | null): topic is GuideTopic {
  return topic !== null;
}
