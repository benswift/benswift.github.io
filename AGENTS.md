# benswift.me

Personal website and blog: Astro 7, Svelte 5 (runes), TypeScript, MDX, pure CSS
with custom properties. oxlint + Stylelint for linting, oxfmt for formatting,
Vitest for tests, Pagefind for search (indexed post-build).

## Commands

`pnpm build` includes Pagefind indexing, and passes `--force` because Astro's
content cache keeps serving old HTML after a remark/rehype plugin or Shiki
transformer changes. `pnpm typecheck` runs `astro check` and `svelte-check`.
`pnpm test` runs the unit project and `pnpm test:integration` the integration
project, which reads the built `dist/`: run `pnpm build` first, or it passes
against stale output. CI also runs `pnpm run format:check`; files edited by
script rather than the Edit tool skip the formatter hook, so run it before
pushing.

## Dev server

`astro dev` detects agent environments and runs itself as a background daemon,
so just run `pnpm dev` --- never `astro dev &` plus polling for "Local:". It
writes `.astro/dev.json` (URL, port, PID), logs JSON to `.astro/dev.log`, and
serves `/_astro/status` (returns `{"ok": true}`). Manage it with
`astro dev status`, `astro dev logs --follow` and `astro dev stop`.

## Navigation and client scripts

There's no `<ClientRouter />`: page transitions are native cross-document view
transitions (`@view-transition` in `global.css`), and Astro's built-in
`security.csp` doesn't support the router. So every component `<script>` runs
once per page load --- don't reintroduce `astro:page-load` listeners. Svelte is
reserved for genuinely stateful islands in posts; site chrome (wall, search,
nav) is `.astro` plus a plain script.

## Svelte islands

Mount islands from `.mdx` with `client:visible` (or `client:load`), never
`client:only`. Astro drops a component's scoped `<style>` for `client:only`
islands imported from MDX: the `svelte-<hash>` class lands on the element but no
stylesheet ever defines a matching rule, so the component renders unstyled with
no build-time warning.

Those islands are server-rendered, so keep browser APIs out of the component
body and out of `onDestroy` --- the one lifecycle hook Svelte also runs during
SSR. Cleanup belongs in the function returned from `onMount`, which is
client-only.

Renaming a post from `.md` to `.mdx` doesn't change its URL, but MDX parses `<`
followed by a letter or digit as JSX. Prose that Markdown passed through
untouched (`p-values from <0.001`) becomes a build error --- escape it as
`&lt;`.

## Markdown processor

The site deliberately stays on the legacy remark/rehype pipeline (the
`markdown.processor` block in `astro.config.ts`) rather than Astro 7's default
Sätteri, because the custom plugins --- container directives, oldschool-dash
smartypants, accessible autolink headings --- aren't ported. Don't "modernise"
this to Sätteri without porting them and visually diffing the output.

Footnotes are also shown as margin notes on a wide screen
(`src/utils/rehype-sidenotes.ts`). A footnote holding a list or code block is
left out of the margin and appears only in the list at the end.

## Posts are Ben's writing

Ben writes blog posts by hand. Plan and review them with `ben:writing-arc`;
don't draft or reword a post's prose unless he asks.

## Custom containers

Use `info`, `tip`, `danger`, `warning` and `details` containers as necessary,
but ensure there are blank lines between them and the content, e.g.

```md
:::tip

Here's a tip.

:::
```

`:::tip` is for actionable guidance: advice, recommendations, how-to
instructions, cross-references where the reader should act. `:::info` is for
context: background, source attributions, status updates, corrections,
disclaimers, author bios.

## Inline HTML/SVG in markdown

Never put blank lines inside inline HTML blocks (e.g. `<svg>`, `<div>`) in
markdown files. CommonMark treats a blank line as the end of an HTML block,
causing the rest of the HTML to be parsed as markdown and silently dropped.

## Creating new posts

`pnpm post "<title>"` scaffolds the file and frontmatter. Every post needs a
`description` (required by the zod schema): 1-2 sentences, under 160 characters,
telling readers what the post is about before they click through.

## Image pipeline

Everything authored or referenced from `src/` goes through Astro's image
pipeline (`astro:assets`: content hashing, format negotiation, `width`/`height`
injection). Files in `public/` are served as-is --- don't put new images in
`public/assets/images/`.

### Hero / OG images

