import { describe, expect, test } from "vitest";
import { existsSync, globSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";

// Integration tests covering the modern-web-guidance audit fixes. They run
// against the built `dist/` output, so the audit-fix work can't silently
// regress: missing meta tags, broken og:images, lost a11y attributes, or
// CSP/tabindex omissions will fail loudly here.

const distDir = resolve(import.meta.dirname, "../dist");

function readPage(route: string): string {
  const file = resolve(distDir, route.replace(/^\//, "").replace(/\/$/, ""), "index.html");
  return readFileSync(file, "utf8");
}

function findBlogPostHtmls(): string[] {
  return (
    globSync("dist/blog/20*/**/index.html")
      // Skip the meta-refresh stubs Astro writes for `redirects` in astro.config.ts.
      .filter((file) => !/http-equiv="refresh"/.test(readFileSync(file, "utf8")))
  );
}

describe.skipIf(!existsSync(distDir))("color-scheme meta tag (dark-mode guide)", () => {
  test("every page declares its light colour scheme before CSS parses", () => {
    const pages = ["/", "/blog/", "/research/", "/teaching/"];
    for (const p of pages) {
      expect(readPage(p)).toMatch(/<meta[^>]+name="color-scheme"[^>]+content="light"/i);
    }
  });
});

describe.skipIf(!existsSync(distDir))("Content Security Policy (security guide)", () => {
  test("every page emits a script-src restricting third-party JS", () => {
    const html = readPage("/");
    const csp = html.match(
      /<meta[^>]+http-equiv="Content-Security-Policy"[^>]+content="([^"]+)"/i,
    )?.[1];
    expect(csp, "no CSP meta tag found").toBeTruthy();
    // script-src must be present and must NOT include 'unsafe-inline' (that
    // would defeat XSS protection on the highest-value directive).
    expect(csp).toMatch(/script-src[^;]*'self'/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    // jsDelivr must be allow-listed for the Gemma demo's MediaPipe loader.
    expect(csp).toMatch(/script-src[^;]*https:\/\/cdn\.jsdelivr\.net/);
    // object-src must be 'none' (modern CSP hardening).
    expect(csp).toMatch(/object-src\s+'none'/);
  });

  test("every inline script on every page is hashed into that page's script-src", () => {
    const pages = globSync("dist/**/index.html");
    const blocked: string[] = [];
    for (const page of pages) {
      const html = readFileSync(page, "utf8");
      const csp =
        html.match(/<meta[^>]+http-equiv="Content-Security-Policy"[^>]+content="([^"]+)"/i)?.[1] ??
        "";
      const scriptSrc = csp.match(/script-src([^;]*)/)?.[1] ?? "";
      for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script[^>]*>/gi)) {
        // External scripts, JSON-LD and speculation rules aren't executed as
        // inline script, so script-src hashes don't apply to them.
        if (/\bsrc=|type="application\/(ld\+)?json"/.test(attrs) || !body.trim()) continue;
        const hash = createHash("sha256").update(body).digest("base64");
        if (!scriptSrc.includes(`'sha256-${hash}'`)) blocked.push(page);
      }
    }
    expect([...new Set(blocked)]).toEqual([]);
  });
});

