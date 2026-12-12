// Compare by default. After deploying new pages, run pnpm zenodo:links --update.
// Only edit published metadata. Never link to a page without its matching DOI.
import { readdirSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { livecodingCollection } from "../src/data/livecoding-collection.ts";
import { parseFrontmatter } from "./lib/frontmatter.ts";
import { depositionIdFromDoi, zenodoClient } from "./lib/zenodo.ts";
import type { ZenodoRelated } from "./lib/ntro-zenodo.ts";

const {
  values: { update, only },
} = parseArgs({ options: { update: { type: "boolean" }, only: { type: "string" } } });
const token = process.env.ZENODO_ACCESS_TOKEN;
if (update && !token) throw new Error("Missing ZENODO_ACCESS_TOKEN");
const api = zenodoClient(token);
const base = "https://zenodo.org/api";
const works = ["livecoding", "ntro"].flatMap((collection) => {
  const dir = "src/content/" + collection;
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .flatMap((f) => {
      const {
        data: { doi },
      } = parseFrontmatter<{ doi?: string }>(readFileSync(dir + "/" + f, "utf8"));
      const slug = f.slice(0, -3);
      return doi
        ? [
            {
              slug,
              doi,
              path: (collection === "ntro" ? "/research/" : "/livecoding/") + slug + "/",
            },
          ]
        : [];
    });
});
if (livecodingCollection)
  works.push({ slug: "livecoding", doi: livecodingCollection.conceptDoi, path: "/livecoding/" });
if (only && !works.some((w) => w.slug === only)) throw new Error("Unknown slug " + only);

async function sync({ doi, path, slug }: (typeof works)[number]) {
  const identifier = "https://benswift.me" + path;
  const id = depositionIdFromDoi(doi);
  if (!id) throw new Error("Invalid Zenodo DOI");
  const record = await api("GET", base + "/records/" + id);
  const linked = (links: ZenodoRelated[] = []) =>
    links.some((r) => r.identifier === identifier && r.relation === "isDocumentedBy");
  if (linked(record.metadata.related_identifiers)) return "linked";
  const page = await fetch(identifier, { redirect: "error" });
  if (!page.ok || !(await page.text()).includes("https://doi.org/" + doi))
    throw new Error("No matching live page at " + identifier);
  if (!update) return "would link " + identifier;
  const url = base + "/deposit/depositions/" + record.id;
  const dep = await api("GET", url);
  if (dep.state !== "done" || !dep.submitted || ![dep.doi, dep.conceptdoi].includes(doi))
    throw new Error("Expected a published record for " + slug);
  await api("POST", url + "/actions/edit");
  let saved;
  try {
    const { metadata } = await api("GET", url);
    const links: ZenodoRelated[] = metadata.related_identifiers ?? [];
    if (!linked(links)) links.push({ identifier, relation: "isDocumentedBy", scheme: "url" });
    metadata.related_identifiers = links;
    await api("PUT", url, { metadata });
    saved = await api("POST", url + "/actions/publish");
  } catch (error) {
    await api("POST", url + "/actions/discard");
    throw error;
  }
  if (saved.doi !== dep.doi || !linked(saved.metadata.related_identifiers))
    throw new Error("Check published record " + dep.doi);
  return "updated " + dep.doi;
}
for (const work of works.filter((w) => !only || only === w.slug)) {
  try {
    console.log(work.slug, await sync(work));
  } catch (e) {
    console.error(work.slug, e instanceof Error ? e.message : e);
    process.exitCode = 1;
  }
}
