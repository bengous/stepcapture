// The settings' shape and defaults, apart from their schema: the pages that show them hold no library.

export type ImageFormat = "png" | "jpeg";

/**
 * Where the recording shows while the tester works: Chrome's side panel, which the toolbar icon opens and which stays
 * open; the popup, which closes as soon as the page is clicked; or a widget in the recorded page, which the tester
 * drags anywhere, with the popup to start.
 */
export type Surface = "panel" | "popup" | "widget";

export const SURFACES: readonly Surface[] = ["panel", "popup", "widget"];

export interface Settings {
  /** A folder under the browser's Downloads folder, segments joined by `/`. */
  readonly folder: string;
  /** The initial state of the popup's mask checkbox. */
  readonly maskByDefault: boolean;
  readonly imageFormat: ImageFormat;
  /**
   * Whether the export keeps each screenshot as taken beside the one with the step's element framed; without, only
   * the framed one.
   */
  readonly cleanShots: boolean;
  readonly surface: Surface;
}

/** What `getSettings` answers: the settings, or why the stored ones do not read. */
export type SettingsRead =
  | { readonly readable: true; readonly settings: Settings }
  | { readonly readable: false; readonly detail: string };

export const DEFAULT_SETTINGS: Settings = {
  folder: "stepcapture",
  maskByDefault: false,
  imageFormat: "png",
  cleanShots: true,
  surface: "panel",
};
