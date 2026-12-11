import { FollowedSchema, inTurn, isSaving, settled, startDownload } from "../export/downloads.ts";
import { cardMarkdown, folderName } from "../export/report.ts";
import type { RequestOf } from "../messages.ts";
import { loadSettings } from "../settings/settings.ts";
import { tellPage } from "../worker/run-command.ts";
import { z } from "../zod.ts";
// The element card as files, for a page that refuses the clipboard: `element.md` and `element.png` downloaded under
// the export folder, followed under `cards` until each one has landed or not, and then the page told which.
import { topFrameTab } from "./card-region.ts";

const IMAGE_FILE = "element.png";

/** A file the browser refused to start: there is no download to follow, only its reason. */
const RefusedSchema = z.object({
  file: z.string(),
  arrival: z.object({ state: z.literal("interrupted"), error: z.string() }),
});
const CardFilesSchema = z.array(
  z.object({ tabId: z.int(), files: z.array(z.union([FollowedSchema, RefusedSchema])) }),
);
type CardFiles = z.infer<typeof CardFilesSchema>;
type CardFile = CardFiles[number]["files"][number];

const waits = ({ files }: CardFiles[number]): boolean =>
  files.some((file) => "id" in file && isSaving(file));

async function started(file: string, url: string): Promise<CardFile> {
  try {
    return await startDownload(file, url);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { file, arrival: { state: "interrupted", error: reason } };
  }
}

async function followed(): Promise<CardFiles> {
  const { cards } = await chrome.storage.local.get("cards");
  return CardFilesSchema.parse(cards ?? []);
}

/** Tells each page whose card files have all settled what became of them, and keeps following the others. */
export function settleCards(): Promise<void> {
  return inTurn(async () => {
    const before = await followed();
    if (before.length === 0) {
      return;
    }
    const now = await Promise.all(
      before.map(async (card) => ({
        ...card,
        // oxlint-disable-next-line typescript/await-thenable -- a file already settled is passed as it is.
        files: await Promise.all(card.files.map((file) => ("id" in file ? settled(file) : file))),
      })),
    );
    const waiting = now.filter((card) => waits(card));
    await (waiting.length === 0
      ? chrome.storage.local.remove("cards")
      : chrome.storage.local.set({ cards: waiting }));
    for (const { tabId, files } of now.filter((card) => !waits(card))) {
      await tellPage(tabId, { type: "card-saved", files }, 0).catch((error: unknown) => {
        console.warn("stepcapture: the page that asked for the card files is gone:", error);
      });
    }
  });
}

/** Downloads the card under the export folder; the same element saved within the same second is the same card. */
export async function saveCard(
  { card, image, imageError }: RequestOf<"save-card">,
  sender: chrome.runtime.MessageSender,
): Promise<null> {
  const tab = topFrameTab(sender);
  if (tab.id === undefined) {
    throw new Error("The tab that asked for the card files has no id.");
  }
  const { role, tag, name } = card.target.description;
  const { folder } = await loadSettings();
  const cardFolder = `${folder}/${folderName({
    startedAt: new Date().toISOString(),
    name: `element ${role || tag} ${name}`,
  })}`;
  const text = cardMarkdown(
    card,
    image === null
      ? { kind: "none", error: imageError ?? "no screenshot" }
      : { kind: "file", file: IMAGE_FILE },
  );
  const files = [
    {
      file: `${cardFolder}/element.md`,
      url: `data:text/markdown;charset=utf-8,${encodeURIComponent(text)}`,
    },
    ...(image === null ? [] : [{ file: `${cardFolder}/${IMAGE_FILE}`, url: image }]),
  ];
  // Each file is started, or its refusal kept, before any is stored: a file stored alone could settle and be reported
  // as the whole card.
  const cardFiles: CardFile[] = [];
  for (const { file, url } of files) {
    cardFiles.push(await started(file, url));
  }
  const tabId = tab.id;
  await inTurn(async () => {
    await chrome.storage.local.set({ cards: [...(await followed()), { tabId, files: cardFiles }] });
  });
  // A download that needs no dialog may end before it is stored: the files are read once more after.
  await settleCards();
  return null;
}
