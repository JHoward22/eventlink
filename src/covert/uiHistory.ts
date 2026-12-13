export type UiHistoryEntry<T = unknown> = {
  scope: string;
  view: T;
};

type EventLinkHistoryState = Record<string, unknown> & {
  covertDepth?: number;
  eventlinkUi?: UiHistoryEntry;
};

const currentState = (): EventLinkHistoryState =>
  ((window.history.state as EventLinkHistoryState | null) || {}) as EventLinkHistoryState;

export function uiHistoryEntry<T>(scope: string): T | null {
  const entry = currentState().eventlinkUi;
  return entry?.scope === scope ? (entry.view as T) : null;
}

export function uiHistoryScope(): string | null {
  return currentState().eventlinkUi?.scope ?? null;
}

export function replaceUiHistory<T>(scope: string, view: T) {
  const state = currentState();
  window.history.replaceState({ ...state, eventlinkUi: { scope, view } }, "", window.location.href);
}

export function pushUiHistory<T>(scope: string, view: T) {
  const state = currentState();
  const depth = Number(state.covertDepth ?? 0);
  window.history.pushState(
    { ...state, covertDepth: depth + 1, eventlinkUi: { scope, view } },
    "",
    window.location.href,
  );
}

export function clearUiHistoryState(state: EventLinkHistoryState | null | undefined) {
  const { eventlinkUi: _eventlinkUi, ...rest } = state || {};
  return rest;
}

export function backOrReplaceUiHistory<T>(scope: string, fallback: T, apply: (view: T) => void) {
  const state = currentState();
  if (state.eventlinkUi?.scope === scope && Number(state.covertDepth ?? 0) > 0) {
    window.history.back();
    return;
  }
  replaceUiHistory(scope, fallback);
  apply(fallback);
}
