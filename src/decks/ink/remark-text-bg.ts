// For decks with `theme: ink` in their frontmatter: read each slide's `![bg]`
// artwork and leave its tone map on the slide, for text-bg.ts to type. Runs
// after astromotion's deck plugins, on the `.slide-bg` and `.split-image`
// elements remarkDeckBg builds; those keep their image URL, which ink.css
// stops the browser fetching.

import { statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { textStream } from "../../components/text-image";
import {
  artKind,
  blankCodes,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  chalkCodes,
  encodeRuns,
  GRID_COLS,
  GRID_ROWS,
  inkCodes,
  placeCodes,
  SAMPLES_X,
  SAMPLES_Y,
} from "./tone-map";

// The parts of an MDX JSX element (mdast-util-mdx-jsx) this plugin reads.
interface Element {
  type: "mdxJsxFlowElement";
  name: string | null;
  attributes: { type: string; name?: string; value?: unknown }[];
  children: unknown[];
}

const DECKS_MARKER = "/src/decks/";

const isElement = (node: unknown): node is Element =>
  typeof node === "object" && node !== null && "type" in node && node.type === "mdxJsxFlowElement";

function attribute(node: Element, name: string): string {
  const found = node.attributes.find((a) => a.type === "mdxJsxAttribute" && a.name === name);
  return typeof found?.value === "string" ? found.value : "";
}

const hasClass = (node: Element, name: string) =>
  attribute(node, "class").split(" ").includes(name);

function setAttribute(node: Element, name: string, value: string) {
  node.attributes.push({ type: "mdxJsxAttribute", name, value });
}

/** The artwork's path on disk, from the URL remarkDeckBg wrote. */
function artworkPath(node: Element, deckPath: string): string | null {
  const url = /background-image: url\('([^']+)'\)/.exec(attribute(node, "style"))?.[1];
  const at = url?.indexOf(DECKS_MARKER) ?? -1;
  if (!url || at === -1) return null;
  const root = deckPath.slice(0, deckPath.lastIndexOf(DECKS_MARKER));
  return join(root, url.slice(at));
}

const cache = new Map<string, string | null>();

/** The picture's cell codes at `cols` wide, or null for a photograph. */
async function pictureCodes(
  path: string,
  cols: number,
  fit: "cover" | "contain",
): Promise<string | null> {
  const key = `${path}|${cols}|${fit}|${statSync(path).mtimeMs}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const kind = artKind(
    await sharp(path)
      .flatten({ background: "#fff" })
      .resize(480, 480, { fit: "inside" })
      .removeAlpha()
      .raw()
      .toBuffer(),
  );
  if (!kind) {
    cache.set(key, null);
    return null;
  }
  // Fitted at the size the picture has on the slide, then averaged down to
  // the sample grid, whose pixels aren't square.
  const ground = kind === "ink" ? "#fff" : "#000";
  const fitted = await sharp(path)
    .flatten({ background: ground })
    .resize(Math.round((cols * CANVAS_WIDTH) / GRID_COLS), CANVAS_HEIGHT, {
      fit,
      background: ground,
    })
    .png()
    .toBuffer();
  const rgb = await sharp(fitted)
    .resize(cols * SAMPLES_X, GRID_ROWS * SAMPLES_Y, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer();
  const codes = (kind === "ink" ? inkCodes : chalkCodes)(rgb, cols, GRID_ROWS);
  cache.set(key, codes);
  return codes;
}

/** A slide's own words, one phrase per heading or paragraph. */
function slidePhrases(section: Element): string[] {
  const phrases: string[] = [];
  const text = (node: unknown): string => {
    if (typeof node !== "object" || node === null) return "";
    if ("value" in node && typeof node.value === "string" && "type" in node) {
      return node.type === "text" || node.type === "inlineCode" ? node.value : "";
    }
    return "children" in node && Array.isArray(node.children)
      ? node.children.map(text).join("")
      : "";
  };
  const walk = (node: unknown) => {
    if (typeof node !== "object" || node === null || !("type" in node)) return;
    if (node.type === "heading" || node.type === "paragraph") {
      // An emoji is two cells wide and would push its row out of line.
      const phrase = text(node)
        .replaceAll(/\p{Extended_Pictographic}|\u200d|\ufe0f/gu, "")
        .trim();
      if (phrase) phrases.push(phrase);
    } else if (node.type !== "code" && "children" in node && Array.isArray(node.children)) {
      node.children.forEach(walk);
    }
  };
  walk(section);
  return phrases;
}

interface DeckFile {
  path?: string;
  data: { astro?: { frontmatter?: Record<string, unknown> } };
}

export function remarkDeckTextBg() {
  return async (tree: { children: unknown[] }, file: DeckFile) => {
    const deckPath = file.path?.replaceAll("\\", "/");
    const frontmatter = file.data.astro?.frontmatter ?? {};
    if (!deckPath?.endsWith(".deck.mdx") || frontmatter.theme !== "ink") return;
    const title = typeof frontmatter.title === "string" ? frontmatter.title : "";

    for (const section of tree.children) {
      if (!isElement(section) || section.name !== "section") continue;
      let codes = blankCodes();
      let drawn = false;
      let fullBleed = false;

      for (const child of section.children) {
        if (!isElement(child)) continue;
        if (hasClass(child, "slide-bg")) {
          const path = artworkPath(child, deckPath);
          const fit = attribute(child, "style").includes("background-size: contain")
            ? "contain"
            : "cover";
          const picture = path && (await pictureCodes(path, GRID_COLS, fit));
          if (!picture) continue;
          codes = picture;
          drawn = fullBleed = true;
          setAttribute(child, "data-text-bg", "");
        } else if (hasClass(child, "split-layout")) {
          const panes = child.children.filter(isElement);
          const index = panes.findIndex((pane) => hasClass(pane, "split-image"));
          if (index === -1) continue;
          const pane = panes[index];
          const path = artworkPath(pane, deckPath);
          const percent = Number(/width: ([\d.]+)%/.exec(attribute(pane, "style"))?.[1] ?? 50);
          const cols = Math.round((GRID_COLS * percent) / 100);
          const picture = path && (await pictureCodes(path, cols, "cover"));
          if (!picture) continue;
          codes = placeCodes(codes, picture, index === 0 ? 0 : GRID_COLS - cols, cols);
          drawn = true;
          setAttribute(pane, "data-text-bg", "");
        }
      }

      if (!drawn) continue;
      setAttribute(section, "data-tb", encodeRuns(codes));
      setAttribute(section, "data-tb-words", textStream([...slidePhrases(section), title]));
      if (fullBleed) setAttribute(section, "data-tb-full", "");
    }
  };
}
