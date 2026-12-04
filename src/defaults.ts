// The settings' shape and defaults, apart from their schema: the pages that show them hold no library.

export type ImageFormat = "png" | "jpeg";

export interface Settings {
  /** A folder under the browser's Downloads folder, segments joined by `/`. */
  readonly folder: string;
  /** The initial state of the popup's mask checkbox. */
  readonly maskByDefault: boolean;
  readonly imageFormat: ImageFormat;
}

export const DEFAULT_SETTINGS: Settings = {
  folder: "stepcapture",
  maskByDefault: false,
  imageFormat: "png",
};
