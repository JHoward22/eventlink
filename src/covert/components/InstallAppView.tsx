import { useState, type ReactNode } from "react";
import { CheckCircle2, Download } from "lucide-react";

import { useInstallApp, type InstallPlatform } from "../pwa";
import { MobileHeader, MobileScreen, StickySectionHeader } from "./MobileShell";

/** Step-by-step install instructions for every kind of device (same wording as Covert OS). */
const INSTALL_STEPS: Record<InstallPlatform, { title: string; steps: string[] }> = {
  ios: {
    title: "iPhone and iPad",
    steps: [
      "Open Covert Tickets in Safari (on iOS 16.4 or later, Chrome and Edge work too).",
      "Tap the Share button (the square with an arrow pointing up).",
      "Scroll down and tap “Add to Home Screen”, then tap Add.",
      "Open Covert Tickets from the new icon on your Home Screen.",
    ],
  },
  "mac-safari": {
    title: "Safari on a Mac",
    steps: [
      "In the menu bar, choose File › Add to Dock (macOS Sonoma or later).",
      "Click Add. Covert Tickets opens in its own window from the Dock.",
    ],
  },
  "android-firefox": {
    title: "Firefox on Android",
    steps: ["Tap the menu (three dots).", "Tap “Install” or “Add to Home screen”, then confirm."],
  },
  chromium: {
    title: "Chrome, Edge, Samsung Internet and similar",
    steps: [
      "Tap Install above. If you don't see it, open the browser menu (three dots).",
      "Choose “Install app” or “Add to Home screen” (on a computer, the install icon is also at the right end of the address bar).",
      "Covert Tickets opens in its own window and gets an icon like any other app.",
    ],
  },
  "desktop-firefox": {
    title: "Firefox on a computer",
    steps: [
      "Firefox on computers can't install web apps.",
      "Open Covert Tickets in Chrome, Edge or Safari to install it, or keep using it in this tab.",
    ],
  },
  other: {
    title: "Other browsers",
    steps: [
      "Open your browser menu and look for “Install app” or “Add to Home Screen”.",
      "If your browser doesn't offer it, open Covert Tickets in Chrome, Edge or Safari.",
    ],
  },
};

const OTHERS: InstallPlatform[] = [
  "ios",
  "chromium",
  "mac-safari",
  "android-firefox",
  "desktop-firefox",
];

/** Settings › Install app: one-tap install where the browser allows it, otherwise the steps. */
export function InstallAppView({
  onBack,
  bottomNav,
}: {
  onBack: () => void;
  bottomNav: ReactNode;
}) {
  const { installed, platform, canPrompt, install } = useInstallApp();
  const [showAll, setShowAll] = useState(false);
  const [declined, setDeclined] = useState(false);
  const mine = INSTALL_STEPS[platform];

  return (
    <MobileScreen
      header={<MobileHeader title="Install app" onBack={onBack} />}
      bottomBar={bottomNav}
    >
      <div className="max-w-[600px] space-y-5">
        <p className="text-[13px] leading-relaxed text-white/45">
          Get a Covert Tickets icon on your phone or computer and a full-screen window. Once it's
          been opened online, it also opens without a signal, so the door scanner keeps working at
          venues with poor coverage. Nothing to download from an app store.
        </p>

        {installed ? (
          <p className="flex items-center gap-2.5 rounded-2xl border border-[#34D399]/25 bg-[#34D399]/10 px-4 py-3.5 text-[14px] text-white">
            <CheckCircle2 size={20} className="shrink-0 text-[#34D399]" />
            You're using the installed app on this device.
          </p>
        ) : (
          <>
            {canPrompt && (
              <button
                type="button"
                data-haptic="medium"
                onClick={() =>
                  void install().then((outcome) => setDeclined(outcome === "dismissed"))
                }
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#F5A524] text-[15px] font-bold text-black"
              >
                <Download size={18} /> Install Covert Tickets
              </button>
            )}
            {declined && (
              <p className="text-[13px] text-white/45">
                Not now. You can install it any time from here.
              </p>
            )}
            <Steps title={`On this device · ${mine.title}`} steps={mine.steps} />
            <button
              type="button"
              onClick={() => setShowAll((value) => !value)}
              className="text-[13px] font-semibold text-[#F5A524]"
            >
              {showAll ? "Hide other devices" : "Installing on another device?"}
            </button>
            {showAll &&
              OTHERS.filter((key) => key !== platform).map((key) => (
                <Steps
                  key={key}
                  title={INSTALL_STEPS[key].title}
                  steps={INSTALL_STEPS[key].steps}
                />
              ))}
          </>
        )}
      </div>
    </MobileScreen>
  );
}

function Steps({ title, steps }: { title: string; steps: string[] }) {
  return (
    <section className="space-y-2">
      <StickySectionHeader label={title} />
      <ol className="list-decimal space-y-1.5 pl-5 text-[14px] leading-relaxed text-white/80 marker:text-[#F5A524]">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </section>
  );
}
