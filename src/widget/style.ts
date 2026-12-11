// The widget's stylesheet, inside its shadow root: the page's style does not reach it, and it reaches nothing of the
// page. Graphite whatever the page, in the theme's dark scheme, so that it reads on a light page and a dark one alike.
// The page's fonts policy may refuse the extension's: it takes the system's.
import { DARK, SANS } from "../theme/palette.ts";

const KINDS = ["navigate", "click", "fill", "select", "check", "submit", "expect"] as const;

export const WIDGET_CSS = `
:host { all: initial; }
.w {
  position: absolute;
  left: 0;
  top: 0;
  box-sizing: border-box;
  pointer-events: auto;
  font: 13px/1.4 ${SANS};
  color: ${DARK.ink};
  background: ${DARK.surface};
  border: 1px solid color-mix(in srgb, ${DARK.ink} 14%, transparent);
  border-radius: 14px;
  box-shadow: 0 12px 32px -10px rgb(0 0 0 / 0.5), 0 2px 6px rgb(0 0 0 / 0.25);
  transform: translate3d(var(--left, 0px), var(--top, 0px), 0) scale(var(--lift, 1));
  transition: transform 460ms cubic-bezier(0.2, 1.3, 0.35, 1), box-shadow 200ms ease, border-radius 200ms ease;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  cursor: grab;
  will-change: transform;
}
.w *, .w *::before, .w *::after { box-sizing: border-box; }
.w.lifted {
  --lift: 1.035;
  cursor: grabbing;
  transition: box-shadow 150ms ease;
  box-shadow: 0 24px 54px -12px rgb(0 0 0 / 0.6), 0 4px 10px rgb(0 0 0 / 0.3);
}
.w.still { transition: none; }
.w.enter { animation: enter 220ms ease-out; }
@keyframes enter { from { opacity: 0; scale: 0.88; } }
.w[data-open="false"] { border-radius: 999px; }
.w[data-open="false"] .card, .w[data-open="true"] .pill { display: none; }
.w.unfolding .card { animation: unfold 200ms ease-out; }
@keyframes unfold { from { opacity: 0; } }
button {
  font: inherit;
  color: ${DARK.ink};
  background: ${DARK.soft};
  border: 1px solid ${DARK.line};
  border-radius: 8px;
  padding: 6px 10px;
  margin: 0;
  cursor: pointer;
  white-space: nowrap;
}
button:hover { border-color: ${DARK.muted}; }
button:focus-visible, .grip:focus-visible { outline: 2px solid ${DARK.accent}; outline-offset: 2px; }
button.primary { flex: 1; font-weight: 600; color: ${DARK.accentInk}; background: ${DARK.accent}; border-color: ${DARK.accent}; }
button.primary:hover { filter: brightness(1.06); }
.pill {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 13px 7px 11px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  cursor: inherit;
}
.card { display: grid; gap: 8px; width: 292px; padding: 6px 10px 10px; }
.grip { display: flex; justify-content: center; padding: 2px 0 0; border-radius: 6px; }
.grip::before { content: ""; width: 32px; height: 4px; border-radius: 2px; background: ${DARK.line}; }
.w:hover .grip::before { background: ${DARK.muted}; }
.head { display: flex; align-items: center; gap: 8px; min-height: 26px; padding-left: 2px; }
.status { flex: 1; min-width: 0; overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: ${DARK.muted}; }
.w[data-recording] .dot { background: ${DARK.recording}; animation: pulse 1.8s ease-out infinite; }
@keyframes pulse {
  from { box-shadow: 0 0 0 0 color-mix(in srgb, ${DARK.recording} 60%, transparent); }
  70%, to { box-shadow: 0 0 0 7px color-mix(in srgb, ${DARK.recording} 0%, transparent); }
}
.icon {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border-color: transparent;
  background: transparent;
  color: ${DARK.muted};
  font-size: 15px;
  line-height: 1;
}
.icon:hover { color: ${DARK.ink}; background: ${DARK.soft}; border-color: transparent; }
.lines {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 6px 2px;
  list-style: none;
  border-top: 1px solid ${DARK.line};
  border-bottom: 1px solid ${DARK.line};
}
.lines:empty { display: none; }
.line { display: grid; grid-template-columns: 20px auto minmax(0, 1fr); gap: 6px; align-items: baseline; font-size: 12px; }
.line.fresh { animation: fresh 700ms ease-out; }
@keyframes fresh { from { opacity: 0.3; transform: translateY(4px); } }
.n { color: ${DARK.muted}; text-align: right; font-variant-numeric: tabular-nums; }
.verb { font-weight: 600; color: var(--kind, ${DARK.ink}); }
.what { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${KINDS.map((kind) => `[data-kind="${kind}"] { --kind: ${DARK[kind]}; }`).join("\n")}
.actions { display: flex; gap: 6px; }
.exported { margin: 0; font-size: 11.5px; color: ${DARK.muted}; overflow-wrap: anywhere; }
.exported.bad { color: ${DARK.bad}; }
.exported:empty { display: none; }
.lost { margin: 0; padding: 6px 8px; border-left: 3px solid ${DARK.bad}; border-radius: 4px; font-size: 12px; line-height: 1.35; color: ${DARK.ink}; background: ${DARK.soft}; }
.lost:empty { display: none; }
.lost-mark { font-weight: 700; color: ${DARK.bad}; }
@media print {
  .w { display: none !important; }
}
@media (prefers-reduced-motion: reduce) {
  .w, .w.lifted { transition: none; }
  .w.enter, .w.unfolding .card, .line.fresh { animation: none; }
  .w[data-recording] .dot { animation: none; }
}
`;
