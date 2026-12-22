import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { discoverGigs, gigRkey } from "../../scripts/lib/atproto-livecoding.ts";
import { discoverPosts, pathToRkey } from "../../scripts/lib/posts.ts";
import { readState } from "../../scripts/lib/state.ts";
import { readSyndication, syndicationRef } from "../../scripts/lib/syndication.ts";

const distDir = resolve(process.cwd(), "dist");
const page = (urlPath: string) => readFileSync(`${distDir}${urlPath}index.html`, "utf8");

const link = (html: string, rel: string) => html.match(`<link rel="${rel}" href="([^"]+)"`)?.[1];
const meta = (html: string, name: string) =>
  html.match(`<meta name="${name}" content="([^"]+)"`)?.[1];

describe.skipIf(!existsSync(distDir))("atproto tags on built pages", () => {
  const state = readState("atproto-state.json")!;
  const documentUri = (rkey: string) => `at://${state.did}/site.standard.document/${rkey}`;

  // The records are published from the source files and the tags from Astro's
  // entry ids, so this is what keeps the two from naming different things.
  it("every published record's page names that record", () => {
    const records = [
      ...discoverPosts("src/content/blog").map((p) => ({ path: p.path, rkey: pathToRkey(p.path) })),
      ...discoverGigs("src/content/livecoding").map((g) => ({
        path: `/livecoding/${g.slug}`,
        rkey: gigRkey(g.slug),
      })),
    ];
    expect(records.length).toBeGreaterThan(190);
    for (const { path, rkey } of records) {
      const html = page(`${path}/`);
      expect(link(html, "site.standard.document"), path).toBe(documentUri(rkey));
      expect(link(html, "site.standard.publication"), path).toBe(state.publicationAtUri);
      expect(meta(html, "at:canonical"), path).toBe(documentUri(rkey));
    }
  });

  it("the home page names the publication, and other pages only the account", () => {
    const home = page("/");
    expect(link(home, "site.standard.publication")).toBe(state.publicationAtUri);
    expect(meta(home, "at:canonical")).toBe(state.publicationAtUri);

    const blog = page("/blog/");
    expect(blog).not.toContain('rel="site.standard');
    expect(meta(blog, "at:canonical")).toBeUndefined();
    expect(meta(blog, "at:me")).toBe(`at://${state.did}`);
  });

  it("links announced posts, and only those, to their Bluesky thread", () => {
    const ledger = readSyndication("atproto-syndication.json");
    for (const { path } of discoverPosts("src/content/blog")) {
      const rkey = syndicationRef(ledger, path)?.uri.split("/").at(-1);
      const href = page(`${path}/`).match(/<a href="([^"]+)"[^>]*>Reply on Bluesky/)?.[1];
      expect(href, path).toBe(rkey && `https://bsky.app/profile/${state.did}/post/${rkey}`);
    }
  });

  it("no old post is missing from the ledger, as a renamed one would be", () => {
    const { posts } = readSyndication("atproto-syndication.json");
    const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const wouldAnnounce = discoverPosts("src/content/blog").filter(
      (p) => p.date < monthAgo && p.crosspost && !(p.path in posts),
    );
    expect(wouldAnnounce.map((p) => p.path)).toEqual([]);
  });

  it("no page loads the old comments widget", () => {
    expect(page("/blog/2026/12/22/a-cocktail-party-for-one/")).not.toContain("juttu");
  });
});
