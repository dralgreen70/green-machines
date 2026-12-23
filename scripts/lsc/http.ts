/**
 * Small fetch helper for public LSC pages. Retries a transient failure and
 * refuses a body over the caller's size cap so one huge file cannot stall the run.
 */

export const USER_AGENT = "LaneReel-LSC-Sync/1.0 (+https://github.com/dralgreen70/green-machines)";

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchResponse(url: string, timeoutMs: number): Promise<Response> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "*/*" },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "follow",
      });
      if (response.status === 429 || response.status >= 500) {
        last = new HttpError(`${response.status} for ${url}`, response.status);
        await sleep(400 * (attempt + 1));
        continue;
      }
      return response;
    } catch (error) {
      last = error;
      if (attempt === 2) break;
      await sleep(400 * (attempt + 1));
    }
  }
  const message = last instanceof Error ? last.message : String(last);
  throw new HttpError(message, 0);
}

export async function fetchText(url: string, timeoutMs = 30_000): Promise<string> {
  const response = await fetchResponse(url, timeoutMs);
  if (!response.ok) throw new HttpError(`${response.status} for ${url}`, response.status);
  return response.text();
}

export async function fetchBytes(url: string, maxBytes: number, timeoutMs = 45_000): Promise<Uint8Array> {
  const response = await fetchResponse(url, timeoutMs);
  if (!response.ok) throw new HttpError(`${response.status} for ${url}`, response.status);
  const advertised = Number(response.headers.get("content-length") || 0);
  if (advertised > maxBytes) throw new HttpError(`file is ${advertised} bytes, over the ${maxBytes} cap`, 0);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new HttpError(`file is ${bytes.byteLength} bytes, over the ${maxBytes} cap`, 0);
  return bytes;
}

/** Run `worker` over `items` with a fixed number of in-flight calls. */
export async function mapPool<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]!, index);
    }
  });
  await Promise.all(runners);
  return results;
}
