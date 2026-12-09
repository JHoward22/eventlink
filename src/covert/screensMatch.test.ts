import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/**
 * Demo and production show the same screens, pages, buttons and flows: turning the demo off only
 * changes where the data comes from. Staff screens must not choose what to show by data mode.
 */
describe("demo and production show the same screens", () => {
  it("staff screens don't branch on demo or production", () => {
    const promoter = read("./components/PromoterViews.tsx");
    expect(promoter).not.toMatch(/productionMode|dataMode\s*===|isGlobalDemoMode/);
    expect(promoter).not.toContain("Demo gross");
    expect(read("./components/EventEditor.tsx")).not.toMatch(/dataMode|isGlobalDemoMode|productionMode/);
  });

  it("new and edited events use the one event screen", () => {
    const promoter = read("./components/PromoterViews.tsx");
    const app = read("./App.tsx");
    expect(promoter).toContain("<EventEditor");
    expect(app).toContain("<EventEditor");
    expect(promoter + app).not.toMatch(/NewEventWizard|TicketSetupPage|CreateEventFlow/);
  });

  it("the event screen uses the app's underline tab row and has no transfers switch", () => {
    const editor = read("./components/EventEditor.tsx");
    expect(editor).toContain('className="posh-tab-bar" role="tablist"');
    expect(editor).not.toMatch(/Allow ticket transfers/i);
  });
});
