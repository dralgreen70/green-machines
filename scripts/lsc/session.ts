/**
 * Fetching from one results site. Keeps cookies between requests, including
 * across redirects: socalswim.org answers the first request with a cookie and a
 * redirect, and sends anyone who doesn't return the cookie round in circles.
 */

import { HttpError, USER_AGENT } from "./http";

const MAX_REDIRECTS = 8;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class Session {
  private jar = new Map<string, Map<string, string>>();

  constructor(private readonly fetcher: typeof fetch = fetch) {}

  private cookies(host: string): string {
    return [...(this.jar.get(host) ?? [])].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  private keep(host: string, response: Response): void {
    const jar = this.jar.get(host) ?? new Map<string, string>();
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(";");
      const at = pair!.indexOf("=");
      if (at < 1) continue;
      const name = pair!.slice(0, at).trim();
      const value = pair!.slice(at + 1).trim();
      const gone = attributes.some((a) => /^\s*max-age\s*=\s*(0|-\d+)\s*$/i.test(a));
      if (gone) jar.delete(name);
      else jar.set(name, value);
    }
    this.jar.set(host, jar);
  }

  private async follow(start: string, timeoutMs: number): Promise<Response> {
    let url = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const { host } = new URL(url);
      const cookie = this.cookies(host);
      const response = await this.fetcher(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "*/*", ...(cookie && { Cookie: cookie }) },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "manual",
      });
      this.keep(host, response);
      const next = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
      if (!next) return response;
      await response.body?.cancel();
      url = new URL(next, url).toString();
    }
    throw new HttpError(`too many redirects for ${start}`, 0);
  }

  private async get(url: string, timeoutMs: number): Promise<Response> {
    let last: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (attempt) await wait(600 * attempt);
      try {
        const response = await this.follow(url, timeoutMs);
        if (response.ok) return response;
        last = new HttpError(`${response.status} for ${url}`, response.status);
        if (response.status !== 429 && response.status < 500) break;
      } catch (error) {
        last = error;
      }
    }
    throw last instanceof HttpError ? last : new HttpError(last instanceof Error ? last.message : String(last), 0);
  }

  async text(url: string): Promise<string> {
    return (await this.get(url, 40_000)).text();
  }

  async bytes(url: string, maxBytes = 30_000_000): Promise<Uint8Array> {
    const bytes = new Uint8Array(await (await this.get(url, 60_000)).arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new HttpError(`file is ${bytes.byteLength} bytes, over the ${maxBytes} cap`, 0);
    return bytes;
  }
}
