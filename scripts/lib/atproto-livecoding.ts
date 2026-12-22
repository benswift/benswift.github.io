// Per-gig atproto records for the live-coding body of work (TASK-23.10).
//
// COMPANION, not extend: site.standard.document is a third-party longform-
// publishing lexicon (title/path/contents/publication link) with no field for
// DOIs or research-output metadata, and it isn't ours to fork. So each gig gets
// TWO records:
//   1. a standard site.standard.document (the human-facing page), and
//   2. a companion me.benswift.researchOutput record in our own namespace
//      holding the DataCite DOI + a strongRef {uri,cid} to the document.
// A gig without a DOI isn't deposited as a research output, so it only gets (1).
// The research-output lexicon is ours and takes any key, so it keeps the slug;
// the document's rkey is a TID (see gigRkey). The document's AT-URI is what gets
// carried into the gig's DataCite record as a relatedIdentifier (verified: Zenodo accepts a raw at:// identifier).
//
// The record type names the output for what it IS (a research output, with an
// outputType discriminator) rather than for what it isn't — see the post for
// why "non-traditional research output" is a term worth retiring.

import fs from "node:fs";
import path from "node:path";
import { parseFrontmatter } from "./frontmatter.ts";
import { computeHash, deterministicTid, toPlainText, typographicDashes } from "./posts.ts";

export const DOCUMENT_NSID = "site.standard.document";
export const RESEARCH_OUTPUT_NSID = "me.benswift.researchOutput";

export interface StrongRef {
  uri: string;
  cid: string;
}

export interface GigData {
  /** Filename stem (e.g. 2024-05-31-iclc-24): the URL segment and the research-output rkey. */
  slug: string;
  title: string;
  date: string;
  description: string;
  textContent: string;
  contentHash: string;
  doi?: string;
  venue?: string;
  event?: string;
  type?: string;
  instrument?: string;
  forCodes?: string[];
}

/** Public URL path for a gig — matches src/pages/livecoding/[slug].astro. */
export function gigDocPath(slug: string): string {
  return `/livecoding/${slug}`;
}

/**
 * The gig's site.standard.document rkey. The lexicon requires a TID, so it's one
 * reproducible from the page path, timestamped on the gig's date (the slug's
 * prefix), the same scheme as the blog's pathToRkey.
 */
export function gigRkey(slug: string): string {
  return deterministicTid(slug.slice(0, 10), gigDocPath(slug));
}

export function atUri(did: string, collection: string, rkey: string): string {
  return `at://${did}/${collection}/${rkey}`;
}

interface GigFrontmatter {
  date?: string;
  title?: string;
  description?: string;
  doi?: string;
  venue?: string;
  event?: string;
  type?: string;
  instrument?: string;
  for_codes?: string[];
}

export function discoverGigs(dir: string, only?: string): GigData[] {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md") && f !== "index.md" && (!only || f.includes(only)))
    .toSorted()
    .map((f) => {
      const raw = fs.readFileSync(path.join(dir, f), "utf8");
      const { data: fm, content: body } = parseFrontmatter<GigFrontmatter>(raw);
      const slug = f.replace(/\.md$/, "");
      // A record's path has to match the page's, and Astro slugifies filenames.
      if (!/^[a-z0-9_-]+$/.test(slug)) throw new Error(`Gig filename must be a URL slug: ${f}`);
      const date = (typeof fm.date === "string" && fm.date) || slug.slice(0, 10);
      return {
        slug,
        title: typographicDashes(fm.title ?? slug),
        date: date.slice(0, 10),
        description: typographicDashes(fm.description ?? ""),
        textContent: toPlainText(body),
        contentHash: computeHash(raw),
        doi: fm.doi,
        venue: fm.venue,
        event: fm.event,
        type: fm.type,
        instrument: fm.instrument,
        forCodes: fm.for_codes,
      } satisfies GigData;
    });
}

/** A standard site.standard.document record for the gig's page. */
export function buildDocumentRecord(gig: GigData, pubUri: string): Record<string, unknown> {
  return {
    $type: DOCUMENT_NSID,
    title: gig.title,
    site: pubUri,
    path: `${gigDocPath(gig.slug)}/`,
    textContent: gig.textContent,
    publishedAt: `${gig.date}T00:00:00.000Z`,
    description: gig.description,
    tags: ["livecoding", "performance", ...(gig.instrument ? [gig.instrument.toLowerCase()] : [])],
  };
}

/**
 * The companion me.benswift.researchOutput record: carries the DataCite DOI and
 * a strongRef to the document, plus enough denormalised context to stand alone.
 */
export function buildResearchOutputRecord(
  gig: GigData,
  document: StrongRef,
  createdAt: string,
  collectionDoi?: string,
): Record<string, unknown> {
  return {
    $type: RESEARCH_OUTPUT_NSID,
    document,
    outputType: "performance",
    title: gig.title,
    performedAt: `${gig.date}T00:00:00.000Z`,
    ...(gig.doi ? { doi: gig.doi } : {}),
    ...(gig.venue ? { venue: gig.venue } : {}),
    ...(gig.event ? { event: gig.event } : {}),
    ...(gig.forCodes?.length ? { fieldsOfResearch: gig.forCodes } : {}),
    ...(collectionDoi ? { partOf: collectionDoi } : {}),
    createdAt,
  };
}

/** Writes one record and returns its strong reference; mockable in tests. */
export type PutFn = (
  collection: string,
  rkey: string,
  record: Record<string, unknown>,
) => Promise<StrongRef>;

export interface GigPublishResult {
  slug: string;
  document: StrongRef;
  researchOutput?: StrongRef;
  doi?: string;
  /** The document AT-URI, ready to carry as a DataCite relatedIdentifier (AC #4). */
  dataciteRelatedIdentifier: string;
}

/** Put the document, then (once the gig has a DOI) the research-output record that strongRefs it. */
export async function publishGig(
  put: PutFn,
  gig: GigData,
  pubUri: string,
  createdAt: string,
  collectionDoi?: string,
): Promise<GigPublishResult> {
  const document = await put(DOCUMENT_NSID, gigRkey(gig.slug), buildDocumentRecord(gig, pubUri));
  const researchOutput = gig.doi
    ? await put(
        RESEARCH_OUTPUT_NSID,
        gig.slug,
        buildResearchOutputRecord(gig, document, createdAt, collectionDoi),
      )
    : undefined;
  return {
    slug: gig.slug,
    document,
    researchOutput,
    doi: gig.doi,
    dataciteRelatedIdentifier: document.uri,
  };
}
