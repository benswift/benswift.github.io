// Move neighbouring runs of letters together. The lens clones the grid, so
// only the original grid applies the offsets.
export function mountPortrait(grid: HTMLElement) {
  const frame = grid.parentElement!;
  const lens = frame.querySelector<HTMLElement>(".text-image-lens")!;
  const toggle = document.querySelector(".wall-toggle");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const rows = Array.from(grid.children, (row) => [
    ...row.querySelectorAll<HTMLElement>(":scope > span"),
  ]);
  let active = new Set<HTMLElement>();
  let pending = 0;

  function reset() {
    cancelAnimationFrame(pending);
    pending = 0;
    for (const run of active) run.style.removeProperty("--push");
    active.clear();
  }

  function updateMotion() {
    reset();
    grid.toggleAttribute(
      "data-portrait",
      !motion.matches && toggle?.getAttribute("aria-pressed") !== "true",
    );
  }

  function push(event: PointerEvent) {
    if (
      !event.isPrimary ||
      !grid.hasAttribute("data-portrait") ||
      grid.matches("[data-waiting], [data-typing]")
    )
      return;
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      pending = 0;
      const bounds = grid.getBoundingClientRect();
      const circle = lens.getBoundingClientRect();
      const radius = circle.width / 2;
      const x = (radius ? circle.left + radius : event.clientX) - bounds.left;
      const y = (radius ? circle.top + radius : event.clientY) - bounds.top;
      const em = bounds.height / rows.length;
      const reach = radius ? em * 3 : Math.max(32, em * 7);
      const offsets = new Map<HTMLElement, string>();
      const first = Math.max(0, Math.floor((y - radius - reach) / em));
      for (let i = first; i < rows.length && i * em < y + radius + reach; i++) {
        const dy = (i + 0.5) * em - y;
        for (const run of rows[i]) {
          // Layout offsets ignore the current animation.
          const dx = run.offsetLeft + run.offsetWidth / 2 - x;
          const distance = Math.hypot(dx, dy);
          const gap = distance - radius;
          if (gap >= reach || gap < -em) continue;
          const strength =
            (em * 1.35 * (1 - Math.max(0, gap) / reach) ** 2) / Math.max(distance, em);
          offsets.set(run, `${dx * strength}px ${dy * strength}px`);
        }
      }
      for (const run of active) {
        if (!offsets.has(run)) run.style.removeProperty("--push");
      }
      for (const [run, offset] of offsets) {
        run.style.setProperty("--push", offset);
      }
      active = new Set(offsets.keys());
    });
  }

  updateMotion();
  motion.addEventListener("change", updateMotion);
  toggle?.addEventListener("click", () => queueMicrotask(updateMotion));
  frame.addEventListener("pointermove", push);
  frame.addEventListener("pointerdown", push);
  frame.addEventListener("pointerleave", reset);
  frame.addEventListener("pointercancel", reset);
  frame.addEventListener("lostpointercapture", reset);
  window.addEventListener("blur", reset);
}
