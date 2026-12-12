import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { detectInstallPlatform, mayReloadForUpdate } from "./pwa";

// The browser-like test environment gives import.meta.url an http address; read from the repo root.
const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("Covert Tickets as an installed app", () => {
  it("has a valid manifest whose icons exist", () => {
    const manifest = JSON.parse(read("public/manifest.webmanifest"));
    expect(manifest.name).toBe("Covert Tickets");
    expect(manifest.display).toBe("standalone");
    // One address: the installed app opens on the fan store; signing in routes staff to their screens.
    expect(manifest.start_url).toBe("/");
    expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual([
      "192x192",
      "512x512",
      "512x512",
    ]);
    expect(manifest.icons.some((icon: { purpose: string }) => icon.purpose === "maskable")).toBe(
      true,
    );
    for (const icon of manifest.icons)
      expect(statSync(join(root, `public${icon.src}`)).size).toBeGreaterThan(1000);
    expect(manifest.shortcuts.map((s: { url: string }) => s.url)).toContain("/scan");
  });

  it("links the manifest and the iPhone tags, and starts the service worker", () => {
    const head = read("src/routes/__root.tsx");
    expect(head).toContain('{ rel: "manifest", href: "/manifest.webmanifest" }');
    expect(head).toContain('{ name: "apple-mobile-web-app-capable", content: "yes" }');
    // Opaque: a see-through status bar would sit on top of the fixed-height headers.
    expect(head).toContain('{ name: "apple-mobile-web-app-status-bar-style", content: "black" }');
    expect(head).toContain("registerServiceWorker();");
  });

  it("the service worker never keeps data, only code, the page frame and the offline screen", () => {
    const sw = read("public/sw.js");
    expect(sw).toContain('if (request.method !== "GET") return;');
    expect(sw).toContain("if (url.origin !== self.location.origin) return;");
    expect(sw).toContain('url.pathname.startsWith("/assets/")');
    expect(sw).toContain('request.mode === "navigate"');
    // Pages come from the network first, so a new release shows up as soon as you're online.
    expect(sw.indexOf("await fetch(request)")).toBeLessThan(
      sw.indexOf("cache.match(APP_SHELL_KEY)"),
    );
    expect(statSync(join(root, "public/offline.html")).size).toBeGreaterThan(500);
  });

  it("picks the right install steps and reloads at most once a minute", () => {
    expect(detectInstallPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe(
      "ios",
    );
    expect(detectInstallPlatform("Mozilla/5.0 (Macintosh) Safari", 5)).toBe("ios");
    expect(detectInstallPlatform("Mozilla/5.0 (Linux; Android 15) Chrome/131")).toBe("chromium");
    expect(detectInstallPlatform("Mozilla/5.0 (Android 15; Mobile) Firefox/131")).toBe(
      "android-firefox",
    );
    expect(detectInstallPlatform("Mozilla/5.0 (Macintosh) Version/18 Safari/605")).toBe(
      "mac-safari",
    );
    const now = Date.now();
    expect(mayReloadForUpdate(null, now)).toBe(true);
    expect(mayReloadForUpdate(now - 10_000, now)).toBe(false);
    expect(mayReloadForUpdate(now - 61_000, now)).toBe(true);
  });

  it("Settings offers Install app on the staff side", () => {
    const settings = read("src/covert/components/EnterpriseViews.tsx");
    expect(settings).toMatch(/settingsRow\(\s*"Install app"/);
    expect(read("src/covert/guideContent.ts")).toContain('heading: "Install the app"');
  });
});
