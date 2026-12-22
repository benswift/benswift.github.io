import { afterEach, expect, it, vi } from "vitest";
import { download } from "./download";

const FILE = "0123456789";
const WHERE = "https://example.com/file.bin";

/** A server with one file, and a browser's cache in front of it. */
function serve({ ranges = true } = {}) {
  const kept = new Map<string, string>();
  const requests: string[] = [];
  vi.stubGlobal("caches", {
    open: async () => ({
      match: async (key: string) => (kept.has(key) ? new Response(kept.get(key)) : undefined),
      put: async (key: string, response: Response) => void kept.set(key, await response.text()),
    }),
  });
  vi.stubGlobal("fetch", async (url: string, { headers }: RequestInit) => {
    const range = new Headers(headers).get("range");
    requests.push(`${url} ${range ?? "whole"}`);
    const from = Number(/^bytes=(\d+)-$/.exec(range ?? "")?.[1] ?? 0);
    return range && ranges ? new Response(FILE.slice(from), { status: 206 }) : new Response(FILE);
  });
  return requests;
}

const read = async (from?: number) => new Response(await download(WHERE, from)).text();

afterEach(() => vi.unstubAllGlobals());

it("fetches a file, or the rest of one, and only once", async () => {
  const requests = serve();
  expect(await read(4)).toBe("456789");
  expect(await read()).toBe(FILE);
  expect(await read(4)).toBe("456789");
  expect(await read()).toBe(FILE);
  expect(requests).toEqual([`${WHERE} bytes=4-`, `${WHERE} whole`]);
});

it("doesn't mistake the whole file for the rest of it", async () => {
  serve({ ranges: false });
  await expect(read(4)).rejects.toThrow("file.bin: HTTP 200");
});