The blog post route auto-discovers a hero by slug from
`src/assets/heroes/<YYYY-MM-DD-slug>.avif`. To override per-post, set
`image: ./my-image.svg` in frontmatter (path relative to the post file, resolved
via the `image()` schema helper) with an `imageAlt:` saying what it shows; make
a hand-made override wide, since social cards crop to about 2:1. The resolved
hero is only the `og:image` and `twitter:image` (emitted as WebP); it isn't
shown on the page. A generated hero's alt text is derived from the post's title
(`heroImageAlt` in `src/utils/hero-image.ts`).
`pnpm gen:hero-images` screenshots each post's typed wall (`Wall.astro`) to
produce the per-post AVIFs --- posts missing a hero by default, all of them with
`--force`.

### Inline post images

Post-specific images go next to the `.md`/`.mdx` file in
`src/content/blog/YYYY/MM/DD/`, referenced as `![alt](./image.webp)`. Images
shared across posts go in `src/assets/post-images/<subdir>/<file>`, referenced
from `.mdx` as `<Picture file="<subdir>/<file>" alt="..." />`.

Both kinds are laid out by `global.css`: on a wide screen an image hangs in the
space to the right of the text column and runs off the edge of the page, so a
post needs no layout markup of its own.

## SVG illustration style

Palette: `#be2edd` `#3b82f6` `#f59e0b` `#1a1a1a` `#e0e0e0`. Flowing Bézier
curves, layered organic forms on a dark background. Illustrations should be
tangentially inspired by the post content --- not literal diagrams, but visual
metaphors that reward a second look.

Validate with `svg-validate` (a personal utility in `~/.dotfiles/bin/`, on Ben's
PATH):
`svg-validate --fix --palette "#be2edd,#3b82f6,#f59e0b,#1a1a1a,#e0e0e0,#9b1fb8"`.

## Decks

A deck with `theme: ink` in its frontmatter (and optionally `ink:`, one of the
inks in `src/decks/ink/ink.css`) gets the site's paper, ink and typefaces, and
each `![bg]` illustration is typed as a grid of text behind the slides
(`src/decks/ink/`). A photograph, and any `![bg contain]` picture (a diagram, a
screenshot), is shown as the image it is. Decks without it keep the ANU theme in
`src/decks/theme.css`: the LLMs Unplugged decks and `phd-offsite-2026` stay that
way. An ink deck's logo slide is `{/* @include ../shared/anu-logo.mdx */}` or
`socy-logo.mdx`, the ANU crest typed in the grid, never the animated `AnuLogo`
or `SocyLogo` component.

`astro.config.ts` imports the plugin that reads the artwork, so restart the dev
server after changing `remark-text-bg.ts` or `tone-map.ts`. After replacing an
image at the same path, `touch` the deck file and reload the page.

CSS imported from a deck file is bundled into every deck's page, so scope its
selectors to classes only that deck uses.

## Image generation style

For ink-theme deck backgrounds. The text grid holds a solid shape and loses a
fine line, so the artwork is flat black shapes on white; the grid supplies the
colour.

Model: **banana-3** at `--resolution 1K`, with **no reference images** --- the
house style lives entirely in the prompt suffix below.

Prompt suffix: A flat papercut stencil illustration in solid black on a pure
white ground, cut by hand with scissors so the edges are slightly irregular and
angular. The subject is built from a few bold, simple, solid black shapes, and
interior detail is shown only as broad white cut-outs. Strictly two tones, pure
black and pure white: no greys, no gradients, no shading, no hatching, no
texture, no outline drawing, no thin lines. Every shape and every gap is thick
and chunky, like a rubber stamp or a road-sign pictogram. Plain empty white
background with nothing else in it: no ground line, no shadow, no border, no
frame. No human figures or hands. STRICTLY NO TEXT, NO WORDS, NO LETTERS, NO
NUMBERS, NO NUMERALS, NO LABELS, NO SIGNATURES, NO GLYPHS OR SYMBOLS RESEMBLING
LETTERS OR DIGITS anywhere in the image. The picture will be reproduced very
small and coarse, so no shape and no gap in it is narrower than about
one-fortieth of the image width.

Aspect ratio: `16:9` for full-bleed `![bg](...)` slides; `4:5` for split-layout
side panels (`![bg right:45%](...)` and similar).

Prompting tips:

- the subject is a visual metaphor, tangentially inspired by the slide
  content --- not a literal diagram
- one subject, few and big: three dice survive the grid, five small ones turn
  into blobs
