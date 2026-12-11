# benswift.me

Source for [benswift.me](https://benswift.me): Ben Swift's blog, research,
teaching and talks. Built with Astro, Svelte, MDX and plain CSS; slide decks use
[astromotion](https://github.com/ANUcybernetics/astromotion) and the layout comes
from `astro-theme-university` and `astro-theme-anu`. Search is Pagefind, and
posts are also published to atproto. Deployed to GitHub Pages on push to `main`.

```sh
pnpm install
pnpm dev     # dev server
pnpm build   # production build plus search index
pnpm test    # unit tests
```

See `AGENTS.md` for conventions, the checks run in CI and the publishing
workflow.

## Licence

This project is dual-licensed:

- **Code** (scripts, configuration, templates, CSS, JS, TS, Svelte components):
  [MIT](LICENSE)
- **Content** (blog posts, articles, images):
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

See [LICENSE](LICENSE) for full details.
