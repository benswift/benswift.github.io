// Fetches the models, keeping a copy in the browser's cache so that a second
// visit doesn't download them again.

const CACHE = "cocktail-party";

async function openCache(): Promise<Cache | undefined> {
  try {
    return await caches.open(CACHE);
  } catch {
    // Private windows can refuse storage. The download still works, once.
    return undefined;
  }
}

/** The file at `url` as a stream, from the cache if it's there. */
export async function download(
  url: string,
  signal?: AbortSignal,
): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> {
  const cache = await openCache();
  const kept = await cache?.match(url);
  if (kept?.body) return kept.body;

  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) {
    throw new Error(`${new URL(url).pathname.split("/").at(-1)}: HTTP ${response.status}`);
  }
  if (!cache) return response.body;
  const [mine, copy] = response.body.tee();
  // Rejected if the download stops partway or the disk is full; either way
  // nothing is kept, and the next visit starts again.
  cache.put(url, new Response(copy)).catch(() => {});
  return mine;
}

/** The whole file, reporting bytes as they arrive. */
export async function downloadBytes(
  url: string,
  size: number,
  onBytes: (count: number) => void,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = new Uint8Array(size);
  let at = 0;
  const reader = (await download(url, signal)).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes.set(value, at);
    at += value.length;
    onBytes(value.length);
  }
  if (at !== size) throw new Error(`${url.split("/").at(-1)} is ${at} bytes, not ${size}`);
  return bytes;
}
