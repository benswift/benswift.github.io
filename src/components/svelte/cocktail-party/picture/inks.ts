// The inks, as the browser works them out from the site's colours.

import { TONES } from "./sheet";

// The visitor's, then the guests' six, then the rumour's (see party.ts).
const INKS = [
  "--text-color",
  "--ink-forest",
  "--ink-rust",
  "--ink-indigo",
  "--ink-teal",
  "--ink-oxblood",
  "--ink-navy",
  "--ink-plum",
] as const;

/** From nearly the paper to nearly black, as the site's text images go. */
function tone(ink: string, i: number): string {
  const depth = i / (TONES - 1);
  const lightness = 96 - 72 * depth ** 0.8;
  const strength = 0.25 + 0.75 * Math.min(1, depth * 1.4);
  return `oklch(from var(${ink}) ${lightness}% calc(c * ${strength}) h)`;
}

export interface Inks {
  inks: string[][];
  paper: string;
}

/** Plain colours for a canvas, read where `element` is on the page. */
export function readInks(element: HTMLElement): Inks {
  const swatch = document.createElement("i");
  swatch.hidden = true;
  element.append(swatch);
  const resolve = (colour: string) => {
    swatch.style.color = colour;
    return getComputedStyle(swatch).color;
  };
  const read = {
    inks: INKS.map((ink) => Array.from({ length: TONES }, (_, i) => resolve(tone(ink, i)))),
    paper: resolve("var(--background-color)"),
  };
  swatch.remove();
  return read;
}
