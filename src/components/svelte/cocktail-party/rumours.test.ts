import { expect, it } from "vitest";
import { mulberry32 } from "../../wall";
import { RUMOURS } from "./premises";
import { embroider } from "./rumours";

it("gets something wrong every time it's passed on, and stays short enough to say", () => {
  const random = mulberry32(4);
  for (const rumour of RUMOURS) {
    let version = rumour;
    for (let i = 0; i < 12; i++) {
      const next = embroider(version, ["Dot", "Hal"], random);
      expect(next).not.toBe(version);
      expect(next.split(" ").length).toBeLessThan(24);
      version = next;
    }
  }
});
