import { getCollection } from "astro:content";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import type { Nodes } from "mdast";
import bio from "../pages/bio.mdx?raw";
import teaching from "../pages/teaching.mdx?raw";

const markdown = unified().use(remarkParse);

function words(node: Nodes): string {
  if (node.type === "text" || node.type === "inlineCode") return node.value;
  return "children" in node ? node.children.map(words).join("") : "";
}

export function bioPhrases() {
  // The bio follows the introductory info box.
  return markdown
    .parse(bio.split(/^:::$|^:::info$/m).at(-1) ?? "")
    .children.filter((node) => node.type === "paragraph")
    .map(words);
}

export async function teachingPhrases() {
  const courses: string[] = [];
  visit(markdown.parse(teaching), "link", (link) => {
    if (link.url.includes("/courses/")) courses.push(words(link));
  });
  const talks = await getCollection("talks");
  return [...courses, ...talks.map((talk) => talk.data.title)];
}
