import { type CollectionEntry, getCollection } from "astro:content";
import { livecodingCollection } from "../data/livecoding-collection";
import { ben, performance, type Work } from "./citation";
import { loadPublications } from "../data/bibliography";

type Entry = CollectionEntry<"livecoding"> | CollectionEntry<"ntro">;
const publications = loadPublications();
export function papersFor(entry: Entry) {
  const links = entry.data.related_works ?? [];
  return publications.filter((p) =>
    links.some(
      (w) =>
        w.publicationKey === p.key ||
        (p.doi && w.identifier?.toLowerCase() === p.doi.toLowerCase()),
    ),
  );
}

export function workFor(entry: Entry): Work | undefined {
  const d = entry.data;
  if (!d.doi) return undefined;
  const related = (d.related_works ?? [])
    .filter((w) => w.relation === "isDocumentedBy" || w.type === "publication")
    .flatMap((w) =>
      w.identifier?.startsWith("10.") ? ["https://doi.org/" + w.identifier] : w.url ? [w.url] : [],
    );
  if ("date" in d) {
    return {
      ...performance({ ...d, doi: d.doi }),
      videos: d.videos,
      collection: livecodingCollection?.conceptDoi,
      related,
    };
  }
  return {
    title: d.title,
    doi: d.doi,
    date: d.publication_date,
    creators: d.authors,
    key: d.key,
    context: d.upload_type === "dataset" ? "Dataset" : "Creative work",
    kind: d.upload_type === "dataset" ? "dataset" : "work",
    related,
  };
}

export function portfolio(gigs: CollectionEntry<"livecoding">[]): Work | undefined {
  if (!livecodingCollection) return undefined;
  return {
    kind: "collection",
    title: livecodingCollection.title,
    date: livecodingCollection.date,
    key: "swift2026livecoding",
    doi: livecodingCollection.conceptDoi,
    creators: [ben],
    context: "Live-coding portfolio",
    parts: gigs.flatMap((g) => (g.data.doi ? [g.data.doi] : [])),
  };
}

export async function outputs() {
  const gigs = await getCollection("livecoding");
  const entries: Entry[] = [...gigs, ...(await getCollection("ntro"))];
  return entries.map((e) => ({
    title: e.data.title,
    url: (e.collection === "ntro" ? "/research/" : "/livecoding/") + e.id + "/",
    papers: papersFor(e),
  }));
}

/** Titles of everything the research page lists: papers, gigs and other works. */
export async function researchTitles(): Promise<string[]> {
  return [...publications, ...(await outputs())].map((work) => work.title);
}
