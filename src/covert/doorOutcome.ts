import type { DoorPlatform } from "./types";

/** sessionStorage key: the event to reopen when Eventbrite's sign-in sends the manager back. */
export const EVENTBRITE_RETURN_KEY = "eventlink:eventbrite-event";

/** The badge on every door result and guest row. */
export const PLATFORM_LABEL: Record<DoorPlatform, string> = {
  eventlink: "EventLink",
  eventbrite: "Eventbrite",
  posh: "Posh",
  unknown: "Not on any list",
};

export type DoorResultText = {
  status: "success" | "error";
  title: string;
  subtitle: string;
  unknownCode: boolean;
};

/** What staff see for a door decision, the same in the demo and in production. */
export function describeDoorResult(input: {
  result: string;
  platform: DoorPlatform;
  admitted?: number | null;
  admissions?: number | null;
  holderName?: string | null;
}): DoorResultText {
  const admissions = input.admissions ?? 1;
  const admitted = input.admitted ?? 0;
  const group = admissions > 1;
  const who = (input.holderName || "").trim();
  switch (input.result) {
    case "accepted":
      return {
        status: "success",
        title: "Admitted",
        subtitle: group
          ? `${admitted} of ${admissions} admitted${who ? ` · ${who}` : ""}`
          : who || "Ticket accepted.",
        unknownCode: false,
      };
    case "duplicate":
      return {
        status: "error",
        title: "Already checked in",
        subtitle: group
          ? `All ${admissions} on this order are already in.`
          : "This ticket was already used.",
        unknownCode: false,
      };
    case "revoked":
      return {
        status: "error",
        title: "Not valid",
        subtitle: "This ticket was cancelled or refunded.",
        unknownCode: false,
      };
    case "wrong_event":
      return {
        status: "error",
        title: "Wrong event",
        subtitle: "This ticket is for a different event.",
        unknownCode: false,
      };
    default:
      if (input.platform === "unknown") {
        return {
          status: "error",
          title: "Not on any list",
          subtitle: "Search the guest list by name, email or order number.",
          unknownCode: true,
        };
      }
      return {
        status: "error",
        title: "Not valid",
        subtitle: "Admission was not accepted.",
        unknownCode: false,
      };
  }
}
