import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseFrontmatter } from "../scripts/lib/frontmatter";
import { livecodingCollection } from "./data/livecoding-collection";

interface Output {
  title: string;
  doi: string;
  date?: string;
  publication_date?: string;
  authors?: { name: string }[];
  artists?: { name: string }[];
}
const read = (path: string) => readFileSync("dist" + path, "utf8");
const index = read("/research/index.html");
const portfolio = read("/livecoding/index.html");
const collection = livecodingCollection!.conceptDoi;
const parts: string[] = [];
function metadata(html: string) {
  const ld = html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)![1];
  return JSON.parse(ld)["@graph"].find(
    (node: Record<string, string>) => node["@type"] !== "Person",
  );
}
function check(html: string, doi: string, title: string, names: string[], date: string) {
  const work = metadata(html);
  expect(work).toMatchObject({ identifier: doi, name: title, datePublished: date });
  expect(html).toContain('name="citation_doi" content="' + doi + '"');
  expect(
    Array.from(html.matchAll(/name="citation_author" content="([^"]+)"/g), (m) => m[1]),
  ).toEqual(names);
  const files = Array.from(html.matchAll(/href="(\/citations\/[^"]+)"/g), (m) => m[1]);
  expect(files).toHaveLength(3);
  const body = (ext: string) => read(files.find((f) => f.endsWith(ext))!);
  expect(body(".bib")).toContain("doi          = {" + doi + "}");
  expect(body(".ris")).toContain("DO  - " + doi + "\r\n");
  const [item] = JSON.parse(body(".json"));
  expect(item).toMatchObject({
    DOI: doi,
    title,
    issued: { "date-parts": [date.split("-").map(Number)] },
  });
  expect(item.author).toHaveLength(names.length);
  return work;
}
for (const dir of ["livecoding", "ntro"]) {
  for (const file of readdirSync("src/content/" + dir).filter((f) => f.endsWith(".md"))) {
    const { data, content } = parseFrontmatter<Output>(
      readFileSync("src/content/" + dir + "/" + file, "utf8"),
    );
    if (!data.doi) continue;
    const gig = dir === "livecoding";
    if (gig) parts.push("https://doi.org/" + data.doi);
    test(file, () => {
      const path = (gig ? "/livecoding/" : "/research/") + file.slice(0, -3) + "/";
      expect(index).toContain('href="' + path + '"');
      const html = read(path + "index.html");
      const names = (data.authors ?? [{ name: "Ben Swift" }, ...(data.artists ?? [])]).map(
        (a) => a.name,
      );
      const work = check(html, data.doi, data.title, names, data.date ?? data.publication_date!);
      expect(work.url).toBe("https://benswift.me" + path);
      if (gig) expect(work.isPartOf["@id"]).toBe("https://doi.org/" + collection);
      else {
        expect(html).not.toMatch(
          /research background|individual_contribution|rp_plus|coding_status/i,
        );
        if (content.trim()) expect(html).not.toContain(content.trim());
      }
    });
  }
}
test("the portfolio cites each performance exactly once", () => {
  const work = check(
    portfolio,
    collection,
    livecodingCollection!.title,
    ["Ben Swift"],
    livecodingCollection!.date,
  );
  expect(work.hasPart.map((p: { "@id": string }) => p["@id"]).toSorted()).toEqual(parts.toSorted());
  expect(new Set(parts).size).toBe(parts.length);
});
test("papers and works link both ways", () => {
  for (const [key, path] of [
    ["swiftDistributedPerformanceLive2009", "/livecoding/2009-07-03-acmc-09/"],
    ["swift_2025_17800975", "/research/panic/"],
    ["swiftLLMsUnpluggedTeaching2026", "/research/library-of-babble/"],
  ]) {
    expect(index.split('id="' + key + '"')[1].split("</li>")[0]).toContain('href="' + path + '"');
    expect(read(path + "index.html")).toContain('href="/research/#' + key + '"');
  }
});
