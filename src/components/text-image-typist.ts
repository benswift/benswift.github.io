import { mountLens } from "./text-image-lens";
import { rowAnimation } from "../utils/typed-art/row-animation";
import { pickStyle, type RowTyping, schedule } from "../utils/typed-art/typing-plan";
import { readPaused } from "./wall-typist";

function nextStyle() {
  const forced = new URLSearchParams(location.search).get("typing");
  const key = "text-image-style";
  try {
    const style = pickStyle(sessionStorage.getItem(key), forced, Math.random);
    sessionStorage.setItem(key, style);
    return style;
  } catch {
    return pickStyle(null, forced, Math.random);
  }
}

// A letter of something set over the grid takes this long to type.
const LETTER = 45;

/**
 * Types a label lying over the grid (one with `data-typed="row,col,cells,letters"`)
 * when the typing of its row reaches it.
 */
function typeLabel(label: HTMLElement, plan: readonly RowTyping[], cols: number) {
  const [row, col, cells, letters] = (label.dataset.typed ?? "").split(",").map(Number);
  const step = plan.find((typing) => typing.row === row);
  if (!step) return [];
  const middle = (col + cells / 2) / cols;
  const reached =
    step.origin === "left"
      ? col / cols
      : step.origin === "right"
        ? 1 - (col + cells) / cols
        : Math.abs(middle - 0.5) * 2;
  return label.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], {
    delay: step.delay + step.duration * reached,
    duration: letters * LETTER,
    easing: `steps(${letters})`,
    fill: "backwards",
  });
}

export function mountTextImage(grid: HTMLElement) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const toggle = document.querySelector(".wall-toggle");
  const frame = grid.parentElement!;
  const rows = [...grid.querySelectorAll<HTMLElement>(".text-image-row")];
  const labels = [...frame.querySelectorAll<HTMLElement>("[data-typed]")];
  const cols = Number(getComputedStyle(grid).getPropertyValue("--cols"));
  let animations: Animation[] = [];

  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    grid.removeAttribute("data-waiting");
    grid.dataset.typing = "";
    document.dispatchEvent(new Event("image-typing"));
    const spans = rows.map((_, row) => ({ row, from: 0, to: cols, duration: 500 }));
    const plan = schedule(spans, 4000, nextStyle(), Math.random);
    animations = [
      ...plan.map((step) => {
        const { clips, timing } = rowAnimation(step, cols, Math.ceil(cols / 4));
        return rows[step.row].animate(clips, { ...timing, fill: "backwards" });
      }),
      ...labels.flatMap((label) => typeLabel(label, plan, cols)),
    ];
    void Promise.all(animations.map((a) => a.finished)).then(finish, finish);
  });

  function finish() {
    observer.disconnect();
    toggle?.removeEventListener("click", finish);
    motion.removeEventListener("change", finish);
    frame.removeEventListener("focusin", finish);
    grid.removeAttribute("data-waiting");
    for (const animation of animations) animation.cancel();
    animations = [];
    if (grid.hasAttribute("data-typing")) {
      grid.removeAttribute("data-typing");
      document.dispatchEvent(new Event("image-typing"));
    }
  }

  if (frame.querySelector(".text-image-zoom")) mountLens(grid, finish);
  if (!cols || readPaused() || motion.matches) return;
  toggle?.addEventListener("click", finish);
  motion.addEventListener("change", finish);
  // A label that takes the keyboard's focus has to be there to see.
  frame.addEventListener("focusin", finish);
  grid.dataset.waiting = "";
  observer.observe(grid);
}
