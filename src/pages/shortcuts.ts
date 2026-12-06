// The keys the browser really assigned to the extension's commands, as the popup and the settings page show them.

/** Every command with its key, `""` when the browser left it unassigned (another extension held it). */
export async function assignedKeys(): Promise<ReadonlyMap<string, string>> {
  const commands = await chrome.commands.getAll();
  return new Map(
    commands.flatMap(({ name, shortcut }) => (name === undefined ? [] : [[name, shortcut ?? ""]])),
  );
}

/** A key as `<kbd>` elements, one per key of the combination. */
export function keyElements(shortcut: string): HTMLElement[] {
  return shortcut.split("+").map((part) => {
    const kbd = document.createElement("kbd");
    kbd.textContent = part;
    return kbd;
  });
}
