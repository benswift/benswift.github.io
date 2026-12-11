// Phrases every page's typed wall draws on. The home page opens with them in
// this order; other pages shuffle them in with their own.
export const SITE_BASELINE_PHRASES = [
  "livecoding",
  "Human-Scale AI",
  "educator",
  "LLMs Unplugged",
  "Cybernetic Studio",
  "researcher",
  "Extempore",
  "artist",
  "Agentic Coding Studio",
  "developer",
  "cybernetics",
  "ANU School of Cybernetics",
  "creative computing",
  "Canberra",
  "musical livecoder",
  "Claude Code",
  "TOPLAP",
  "creative technologist",
  "human-computer interaction",
  "Ben Swift",
] as const;

// What the site-wide social card shows: a screenshot of the wall typing these
// phrases (scripts/generate-hero-images.ts --default).
export const DEFAULT_HERO_ALT = "Phrases from benswift.me typed in fragments across a dark screen";
