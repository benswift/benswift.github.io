import { defineConfig, fontProviders } from "astro/config";
import mdx from "@astrojs/mdx";
import {
  rehypeShiki,
  type RemarkPlugin,
  type RemarkPlugins,
  unified,
} from "@astrojs/markdown-remark";
import svelte from "@astrojs/svelte";
import sitemap from "@astrojs/sitemap";
import brokenLinksChecker from "astro-broken-links-checker";
import { astromotion, deckRemarkPlugins, deckTextEntries } from "astromotion";
import remarkCustomHeadingId from "remark-custom-heading-id";
import remarkSmartypants from "remark-smartypants";
import remarkDirective from "remark-directive";
import {
  headingAnchorPlugins,
  rehypeTableWrap,
  remarkCallout,
} from "astro-theme-university/markdown";
import { type HastNode, rehypeSidenotes } from "./src/utils/rehype-sidenotes";
import { remarkYearApostrophes } from "./src/utils/remark-year-apostrophes";
import { DEFAULT_HERO_ALT } from "./src/data/hero";
import plausible from "./src/plausible";
import { remarkDeckTextBg } from "./src/decks/ink/remark-text-bg";
import xtlangGrammar from "./src/grammars/xtlang.tmLanguage.json";
import armasmGrammar from "./src/grammars/armasm.tmLanguage.json";

// Shiki transformer: make scrollable code blocks keyboard-reachable. Chrome
// and Firefox focus scroll containers without focusable children on their own;
// Safari doesn't, so the explicit tabindex stays. The role and label give
// screen readers something to announce at that tab stop; a group, because
// role="region" would make every block on a page a landmark of the same name.
const a11yCodeBlock = {
  name: "a11y-code-block",
  pre(node: HastNode) {
    node.properties ||= {};
    node.properties.tabindex = "0";
    node.properties.role = "group";
    node.properties["aria-label"] = "Code sample";
  },
};

// Site remark plugins shared between .md (markdown.remarkPlugins) and .mdx
// (via the mdx() integration). Astro's MDX integration replaces rather than
// extends markdown.remarkPlugins, so .mdx files only get plugins listed here
// if we explicitly include them in mdx({ remarkPlugins }). Smartypants is
// included with `dashes: "oldschool"` so `---` becomes em-dash; we disable
// Astro's built-in smartypants on both pipelines to avoid double-processing
// (and because @astrojs/mdx ignores the smartypants config object anyway —
// it always calls the plugin with defaults).
const siteRemarkPlugins: RemarkPlugins = [
  // `## A heading {#its-id}`, for a heading that other text links to.
  remarkCustomHeadingId,
  remarkYearApostrophes,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- remark-smartypants types its Plugin with no tree type, which Astro's mdast-typed RemarkPlugin rejects
  [remarkSmartypants as RemarkPlugin, { dashes: "oldschool" }],
  remarkDirective,
  remarkCallout,
];

// An unlisted deck stays out of every index, and so out of the sitemap.
const decks = await deckTextEntries({
  root: import.meta.dirname,
  routePrefix: "/decks",
  includeUnlisted: true,
});
const unlistedPaths = new Set(decks.filter((deck) => deck.unlisted).map((deck) => deck.url));

