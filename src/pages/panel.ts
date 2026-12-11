// What the side panel does apart from the popup it shares its page with: it stays open the whole test, so Effacer
// asks again before it clears.

/** How long Effacer waits for its second click. */
const CONFIRM_MS = 4000;
const ASK_AGAIN = "Confirmer l'effacement";

/** Whether a click on Effacer clears: a first click asks again on the button, a second within `CONFIRM_MS` confirms. */
export function clearConfirmed(clear: HTMLButtonElement): boolean {
  if (clear.classList.contains("confirm")) {
    return true;
  }
  const label = clear.textContent;
  clear.classList.add("confirm");
  clear.textContent = ASK_AGAIN;
  setTimeout(() => {
    clear.classList.remove("confirm");
    clear.textContent = label;
  }, CONFIRM_MS);
  return false;
}
