import type { ImageMetadata } from "astro";
import defaultHero from "../assets/og-default.avif";

const heroImageModules = import.meta.glob<ImageMetadata>("/src/assets/heroes/*.avif", {
  eager: true,
  import: "default",
});

export function resolveHeroImage(
  slug: string,
  map: Record<string, ImageMetadata>,
  fallback: ImageMetadata,
): ImageMetadata {
  if (!slug) return fallback;
  const key = `/src/assets/heroes/${slug}.avif`;
  return map[key] ?? fallback;
}

export function getHeroImage(slug: string): ImageMetadata {
  return resolveHeroImage(slug, heroImageModules, defaultHero);
}

// Every generated hero is a screenshot of a typed wall (see
// scripts/generate-hero-images.ts), so its alt text follows from whose
// phrases the wall types: one post's, or the site's.
export const DEFAULT_HERO_ALT = "Phrases from benswift.me typed in fragments across a dark screen";

export function heroImageAlt(image: ImageMetadata, title: string): string {
  return image === defaultHero
    ? DEFAULT_HERO_ALT
    : `Phrases from “${title}” typed in fragments across a dark screen`;
}
