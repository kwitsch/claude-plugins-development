/** What the module keeps between hooks about the toolbar widgets. */
type UiState = {
  /** The missing jev-api tools of the last applied listing; undefined before the first one. */
  jevState: string | undefined;
  /** The last content sent per widget id (JSON), so an unchanged widget is not sent again. */
  sent: Map<string, string>;
  /** Whether the `auto` tool is registered. */
  isToolReady: boolean;
  /** Whether a failure was logged since the last success. */
  isLogged: boolean;
  /** Serializes the syncs, so a late one cannot overwrite a newer one. */
  chain: Promise<unknown>;
};

/** The module-level widget state. */
export const ui: UiState = { jevState: undefined, sent: new Map(), isToolReady: false, isLogged: false, chain: Promise.resolve() };

/** Forgets what was sent and the jev-api listing (`session.start`): widgets and tool are sent and registered again. */
export function resetUi() {
  ui.jevState = undefined;

  ui.sent.clear();

  ui.isToolReady = false;

  ui.isLogged = false;
}