export default defineConfig({
  // Astro 7's default ("jsx") drops the line break between wrapped prose and
  // an inline element, running words into links. `true` collapses it to a space.
  compressHTML: true,
  site: "https://benswift.me",
  trailingSlash: "always",
  image: {
    layout: "constrained",
  },
  security: {
    // Emitted as a <meta> tag per page (GitHub Pages can't set headers, so
    // frame-ancestors is out of reach). Astro hashes its own scripts into
    // script-src; jsDelivr serves the Gemma demo's MediaPipe wasm loader, which
    // needs 'wasm-unsafe-eval' to compile it, and cloudflareinsights the Web
    // Analytics beacon Cloudflare injects. style-src keeps 'unsafe-inline' for
    // Shiki's per-token style attributes and the <style> blocks inside
    // hand-written SVGs in posts. The wider connect/worker/frame sources are for
    // the on-device Gemma demo (Hugging Face model fetch, MediaPipe wasm
    // worker), YouTube/Vimeo embeds and the homeostat in the phd-offsite-2026
    // deck (sui001.github.io).
    csp: {
      scriptDirective: {
        resources: [
          "'self'",
          "'wasm-unsafe-eval'",
          "https://cdn.jsdelivr.net",
          "https://static.cloudflareinsights.com",
        ],
      },
      styleDirective: { resources: ["'self'", "'unsafe-inline'"] },
      directives: [
        "default-src 'self'",
        "img-src 'self' data: https:",
        "font-src 'self' data:",
        "connect-src 'self' https:",
        "frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://sui001.github.io",
        "worker-src 'self' blob:",
        "child-src 'self' blob:",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
      ],
    },
  },
  // Viewport strategy covers touch devices (no hover) and respects data-saver.
  prefetch: {
    prefetchAll: true,
    defaultStrategy: "viewport",
  },
  redirects: {
    "/talks/p5-hour-of-code": "/decks/p5-hour-of-code/",
    "/talks/designing-the-ccc-studio": "/decks/designing-the-ccc-studio/",
    // Jekyll kept the dot from the filename in this post's URL.
    "/blog/2018/09/28/another-reveal.js-plugin-for-jekyll":
      "/blog/2018/09/28/another-revealjs-plugin-for-jekyll/",
    "/blog/tag/llms": "/blog/tag/llm/",
  },
  fonts: [
    {
      // Allo (Josh Puckett, OFL): the variable upright with ROND pinned at 0
      // (its sharpest cut) and opsz at 14, subset to Latin plus its arrow, key
      // and shape symbols. The obliques are static files, so italic text has
      // two weights (and Allo's default roundness).
      // BaseLayout preloads the upright only.
      provider: fontProviders.local(),
      name: "Allo",
      cssVariable: "--font-allo",
      fallbacks: ["Arial", "sans-serif"],
      options: {
        variants: [
          {
            src: ["./src/assets/fonts/allo-latin.woff2"],
            weight: "100 900",
            style: "normal",
          },
          {
            src: ["./src/assets/fonts/allo-oblique-400-latin.woff2"],
            weight: "400",
            style: "italic",
          },
          {
            src: ["./src/assets/fonts/allo-oblique-700-latin.woff2"],
            weight: "700",
            style: "italic",
          },
        ],
      },
    },
    {
      // Recursive with MONO/CASL pinned to 1 (Mono Casual), CRSV/slnt pinned,
      // wght 300-800; subset includes box-drawing chars for tree output.
      provider: fontProviders.local(),
      name: "Recursive",
      cssVariable: "--font-recursive",
      fallbacks: ["ui-monospace", "SF Mono", "Consolas", "monospace"],
      options: {
        variants: [
          {
            src: ["./src/assets/fonts/recursive-mono-casual-latin.woff2"],
            weight: "300 800",
            style: "normal",
          },
        ],
      },
    },
    {
      // Jost caps at wght=900, used only by the Scotoma generator canvas.
      // Near-circular letterforms; matches the typeface the experiment measured.
      provider: fontProviders.local(),
      name: "Jost",
      cssVariable: "--font-jost",
      fallbacks: ["Futura", "Century Gothic", "sans-serif"],
      options: {
        variants: [
          {
            src: ["./src/assets/fonts/jost-caps-900.woff2"],
            weight: "900",
            style: "normal",
          },
        ],
      },
    },
    {
      provider: fontProviders.google(),
      name: "Public Sans",
      cssVariable: "--font-public-sans",
      weights: ["100 900"],
      styles: ["normal", "italic"],
    },
  ],
  integrations: [
    // Plain mdx() inherits the markdown.processor below (site + deck plugins),
    // so .md and .mdx share one chain. Deck plugins self-gate on .deck.mdx.
    mdx({ smartypants: false }),
    svelte({ configFile: false }),
    sitemap({ filter: (page) => !unlistedPaths.has(new URL(page).pathname) }),
    plausible("benswift.me"),
    brokenLinksChecker({ checkExternalLinks: false }),
    astromotion({
      theme: "./src/decks/theme.css",
      fontVariables: ["--font-public-sans"],
      favicon: "/favicon.svg",
      ogImage: "/og-default.webp",
      ogImageAlt: DEFAULT_HERO_ALT,
      head: "./src/decks/ink/DeckHeadExtra.astro",
    }),
  ],
  vite: {
    build: {
      // three.js bundle is ~725 kB
      chunkSizeWarningLimit: 800,
    },
  },
  markdown: {
    // Shiki runs as an ordinary rehype plugin rather than through
    // markdown.syntaxHighlight, which makes Astro warn on every build that
    // Shiki's inline styles clash with CSP. They don't here: style-src keeps
    // 'unsafe-inline' (see security.csp above).
    syntaxHighlight: false,
    processor: unified({
      smartypants: false,
      remarkPlugins: [...siteRemarkPlugins, ...deckRemarkPlugins, remarkDeckTextBg],
      rehypePlugins: [
        [
          rehypeShiki,
          {
            // Both themes ship as --shiki-light/--shiki-dark custom properties:
            // global.css uses the light one, src/decks/theme.css the dark.
            themes: { light: "github-light", dark: "github-dark" },
            defaultColor: false,
            langs: [
              { ...xtlangGrammar, aliases: ["extempore"] },
              { ...armasmGrammar, aliases: ["armasm"] },
            ],
            transformers: [a11yCodeBlock],
          },
        ],
        ...headingAnchorPlugins,
        rehypeTableWrap,
        rehypeSidenotes,
      ],
    }),
  },
});
