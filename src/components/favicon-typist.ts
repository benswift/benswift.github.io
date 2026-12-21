// Types the favicon's four letters into the browser tab, once for each page
// load. No browser animates an SVG favicon itself, so each frame is the
// icon's own SVG with a style added, set as the icon link's href.

import { readPaused } from "./wall-typist";

const LETTERS = 4;
// Before the mark clears, and then between one letter and the next.
const WAIT = 900;
const STEP = 230;

/**
 * The mark at each step of being typed: the letters typed so far, the
 * newest one in white, and a caret in the cell the next goes in. The last
 * frame is every letter and no caret. `public/favicon.svg` names its
 * letters `.k0`--`.k3` and holds a hidden caret `.c0`--`.c3` for each.
 */
export function typingFrames(svg: string): string[] {
  return Array.from({ length: LETTERS + 1 }, (_, typed) => {
    const untyped =
      typed < LETTERS ? `.k${typed},.k${typed}~.k{display:none}.c${typed}{display:inline}` : "";
    const newest = typed > 0 ? `.k${typed - 1}{fill:#fff}` : "";
    return svg.replace("</svg>", `<style>${untyped}${newest}</style></svg>`);
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function typeFavicon(link: HTMLLinkElement) {
  const still =
    readPaused() ||
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.visibilityState !== "visible";
  if (still) return;
  const home = link.href;
  const response = await fetch(home);
  if (!response.ok) return;
  const frames = typingFrames(await response.text());
  await sleep(WAIT);
  for (const frame of frames) {
    // A tab in the background keeps the whole mark.
    if (document.visibilityState !== "visible") break;
    link.href = `data:image/svg+xml,${encodeURIComponent(frame)}`;
    await sleep(STEP);
  }
  link.href = home;
}