describe.skipIf(!existsSync(distDir))("homepage og:image (Head fix)", () => {
  test("og:image is not the missing home.svg placeholder", () => {
    const html = readPage("/");
    const og = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i)?.[1];
    expect(og, "no og:image meta tag found").toBeTruthy();
    expect(og).not.toContain("/assets/images/posts/home.svg");
  });

  test("og:image points at a real file in dist (or absolute https URL)", () => {
    const html = readPage("/");
    const og = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i)?.[1] ?? "";
    if (og.startsWith("http")) {
      // absolute URL — verify it's our hostname + a path under dist
      const url = new URL(og);
      expect(url.hostname).toBe("benswift.me");
      expect(existsSync(resolve(distDir, url.pathname.replace(/^\//, "")))).toBe(true);
    } else {
      expect(existsSync(resolve(distDir, og.replace(/^\//, "")))).toBe(true);
    }
  });
});

describe.skipIf(!existsSync(distDir))("social card alt text", () => {
  test("a post's card names the post whose phrases it shows", () => {
    const html = readPage("/blog/2026/08/19/fifty-five-billion-tokens/");
    const alt = html.match(/<meta[^>]+property="og:image:alt"[^>]+content="([^"]+)"/i)?.[1];
    expect(alt).toMatch(/^Phrases from .Fifty-five billion tokens. typed in fragments/);
    expect(html).toMatch(/<meta[^>]+name="twitter:image:alt"/);
  });

  test("every page with a card has alt text for it", () => {
    const missing = globSync("dist/**/index.html").filter((file) => {
      const html = readFileSync(file, "utf8");
      return html.includes('property="og:image"') && !html.includes('property="og:image:alt"');
    });
    expect(missing).toEqual([]);
  });

  test("the home page's card describes the site-wide hero", () => {
    const html = readPage("/");
    expect(html).toContain(
      '<meta property="og:image:alt" content="Phrases from benswift.me typed in fragments across a dark screen"',
    );
  });
});

describe.skipIf(!existsSync(distDir))(
  "landmarks and skip-link target (accessibility guide)",
  () => {
    test("nav aria-label is 'Main' (not 'Main navigation')", () => {
      const html = readPage("/");
      expect(html).toMatch(/<nav[^>]+aria-label="Main"/);
      // The old "Main navigation" would be announced as "Main navigation,
      // navigation" — guard against regression.
      expect(html).not.toMatch(/<nav[^>]+aria-label="Main navigation"/);
    });

    test("<main> is programmatically focusable so the skip link works", () => {
      const html = readPage("/");
      expect(html).toMatch(
        /<main[^>]+id="main-content"[^>]+tabindex="-1"|<main[^>]+tabindex="-1"[^>]+id="main-content"/,
      );
    });

    test("the page title is text in a masthead inside main, after the typed wall", () => {
      const html = readPage(
        "/blog/2026/02/19/at-uris-as-persistent-identifiers-for-scholarly-blogging/",
      );
      const main = html.slice(html.indexOf("<main"));
      const masthead = main.match(/<header class="masthead[^"]*"[^>]*>([\s\S]*?)<\/header>/)?.[1];
      expect(html.indexOf('class="wall"')).toBeGreaterThan(-1);
      expect(html.indexOf('class="wall"')).toBeLessThan(html.indexOf("<main"));
      expect(masthead).toMatch(/<h1[^>]*>AT-URIs as persistent identifiers/);
    });

    test("the wall ships its opening phrases as static, decorative text", () => {
      const html = readPage("/");
      const inner = html.match(/<p class="wall-inner"[^>]*>[\s\S]*?<\/p>/)?.[0] ?? "";
      // Readable without the script (and under reduced motion), hidden from
      // assistive technology.
      expect(inner).toContain('aria-hidden="true"');
      expect(inner.match(/class="wall-phrase"/g)?.length).toBeGreaterThanOrEqual(10);
      expect(inner).toContain(">Human-</span><span");
      const phrases = JSON.parse(
        (html.match(/class="wall" data-phrases="([^"]*)"/)?.[1] ?? "[]").replaceAll("&quot;", '"'),
      );
      expect(phrases.length).toBeGreaterThan(10);
      // A paper, a gig, another work, a tag, a venue and a collaborator.
      expect(phrases).toEqual(
        expect.arrayContaining([
          "Camera Adversaria",
          "The AP Sessions",
          "Perceptron Apparatus",
          "typst",
          "Ainslie Arts Centre",
          "Charlotte Bradley",
        ]),
      );
    });

    test("no page ships Astro's ClientRouter (navigation is native view transitions)", () => {
      for (const p of ["/", "/blog/", "/livecoding/"]) {
        expect(readPage(p)).not.toContain("astro-view-transitions");
      }
    });
  },
);

describe.skipIf(!existsSync(distDir))("search dialog (light-dismiss guide)", () => {
  test("dialog has closedby='any' and an accessible name", () => {
    const html = readPage("/");
    const dialog = html.match(/<dialog[^>]*class="search-dialog"[^>]*>/)?.[0];
    expect(dialog).toBeTruthy();
    expect(dialog).toContain('closedby="any"');
    expect(dialog).toMatch(/aria-label="Search"/);
  });
});

describe.skipIf(!existsSync(distDir))("code blocks are keyboard-scrollable (html guide)", () => {
  test("Shiki <pre> blocks carry tabindex='0' and a role/aria-label", () => {
    const posts = findBlogPostHtmls();
    const withCode = posts
      .map((f) => readFileSync(f, "utf8"))
      .find((h) => h.includes('class="astro-code'));
    expect(withCode, "no posts with Shiki code blocks found").toBeTruthy();
    expect(withCode).toMatch(/<pre[^>]+class="astro-code[^"]*"[^>]+tabindex="0"/);
    expect(withCode).toMatch(/<pre[^>]+role="group"/);
    expect(withCode).toMatch(/<pre[^>]+aria-label="Code sample"/);
  });
});

describe.skipIf(!existsSync(distDir))(
  "blog index uses headings for post titles (accessibility guide)",
  () => {
    test("post titles are real <h2> headings, not bare anchors", () => {
      const html = readPage("/blog/");
      // Every post-item-title should be an h2 wrapping an anchor, so screen
      // reader users can jump between entries via heading navigation.
      expect(html).toMatch(/<h2\s+class="post-item-title"\s*><a\s/);
      // The old anchor-only pattern would still match a class but never an h2.
      const anchorOnlyMatches = html.match(/<a[^>]+class="post-item-title"/g) ?? [];
      expect(anchorOnlyMatches.length).toBe(0);
    });
  },
);

describe.skipIf(!existsSync(distDir))("heading anchors are decorative, not announced", () => {
  test("autolinked heading anchors are hidden from assistive tech", () => {
    const posts = findBlogPostHtmls();
    const sample = posts
      .map((f) => readFileSync(f, "utf8"))
      .find((h) => (h.match(/at-heading-anchor/g) ?? []).length >= 2);
    if (!sample) return; // no post with ≥2 anchors — nothing to assert
    const anchors = Array.from(
      sample.matchAll(/<a\b[^>]*class="at-heading-anchor"[^>]*>/g),
      (m) => m[0],
    );
    expect(anchors.length).toBeGreaterThanOrEqual(2);
    // The permalink "#" is a mouse affordance only: the heading text itself is
    // the accessible content, so each anchor is aria-hidden and out of the tab
    // order (astro-theme-university's headingAnchorPlugins convention). No
    // aria-label — an announced "Link to section" duplicated every heading.
    for (const a of anchors) {
      expect(a).toMatch(/aria-hidden="true"/);
      expect(a).toMatch(/tabindex="-1"/);
      expect(a).not.toMatch(/aria-label=/);
    }
  });
});

function jsonLdOf(html: string) {
  return JSON.parse(
    html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? "null",
  );
}

describe.skipIf(!existsSync(distDir))("schema.org JSON-LD (citation metadata)", () => {
  test("every blog post is a BlogPosting authored by Ben's ORCID identity", () => {
    const posts = findBlogPostHtmls();
    expect(posts.length).toBeGreaterThan(0);
    for (const file of posts) {
      const html = readFileSync(file, "utf8");
      const [person, post] = jsonLdOf(html)["@graph"];
      expect(person.identifier).toBe("https://orcid.org/0000-0003-2138-5969");
      expect(post["@type"]).toBe("BlogPosting");
      // the same title and date the Highwire tags carry
      expect(html).toContain(`<meta name="citation_date" content="${post.datePublished}"`);
    }
  });

  test("the home page describes the site and its publisher", () => {
    expect(jsonLdOf(readPage("/"))["@graph"][1]["@type"]).toBe("WebSite");
  });
});
