import { describe, expect, it } from "vitest";
import {
  EMPTY_EVENT_DRAFT,
  briefTimeLabel,
  draftForCreate,
  roleOptions,
  fourthRopeStaff,
  guessTimezone,
  type WizardContact,
} from "./eventWizard";

const contact = (patch: Partial<WizardContact>): WizardContact => ({
  id: "c1",
  name: "Someone",
  category: "fr_broadcast",
  role: "Camera",
  roles: [],
  linkedUserId: null,
  linkedRole: null,
  sortOrder: 0,
  ...patch,
});

describe("new event wizard rules (kept in step with Covert OS)", () => {
  it("autofills the 4th Rope personnel in manual order and fills positions by role", () => {
    const staff = fourthRopeStaff([
      contact({ id: "b", name: "Kai", category: "fr_broadcast", role: "Head of Production and Broadcast", sortOrder: 2 }),
      contact({
        id: "p",
        name: "Prime",
        category: "fr_executive",
        role: "Director of Operations / Executive Producer",
        linkedUserId: "user-prime",
        linkedRole: "owner_admin",
        sortOrder: 1,
      }),
      contact({ id: "w", name: "Wrestler", category: "wrestling_talent", role: "Wrestler" }),
    ]);
    expect(staff.map((s) => s.name)).toEqual(["Prime", "Kai"]);
    expect(staff[0]).toMatchObject({
      personId: "user-prime",
      tier: "admin",
      department: "Executive Leadership & Show Authority",
      positions: ["Director of Operations / Executive Producer"],
      fromTemplate: true,
    });
    expect(staff[1]).toMatchObject({ contactId: "b", tier: "crew", positions: ["Broadcast lead"] });
  });

  it("calls the show start Bell time on 4th Rope shows", () => {
    expect(briefTimeLabel("showStart", "4th Rope")).toBe("Bell time");
    expect(briefTimeLabel("doors", "Pop-up")).toBe("Open");
  });

  it("sends a trimmed draft with the event's timezone and no empty rows", () => {
    const sent = draftForCreate({
      ...EMPTY_EVENT_DRAFT,
      name: "  Spring Clash ",
      city: "Chicago, IL",
      staff: [
        { name: "  Maya ", role: "" },
        { name: "   ", role: "Nobody" },
      ],
      schedule: [
        { time: "15:00", task: "Load in" },
        { time: "", task: "  " },
      ],
    });
    expect(sent.name).toBe("Spring Clash");
    expect(sent.timezone).toBe("America/Chicago");
    expect(sent.staff).toEqual([{ name: "Maya", role: "Crew" }]);
    expect(sent.schedule).toEqual([{ time: "15:00", task: "Load in" }]);
    expect(sent).not.toHaveProperty("readinessKeys");
    expect(draftForCreate({ ...EMPTY_EVENT_DRAFT, name: "x", readinessKeys: [] }).readinessKeys).toEqual([]);
  });

  it("offers role presets: the section's Crew roles first, each role once", () => {
    const labels = roleOptions({
      type: "4th Rope",
      category: "fr_retail",
      contacts: [
        { category: "fr_retail", role: "Director of Retail", roles: [{ category: "fr_retail", role: "Director of Retail" }] },
        { category: "fr_retail", role: "merchandise manager", roles: [{ category: "fr_retail", role: "merchandise manager" }] },
      ],
    }).map((o) => o.label);
    expect(labels.slice(0, 2)).toEqual(["Director of Retail", "merchandise manager"]);
    expect(labels).toContain("Referee");
    expect(labels.filter((l) => l.toLowerCase() === "merchandise manager")).toHaveLength(1);
    expect(roleOptions({ type: "Concert" }).map((o) => o.label)).not.toContain("Referee");
  });

  it("guesses timezones the way Covert OS does", () => {
    expect(guessTimezone("Paris, TX")).toBe("America/Chicago");
    expect(guessTimezone("London")).toBe("Europe/London");
    expect(guessTimezone("Philadelphia, PA 19147")).toBe("America/New_York");
  });
});
