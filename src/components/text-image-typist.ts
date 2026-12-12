import { mountLens } from "./text-image-lens";
import { rowAnimation } from "../utils/typed-art/row-animation";
import { pickStyle, schedule } from "../utils/typed-art/typing-plan";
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
    const spans = rows.map((_, row) => ({ row, from: 0, to: cols, duration: 500 }));
    const plan = schedule(spans, 4000, nextStyle(), Math.random);
    animations = plan.map((step) => {
      const { clips, timing } = rowAnimation(step, cols, Math.ceil(cols / 4));
      return rows[step.row].animate(clips, { ...timing, fill: "backwards" });
    });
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
