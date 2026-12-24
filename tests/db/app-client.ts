/**
 * The app's Supabase client over a test's own connection, to run a domain
 * module (src/lib/domain) on a document the database really built (ADR-031).
 *
 * rpc() calls the function on `tx`, as whoever it is acting as. The document
 * that comes back throws when it is asked for a key it does not have: the
 * generated types call these documents `Json`, so nothing else notices a
 * name that a function and its mapper spell differently.
 */
import type { ServerSupabase } from "@/lib/supabase/server";

import { scalar, type Connection } from "./harness";

/**
 * Below these keys a document is somebody else's: an event's payload, a
 * label's printed content, a template's layout, a printer's settings. What
 * is in them depends on the row, and their own modules read them so.
 */
const FREE = new Set([
  "payload",
  "content",
  "last_printed",
  "layout",
  "config",
  "profile_snapshot",
]);

/** `value`, refusing every key it does not have. `path` is for the message. */
function strict<T>(value: T, path: string): T {
  if (value === null || typeof value !== "object") return value;
  return new Proxy(value as object, {
    get(target, key, receiver) {
      const found: unknown = Reflect.get(target, key, receiver);
      // `then` is asked of anything that is awaited, `toJSON` of anything that is printed.
      if (typeof key === "symbol" || key === "then" || key === "toJSON") return found;
      if (!(key in target)) throw new Error(`the document has no ${path}.${key}`);
      if (typeof found === "function" || FREE.has(key)) return found;
      return strict(found, Array.isArray(target) ? `${path}[]` : `${path}.${key}`);
    },
  }) as T;
}

/** The app's client on `tx`. Storage answers with made-up addresses. */
export function appClient(tx: Connection): ServerSupabase {
  const bucket = {
    createSignedUrls: async (paths: string[]) => ({
      data: paths.map((path) => ({ path, signedUrl: `https://storage.test/${path}`, error: null })),
      error: null,
    }),
    createSignedUrl: async (path: string) => ({
      data: { signedUrl: `https://storage.test/small/${path}` },
      error: null,
    }),
    getPublicUrl: (path: string) => ({ data: { publicUrl: `https://storage.test/${path}` } }),
    remove: async () => ({ data: [], error: null }),
  };
  return {
    rpc: async (name: string, args: Record<string, unknown> = {}) => {
      const named = Object.keys(args).filter((key) => args[key] !== undefined);
      const data = await scalar(
        tx,
        `select public.${name}(${named.map((key, i) => `${key} => $${i + 1}`).join(", ")})`,
        named.map((key) => args[key]),
      );
      return { data: strict(data, name), error: null };
    },
    storage: { from: () => bucket },
  } as unknown as ServerSupabase;
}
