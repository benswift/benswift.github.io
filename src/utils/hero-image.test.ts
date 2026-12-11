import { describe, expect, it } from "vitest";
import { DEFAULT_HERO_ALT } from "../data/hero";
import { getHeroImage, heroImageAlt, resolveHeroImage } from "./hero-image";
import type { ImageMetadata } from "astro";

const fakeImage: ImageMetadata = { src: "/fake.png", width: 100, height: 100, format: "png" };
const fakeDefault: ImageMetadata = { src: "/default.png", width: 100, height: 100, format: "png" };

describe("resolveHeroImage", () => {
  it("returns the matching image when present", () => {
    const map = { "/src/assets/heroes/2026-04-28-foo.avif": fakeImage };
    expect(resolveHeroImage("2026-04-28-foo", map, fakeDefault)).toBe(fakeImage);
  });

  it("returns the default when slug is missing from map", () => {
    expect(resolveHeroImage("2026-04-28-missing", {}, fakeDefault)).toBe(fakeDefault);
  });

  it("returns the default for an empty slug", () => {
    expect(resolveHeroImage("", { "/src/assets/heroes/x.avif": fakeImage }, fakeDefault)).toBe(
      fakeDefault,
    );
  });
});

describe("heroImageAlt", () => {
  it("names the post whose phrases a generated hero types", () => {
    expect(heroImageAlt(fakeImage, "Fifty-five billion tokens")).toBe(
      "Phrases from “Fifty-five billion tokens” typed in fragments across a dark screen",
    );
  });

  it("describes the site-wide hero for a post without one of its own", () => {
    expect(heroImageAlt(getHeroImage("1999-01-01-no-such-post"), "No such post")).toBe(
      DEFAULT_HERO_ALT,
    );
  });
});