- say which parts are solid and which are cut out ("the base is solid black,
  and the globe is a white window holding a dozen large solid black balls")
- on a `hero` slide the title keeps to the left half and the grid is cleared
  under it, so place the subject "in the right two-fifths of the frame only,
  with a clear margin from every edge; the rest of the frame is left empty
  white"
- under an ordinary content slide the text sits top-left: put the subject on
  the right or lower right. Under a long quote, use a compact subject in the
  free corner, never a wide band
- ask for "solid black masses with white cut-outs": a subject drawn as an
  outline (an open book, a laptop's screen) reads weakly, and a detail smaller
  than a third of the subject vanishes
- dice must be "ordinary six-sided dice with round dot pips only, never
  digits" --- the model otherwise draws numbered d20s, violating the no-text
  rule
- measurement and document subjects (rulers, gauges, metronomes, weathervanes,
  report pages) drag numerals and pseudo-text in through their priors ---
  reword the subject itself ("a plain empty disc with a single needle", "solid
  featureless bars") rather than piling on corrective clauses
- describe what's drawn, not what it represents: "small blank rectangles" (not
  "tokens"), "empty speech bubbles" (not "dialogue exchange")
- judge the result on the slide, not as an image: the grid is what the
  audience sees

## Publishing and the atproto state file

After any push that adds or edits a published post, the deploy workflow builds
tests and deploys the site, then (only once it's live) syncs posts and
livecoding gigs to the atproto network, announces new posts on Bluesky, and
pushes a follow-up `[skip ci] update atproto state` commit, so the remote moves
on its own shortly after you push. An announcement also triggers a second
deploy, which adds the post's "Reply on Bluesky" link.

- Always `git pull --rebase` before doing more work once you've pushed a post;
  your local `main` will be behind by that bot commit.
- Never force-push `main`. The bot commits frequently, so even
  `--force-with-lease` can clobber its commit if your local tracking ref is
  stale. If a push is rejected, fetch and rebase rather than forcing.
- `atproto-state.json`, `atproto-syndication.json` and
  `atproto-livecoding-state.json` are generated --- don't hand-edit them, with
  one exception: when renaming a post, rename its key in
  `atproto-syndication.json` in the same commit, or it's announced again.
  Deleting the state file forces a full record backfill on the
  next run (safe: the separate syndication ledger stops posts being re-announced
  to Bluesky).
- After changing how a record is built, bump `RECORD_VERSION`
  (`scripts/lib/posts.ts`) so every record is written again. Update
  `basicTheme` in `scripts/atproto-publish.ts` when the site's palette changes.
- A post's filename must be its URL slug (lowercase, no dots), so the record's
  path matches the page. Removing or unpublishing a post deletes its record.
- `atproto-recommendations.json` IS hand-edited (the exception): it lists the
  documents this publication endorses, and removing a line retracts the
  recommendation (see `scripts/lib/recommendations.ts`).
- `src/assets/publication-icon.png` is the publication's icon blob source,
  rendered from `public/favicon.svg` at 512x512 via sharp; regenerate it if the
  favicon changes.

## NTRO data

`src/content/ntro/*.md` (the `ntro` collection) is the canonical reference for
Ben's non-traditional research outputs #2--#8 and Slop University. Only publish public fields on the research pages. NTRO #1 is the `livecoding` collection. Process notes
(RP+ lodgement, Zenodo hygiene) are in `backlog/docs/`. The `ntro:` blocks in
cybernetics-website's `_projects/*.md` are copies; `pnpm ntro:check` compares
them (local only, never in CI) and exits non-zero on a difference --- fix the
copy there, not here.

After deploying new pages, run `mise exec -- pnpm zenodo:links --update` to link them from Zenodo.

The collection is pushed to Zenodo by `pnpm ntro:zenodo` (run via
`mise exec --`): it compares each record with its Zenodo record by default, and
`--update` pushes the differences in place (flags in the script header). The
work repos carry no `.zenodo.json` and the GitHub--Zenodo integration is off: a
new version of a work is deposited deliberately, never by a GitHub release.

## Design context

Users, brand personality, anti-references and design principles live in
`PRODUCT.md`. Light theme only. The colour and type tokens are the custom
properties at the top of `src/styles/global.css`; the text, paper and rule
colours are all derived from the section's `--accent`, so use those tokens
instead of fixed greys. Anything drawn for the old dark theme (the charts,
inline SVG diagrams in posts) sits on a `.dark-stage`.

The mark (`public/favicon.svg`) is `bsme` in outlines of Recursive Mono Casual
on the plum ink. `Nav.astro` draws its mark from that file's `.k0`--`.k3`
letters, and `favicon-typist.ts` types them into the tab using its `.c0`--`.c3`
carets, so keep those classes when editing it.
