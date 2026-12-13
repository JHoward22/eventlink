import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  backOrReplaceUiHistory,
  clearUiHistoryState,
  pushUiHistory,
  replaceUiHistory,
  uiHistoryEntry,
} from "./uiHistory";

describe("scoped UI history", () => {
  beforeEach(() => {
    window.history.replaceState({ covertDepth: 0 }, "", "/app/events");
  });

  it("stores exact nested views without changing the route", () => {
    replaceUiHistory("promoter", { page: "events" });
    pushUiHistory("promoter", { page: "event", eventId: "EV-1" });

    expect(window.location.pathname).toBe("/app/events");
    expect(window.history.state.covertDepth).toBe(1);
    expect(uiHistoryEntry("promoter")).toEqual({ page: "event", eventId: "EV-1" });
    expect(uiHistoryEntry("fan")).toBeNull();
  });

  it("uses browser back for an in-app entry and a deterministic fallback at depth zero", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    const apply = vi.fn();
    replaceUiHistory("fan", { page: "home" });
    pushUiHistory("fan", { page: "event" });
    backOrReplaceUiHistory("fan", { page: "home" }, apply);
    expect(back).toHaveBeenCalledOnce();
    expect(apply).not.toHaveBeenCalled();

    window.history.replaceState(
      { covertDepth: 0, eventlinkUi: { scope: "fan", view: { page: "event" } } },
      "",
      "/",
    );
    backOrReplaceUiHistory("fan", { page: "home" }, apply);
    expect(apply).toHaveBeenCalledWith({ page: "home" });
  });

  it("clears nested state when navigating to a primary route", () => {
    expect(
      clearUiHistoryState({
        covertDepth: 3,
        eventlinkUi: { scope: "fan", view: { page: "profile" } },
        retained: true,
      }),
    ).toEqual({ covertDepth: 3, retained: true });
  });
});
