import { mountLens } from "./text-image-lens";
import { readPaused } from "./wall-typist";

// Lay down every fourth line, halve the gaps, then fill the remaining lines.
function reveal(row: HTMLElement, index: number, count: number, cols: number) {
  const [start, spread, duration] =
    index % 4 === 0 ? [0, 250, 320] : index % 2 === 0 ? [450, 950, 480] : [1350, 1900, 600];
  return row.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }], {
    delay: start + spread * (index / count) + Math.random() * 100,
    duration,
    easing: `steps(${Math.ceil(cols / 4)})`,
    fill: "backwards",
  });
}

export function mountTextImage(grid: HTMLElement) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const toggle = document.querySelector(".wall-toggle");
  const rows = [...grid.querySelectorAll<HTMLElement>(".text-image-row")];
  const cols = Number(getComputedStyle(grid).getPropertyValue("--cols"));
  let animations: Animation[] = [];

  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    grid.removeAttribute("data-waiting");
    grid.dataset.typing = "";
    document.dispatchEvent(new Event("image-typing"));
    animations = rows.map((row, i) => reveal(row, i, rows.length, cols));
    void Promise.all(animations.map((a) => a.finished)).then(finish, finish);
  });

  function finish() {
    observer.disconnect();
    toggle?.removeEventListener("click", finish);
    motion.removeEventListener("change", finish);
    grid.removeAttribute("data-waiting");
    for (const animation of animations) animation.cancel();
    animations = [];
    if (grid.hasAttribute("data-typing")) {
      grid.removeAttribute("data-typing");
      document.dispatchEvent(new Event("image-typing"));
    }
  }

  mountLens(grid, finish);
  if (!cols || readPaused() || motion.matches) return;
  toggle?.addEventListener("click", finish);
  motion.addEventListener("change", finish);
  grid.dataset.waiting = "";
  observer.observe(grid);
}
