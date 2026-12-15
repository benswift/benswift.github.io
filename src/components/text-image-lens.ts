const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

export function mountLens(grid: HTMLElement, finish: () => void) {
  const frame = grid.parentElement!;
  const button = frame.querySelector<HTMLButtonElement>(".text-image-zoom")!;
  const lens = frame.querySelector<HTMLElement>(".text-image-lens")!;
  let copy: HTMLElement | undefined;
  let touch = false;
  let x = 0;
  let y = 0;
  button.hidden = false;

  function show(left: number, top: number) {
    if (!copy) {
      finish();
      const clone = grid.cloneNode(true);
      if (!(clone instanceof HTMLElement)) return;
      copy = clone;
      copy.removeAttribute("role");
      copy.removeAttribute("aria-label");
      lens.replaceChildren(copy);
      lens.hidden = false;
      button.setAttribute("aria-pressed", "true");
    }
    const radius = lens.offsetWidth / 2;
    const width = grid.offsetWidth;
    const height = grid.offsetHeight;
    x = clamp(left, 0, width);
    y = clamp(top, 0, height);
    const scale = Math.max(2, 18 / parseFloat(getComputedStyle(grid).fontSize));
    const cx = clamp(x, radius, width - radius);
    const cy = clamp(y, radius, height - radius);
    lens.style.translate = `${cx - radius}px ${cy - radius}px`;
    copy.style.transform = `translate(${radius - x * scale}px, ${radius - y * scale}px) scale(${scale})`;
  }

  function close() {
    lens.hidden = true;
    lens.replaceChildren();
    copy = undefined;
    button.setAttribute("aria-pressed", "false");
  }

  function point(event: MouseEvent) {
    const bounds = grid.getBoundingClientRect();
    show(event.clientX - bounds.left, event.clientY - bounds.top);
  }

  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    touch = event.pointerType === "touch";
    if (touch) return;
    button.setPointerCapture(event.pointerId);
    point(event);
  });
  button.addEventListener("pointermove", (event) => {
    if (!touch && button.hasPointerCapture(event.pointerId)) point(event);
  });
  button.addEventListener("lostpointercapture", () => {
    if (!touch) close();
  });
  button.addEventListener("blur", close);
  button.addEventListener("click", (event) => {
    if (event.detail !== 0 && !touch) return;
    if (copy) close();
    else if (event.detail !== 0) point(event);
    else show(grid.offsetWidth / 2, grid.offsetHeight / 2);
  });
  button.addEventListener("keydown", (event) => {
    if (!copy) return;
    const step = parseFloat(getComputedStyle(grid).fontSize);
    switch (event.key) {
      case "ArrowUp":
        show(x, y - step);
        break;
      case "ArrowDown":
        show(x, y + step);
        break;
      case "ArrowLeft":
        show(x - 3 * step, y);
        break;
      case "ArrowRight":
        show(x + 3 * step, y);
        break;
      case "Escape":
        close();
        break;
      default:
        return;
    }
    event.preventDefault();
  });
}
