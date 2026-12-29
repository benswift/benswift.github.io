// Remark plugin: set the apostrophe of a shortened year, as in "ICLC '20" or
// "Summer of '16/17". Smartypants knows the decades ("the '80s") and gives any
// other year an opening quote, so this has to run before it.

import type { Root } from "mdast";
import { visit } from "unist-util-visit";

export function remarkYearApostrophes() {
  return (tree: Root) => {
    visit(tree, "text", (node) => {
      node.value = node.value.replaceAll(/(?<![\p{L}\p{N}])'(?=\d\d(?!\d))/gu, "’");
    });
  };
}
