import path from "node:path";
import { atUri, DOCUMENT_NSID, gigRkey } from "../../scripts/lib/atproto-livecoding.ts";
import { pathToRkey } from "../../scripts/lib/posts.ts";
import { type AtprotoState, readState } from "../../scripts/lib/state.ts";
import {
  readSyndication,
  syndicationRef,
  type SyndicationState,
} from "../../scripts/lib/syndication.ts";

let cachedState: AtprotoState | null | undefined;

export function loadAtprotoState(): AtprotoState | null {
  if (cachedState !== undefined) return cachedState;
  cachedState = readState(path.resolve(process.cwd(), "atproto-state.json"));
  return cachedState;
}

export function getDid(): string | undefined {
  return loadAtprotoState()?.did;
}

export function getPublicationAtUri(): string | undefined {
  return loadAtprotoState()?.publicationAtUri || undefined;
}

export function getAtUri(postPath: string): string | undefined {
  const state = loadAtprotoState();
  if (!state?.did) return undefined;

  const match = postPath.match(/(\d{4})\/(\d{2})\/(\d{2})\/(.+?)$/);
  if (!match) return undefined;

  const [, year, month, day, slug] = match;
  const rkey = pathToRkey(`/blog/${year}/${month}/${day}/${slug}`);
  return `at://${state.did}/site.standard.document/${rkey}`;
}

/** The AT-URI of a livecoding gig's site.standard.document record. */
export function getGigAtUri(slug: string): string | undefined {
  const did = getDid();
  return did ? atUri(did, DOCUMENT_NSID, gigRkey(slug)) : undefined;
}

let cachedSyndication: SyndicationState | undefined;

/** The Bluesky thread announcing a post (by blog entry id), if there is one. */
export function getThreadUrl(postId: string): string | undefined {
  cachedSyndication ??= readSyndication(path.resolve(process.cwd(), "atproto-syndication.json"));
  const ref = syndicationRef(cachedSyndication, `/blog/${postId}`);
  if (!ref) return undefined;
  const [did, , rkey] = ref.uri.replace("at://", "").split("/");
  return `https://bsky.app/profile/${did}/post/${rkey}`;
}
