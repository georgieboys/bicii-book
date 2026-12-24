// @vitest-environment node
/**
 * The service worker (public/sw.js; ADR-001 A7): its cache cap (audit E3-5),
 * and what it does without a connection. A page's data is asked for again
 * until it comes, a page opened by the browser says there is no connection,
 * and nothing else is touched: above all, no save is ever sent twice.
 */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const source = readFileSync("public/sw.js", "utf8");
const ORIGIN = "https://admin.example";

type Handler = (event: unknown) => void;

function load({ fetch = vi.fn(), app = null as unknown } = {}) {
  const handlers: Record<string, Handler> = {};
  const context: Record<string, unknown> = {
    self: {
      addEventListener: (type: string, handler: Handler) => (handlers[type] = handler),
      location: { origin: ORIGIN },
      clients: { get: async () => app },
    },
    caches: {},
    fetch,
    URL,
    Response,
    Date,
    setTimeout,
  };
  // Top-level consts are not context properties: hand them out explicitly.
  runInNewContext(`${source}\n;globalThis.__sw = { trim, MAX_ENTRIES, ICONS };`, context);
  const sw = context.__sw as {
    trim: (cache: FakeCache) => Promise<void>;
    MAX_ENTRIES: number;
    ICONS: string[];
  };
  /** Asks the worker for something; null when it leaves the request to the browser. */
  const ask = (
    path: string,
    { method = "GET", mode = "cors", headers = {}, signal = { aborted: false } } = {},
  ): Promise<Response> | null => {
    const url = new URL(path, ORIGIN).href;
    const request = { url, method, mode, headers: new Headers(headers), signal };
    let answer: Promise<Response> | null = null;
    handlers.fetch({
      request: { ...request, clone: () => request },
      clientId: "app",
      respondWith: (from: Promise<Response>) => (answer = from),
    });
    return answer;
  };
  return { ...sw, ask };
}

class FakeCache {
  entries: string[];
  constructor(urls: string[]) {
    this.entries = [...urls];
  }
  async keys() {
    return this.entries.map((url) => ({ url }));
  }
  async delete(request: { url: string }) {
    this.entries = this.entries.filter((u) => u !== request.url);
    return true;
  }
}

describe("service worker cache cap", () => {
  it("drops the oldest build assets past the cap and keeps the icons", async () => {
    const sw = load();
    const icons = sw.ICONS.map((p) => `${ORIGIN}${p}`);
    const assets = Array.from(
      { length: sw.MAX_ENTRIES + 10 },
      (_, i) => `${ORIGIN}/_next/static/c${i}.js`,
    );
    const cache = new FakeCache([...icons, ...assets]);
    await sw.trim(cache);
    expect(cache.entries).toHaveLength(sw.MAX_ENTRIES);
    for (const icon of icons) expect(cache.entries).toContain(icon);
    expect(cache.entries).not.toContain(assets[0]);
    expect(cache.entries).toContain(assets.at(-1));
  });

  it("leaves a cache under the cap alone", async () => {
    const sw = load();
    const cache = new FakeCache([`${ORIGIN}/_next/static/a.js`]);
    await sw.trim(cache);
    expect(cache.entries).toHaveLength(1);
  });
});

describe("a request the service worker leaves alone", () => {
  it.each([
    ["a save", "/jobs/1", { method: "POST", headers: { "next-action": "a1" } }],
    ["a page fetched ahead", "/jobs/1", { headers: { rsc: "1", "next-router-prefetch": "1" } }],
    ["a part of one", "/jobs/1", { headers: { rsc: "1", "next-router-segment-prefetch": "/" } }],
    ["a label's PDF", "/api/labels/1/pdf", { mode: "navigate" }],
    ["a report's export", "/reports/export", { mode: "navigate" }],
    ["a picture", "/pictures/1.png", {}],
    ["the database", "https://db.example/rest/v1/rpc/job_page", { headers: { rsc: "1" } }],
  ])("%s", (_, path, request) => {
    const fetch = vi.fn();
    expect(load({ fetch }).ask(path, request)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("a page's data without a connection", () => {
  const RSC = { headers: { rsc: "1" } };
  const lost = () => Promise.reject(new TypeError("Failed to fetch"));
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("is asked for until it comes, and the app is told that it waits", async () => {
    const app = { postMessage: vi.fn() };
    const fetch = vi.fn(async () => new Response("the page"));
    fetch.mockImplementationOnce(lost).mockImplementationOnce(lost).mockImplementationOnce(lost);
    const answer = load({ fetch, app }).ask("/jobs/1", RSC)!;
    await vi.advanceTimersByTimeAsync(3500);
    expect(await (await answer).text()).toBe("the page");
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(app.postMessage.mock.calls).toEqual([
      [{ type: "bicii-connection", waiting: true }],
      [{ type: "bicii-connection", waiting: true }],
      [{ type: "bicii-connection", waiting: false }],
    ]);
  });

  it("says nothing about a gap of half a second", async () => {
    const app = { postMessage: vi.fn() };
    const fetch = vi.fn(async () => new Response("the page"));
    fetch.mockImplementationOnce(lost);
    const answer = load({ fetch, app }).ask("/jobs/1", RSC)!;
    await vi.advanceTimersByTimeAsync(500);
    await answer;
    expect(app.postMessage).not.toHaveBeenCalled();
  });

  it("passes on what the server answers, an error too", async () => {
    const fetch = vi.fn(async () => new Response("broken", { status: 500 }));
    const answer = load({ fetch, app: {} }).ask("/jobs/1", RSC)!;
    expect((await answer).status).toBe(500);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("is given up when the app has gone, or no longer wants it", async () => {
    for (const { app, signal } of [
      { app: undefined, signal: { aborted: false } },
      { app: { postMessage: vi.fn() }, signal: { aborted: true } },
    ]) {
      const fetch = vi.fn(lost);
      const answer = load({ fetch, app }).ask("/jobs/1", { ...RSC, signal })!;
      await expect(answer).rejects.toThrow("Failed to fetch");
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it("is given up after four minutes, so that the page can say so", async () => {
    const app = { postMessage: vi.fn() };
    const answer = load({ fetch: vi.fn(lost), app }).ask("/jobs/1", RSC)!;
    const over = expect(answer).rejects.toThrow("Failed to fetch");
    await vi.advanceTimersByTimeAsync(250_000);
    await over;
    expect(app.postMessage).toHaveBeenLastCalledWith({ type: "bicii-connection", waiting: false });
  });
});

describe("a page the browser opens itself", () => {
  it("says that there is no connection, and holds nothing of the app's", async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
    const answer = await load({ fetch }).ask("/jobs/1?q=Tan", { mode: "navigate" })!;
    expect(answer.status).toBe(503);
    expect(answer.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await answer.text();
    expect(html).toContain("<h1>No connection</h1>");
    expect(html).toContain("This page opens by itself when the connection is back.");
    expect(html).not.toContain("Tan");
    // Asked for once: the page itself looks for the connection.
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("is what the server sends when it can be reached", async () => {
    const fetch = vi.fn(async () => new Response("the page"));
    const answer = await load({ fetch }).ask("/jobs/1", { mode: "navigate" })!;
    expect(await answer.text()).toBe("the page");
  });
});
