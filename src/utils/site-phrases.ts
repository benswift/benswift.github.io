import { getCollection } from "astro:content";
import { hashString, mulberry32, prepPhrases, shuffled, titlePhrases } from "../components/wall";
import { SITE_BASELINE_PHRASES } from "../data/hero";
import { extractHeroPhrases } from "./extract-hero-phrases";
import { getGigs } from "./gigs";
import { getPosts, type Post } from "./posts";
import { researchTitles } from "./works";

// Three or more plain words: out of its post, a lone "and" or a footnote
// marker says nothing.
const READABLE = /^\p{L}[\p{L}\d'’-]*(?: [\p{L}\d'’-]+){2,}$/u;

/** One fragment of a post's prose, the same one on every build. */
function postFragment(post: Post): string[] {
  const phrases = prepPhrases(extractHeroPhrases(post.body ?? "")).filter((phrase) =>
    READABLE.test(phrase),
  );
  return shuffled(phrases, mulberry32(hashString(post.id))).slice(0, 1);
}

/**
 * Phrases from every kind of page, for the home page's wall. Posts yield over
 * 11,000 fragments, which would bury everything else, so each gives one.
 */
export async function sitePhrases(): Promise<string[]> {
  const posts = await getPosts();
  const gigs = await getGigs();
  const works = await getCollection("ntro");
  return [
    ...SITE_BASELINE_PHRASES,
    ...posts.flatMap((post) => [post.data.title, ...post.data.tags, ...postFragment(post)]),
    ...(await researchTitles()).flatMap(titlePhrases),
    ...gigs.flatMap(({ data }) => [data.venue, data.curators].filter((p) => p !== undefined)),
    ...works.flatMap(({ data }) => data.authors.map((author) => author.name)),
  ];
}
