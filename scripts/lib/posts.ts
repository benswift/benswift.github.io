import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { parseFrontmatter } from "./frontmatter.ts";

export interface PostData {
  title: string;
  path: string;
  date: string;
  description: string;
  tags: string[];
  textContent: string;
  contentHash: string;
  filePath: string;
  /** Whether this post may be cross-posted to Bluesky (frontmatter `crosspost: false` opts out). */
  crosspost: boolean;
  /** The hero the post chooses for itself (frontmatter `image`), as an absolute path. */
  image?: string;
}

/** Date-prefixed slug (e.g. 2026-02-18-my-post), used for hero image filenames. */
export function pathToSlugKey(postPath: string): string {
  const match = postPath.match(/\/blog\/(\d{4})\/(\d{2})\/(\d{2})\/(.+)/);
  if (!match) throw new Error(`Invalid post path: ${postPath}`);
  const [, year, month, day, slug] = match;
  return `${year}-${month}-${day}-${slug}`;
}

const TID_ALPHABET = "234567abcdefghijklmnopqrstuvwxyz";
const MICROS_PER_DAY = 86_400_000_000n;

/**
 * A valid atproto TID computed from fixed inputs rather than the clock, so a
 * record's AT-URI stays reproducible from its date and seed. The timestamp is
 * midnight UTC on `date` plus a hash-derived offset within that day, and the
 * clock id takes ten more hash bits, so TIDs sort by date and same-day seeds
 * don't collide.
 */
export function deterministicTid(date: string, seed: string): string {
  const midnight = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(midnight)) throw new Error(`Invalid date: ${date}`);
  const hash = BigInt(`0x${createHash("sha256").update(seed).digest("hex").slice(0, 16)}`);
  const micros = BigInt(midnight) * 1000n + ((hash >> 10n) % MICROS_PER_DAY);
  let n = (micros << 10n) | (hash & 0x3ffn);
  let tid = "";
  for (let i = 0; i < 13; i++) {
    tid = TID_ALPHABET[Number(n & 31n)] + tid;
    n >>= 5n;
  }
  return tid;
}

/** The site.standard.document rkey for a post: a TID reproducible from its URL path. */
export function pathToRkey(postPath: string): string {
  const slugKey = pathToSlugKey(postPath);
  return deterministicTid(slugKey.slice(0, 10), postPath);
}

/**
 * The URL path for a post file. Astro slugifies filenames to make URLs, so a
 * name that isn't already its own slug would give the record a different path
 * (and rkey) from the page.
 */
export function extractPostPath(relativePath: string): string {
  const withoutExt = relativePath.replace(/\.mdx?$/, "");
  if (!/^[a-z0-9_/-]+$/.test(withoutExt)) {
    throw new Error(`Post filename must be a lowercase URL slug: ${relativePath}`);
  }
  return `/${withoutExt}`;
}

export function computeHash(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

/** Bumped when records are built differently, so every record is written again. */
export const RECORD_VERSION = 2;

/** The site's oldschool-dash convention: `---` is an em dash, `--` an en dash. */
export function typographicDashes(text: string): string {
  return text.replaceAll("---", "—").replaceAll("--", "–");
}

const ENTITIES: Record<string, string> = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&nbsp;": " ",
  "&amp;": "&",
};

/**
 * Reduce markdown/MDX body text to plain text for the Standard.site
 * `textContent` field, which the lexicon defines as a plaintext representation
 * of the document with no markdown or other formatting. Drops fenced code,
 * JSX/HTML, MDX imports, container directives, thematic breaks and footnote
 * markers; unwraps links, images, tables and inline code; and strips heading,
 * list and blockquote markers and emphasis.
 */
export function toPlainText(markdown: string): string {
  return (
    markdown
      .replaceAll(/```[\s\S]*?```/g, " ")
      .replaceAll(/^(?:import|export)\s.+$/gm, " ")
      .replaceAll(/<([A-Za-z][\w-]*)\b[^>]*>[\s\S]*?<\/\1>/g, " ")
      .replaceAll(/<[A-Za-z][^>]*\/?>/g, " ")
      .replaceAll(/^\s*:::.*$/gm, " ")
      .replaceAll(/^\s{0,3}-{3,}\s*$/gm, " ")
      .replaceAll(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+(?:\s*:?-{2,}:?)?\s*$/gm, " ")
      .replaceAll(/^\s*\|.*\|\s*$/gm, (row) => row.replaceAll("|", " "))
      .replaceAll(/\[\^[^\]]+\]:?/g, "")
      .replaceAll(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      // Dashes are typographic everywhere except inside code (`--force`).
      .replaceAll(/(`+)([\s\S]*?[^`])\1(?!`)|-{2,3}/g, (match, _ticks, code?: string) =>
        code === undefined ? typographicDashes(match) : code,
      )
      .replaceAll(/^\s{0,3}#{1,6}\s+/gm, "")
      .replaceAll(/^\s{0,3}>\s?/gm, "")
      .replaceAll(/^\s{0,3}(?:[-*+]|\d+\.)\s+/gm, "")
      .replaceAll(/(\*\*|__|\*|_|~~)/g, "")
      .replaceAll(/&(?:lt|gt|quot|nbsp|amp);/g, (entity) => ENTITIES[entity])
      .replaceAll(/\s+/g, " ")
      .trim()
  );
}

interface PostFrontmatter {
  title?: string;
  description?: string;
  tags?: string[] | string;
  published?: boolean;
  crosspost?: boolean;
  image?: string;
}

export function discoverPosts(blogDir: string): PostData[] {
  const posts: PostData[] = [];

  function scanDir(dir: string) {
    if (!fs.existsSync(dir)) return;
    for (const item of fs.readdirSync(dir)) {
      const fullPath = path.join(dir, item);
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory() && item !== "tag") {
        scanDir(fullPath);
      } else if ((item.endsWith(".md") || item.endsWith(".mdx")) && item !== "index.md") {
        const raw = fs.readFileSync(fullPath, "utf8");
        const { data: fm, content: body } = parseFrontmatter<PostFrontmatter>(raw);

        if (fm.published === false) continue;

        const relativePath = path.relative(path.resolve(blogDir, ".."), fullPath);
        const postPath = extractPostPath(relativePath);

        const dateMatch = postPath.match(/\/blog\/(\d{4})\/(\d{2})\/(\d{2})\//);
        if (!dateMatch) continue;
        const [, year, month, day] = dateMatch;
        const date = `${year}-${month}-${day}`;

        let tags: string[] = [];
        if (Array.isArray(fm.tags)) {
          tags = fm.tags.map(String);
        } else if (typeof fm.tags === "string") {
          tags = fm.tags.split(/\s+/).filter(Boolean);
        }

        const description = typographicDashes(fm.description || "");
        const textContent = toPlainText(body);

        posts.push({
          title: typographicDashes(fm.title || "") || item.replace(/\.mdx?$/, ""),
          path: postPath,
          date,
          description,
          tags,
          textContent,
          contentHash: computeHash(raw),
          filePath: fullPath,
          crosspost: fm.crosspost !== false,
          image: fm.image ? path.resolve(dir, fm.image) : undefined,
        });
      }
    }
  }

  scanDir(blogDir);
  return posts.toSorted((a, b) => b.date.localeCompare(a.date));
}
