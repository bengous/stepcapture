// A short line at the bottom of the page that says what a click did: saved where, exported, undone. It goes away by
// itself; a screen reader reads it (`role="status"`).

/** How long a notice stays, in milliseconds. */
const SHOWN_FOR = 3200;

let box: HTMLElement | null = null;
let timer = 0;

export function notice(text: string): void {
  if (box === null) {
    box = document.createElement("div");
    box.className = "notice";
    box.setAttribute("role", "status");
    document.body.append(box);
  }
  const shown = box;
  shown.textContent = text;
  shown.classList.add("shown");
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    shown.classList.remove("shown");
  }, SHOWN_FOR);
}
