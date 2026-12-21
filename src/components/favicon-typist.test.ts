import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { typingFrames } from "./favicon-typist";

const favicon = readFileSync(new URL("../../public/favicon.svg", import.meta.url), "utf8");

describe("typingFrames", () => {
  it("has a letter and a caret in the favicon for every frame's selectors", () => {
    for (const i of [0, 1, 2, 3]) {
      expect(favicon).toContain(`class="k k${i}"`);
      expect(favicon).toMatch(new RegExp(`class="c${i}" display="none"`));
    }
  });

  it("starts with no letters and the caret in the first cell", () => {
    const [first] = typingFrames(favicon);
    expect(first).toContain("<style>.k0,.k0~.k{display:none}.c0{display:inline}</style></svg>");
  });

  it("types one more letter each frame, the newest in white", () => {
    const frames = typingFrames(favicon);
    expect(frames).toHaveLength(5);
    expect(frames[2]).toContain(
      "<style>.k2,.k2~.k{display:none}.c2{display:inline}.k1{fill:#fff}</style>",
    );
  });

  it("ends with every letter and no caret", () => {
    expect(typingFrames(favicon).at(-1)).toContain("<style>.k3{fill:#fff}</style></svg>");
  });
});
