import { expect, it } from "vitest";
import { fill } from "./model";

const segment = (offset: number, bytes: number) => ({
  offset,
  bytes,
  widen: false,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- fill never looks at it
  buffer: {} as GPUBuffer,
  at: 0,
});

function streamOf(bytes: Uint8Array<ArrayBuffer>, chunk: number) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += chunk) controller.enqueue(bytes.slice(i, i + chunk));
      controller.close();
    },
  });
}

// Two tensors with padding between them, the second bigger than fill's buffer.
const BIG = 5 * 1024 * 1024;
const segments = [segment(0, 8), segment(16, BIG)];
const file = Uint8Array.from({ length: 16 + BIG }, (_, i) => i % 251);

it.each([7, 65536, 1 << 23])("puts each tensor together from chunks of %i bytes", async (chunk) => {
  const got = segments.map(({ bytes }) => new Uint8Array(bytes));
  let counted = 0;
  await fill(
    streamOf(file, chunk),
    segments,
    (to, bytes, at) => got[segments.findIndex((s) => s.offset === to.offset)].set(bytes, at),
    (count) => (counted += count),
  );
  expect(got[0]).toEqual(file.slice(0, 8));
  expect(Buffer.compare(got[1], file.subarray(16))).toBe(0);
  expect(counted).toBe(file.length);
});

it("complains if the file stops short", async () => {
  await expect(fill(streamOf(file.slice(0, 100), 10), segments, () => {})).rejects.toThrow(
    "cut short",
  );
});
