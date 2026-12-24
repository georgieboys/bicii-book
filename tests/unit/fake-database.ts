/**
 * A stand-in for the Supabase client in unit tests of the domain modules
 * (src/lib/domain): it answers each table read and function call and keeps
 * what was asked, so a test can say which requests a screen makes. The
 * filters are recorded, not applied: what the database returns for them is
 * the database tests' business.
 */
import type { ServerSupabase } from "@/lib/supabase/server";

/** One request: the table or function, and the builder calls made on it in order. */
export type Asked = { name: string; calls: [method: string, ...args: unknown[]][] };

/** What a request comes back with; an error is a PostgREST one ({ code, message }). */
export type Answer = {
  data?: unknown;
  error?: { code: string; message: string; details?: string };
};

export function fakeDatabase(answer: (asked: Asked) => Answer) {
  const asked: Asked[] = [];
  const request = (name: string, first: [string, ...unknown[]] | null) => {
    const entry: Asked = { name, calls: first ? [first] : [] };
    asked.push(entry);
    const builder: object = new Proxy(
      {},
      {
        get(_, method) {
          if (method === "then") {
            return (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
              Promise.resolve()
                .then(() => ({ data: null, error: null, ...answer(entry) }))
                .then(resolve, reject);
          }
          return (...args: unknown[]) => {
            entry.calls.push([String(method), ...args]);
            return builder;
          };
        },
      },
    );
    return builder;
  };
  const client: ServerSupabase = {
    from: (table: string) => request(table, null),
    rpc: (fn: string, args?: unknown) => request(fn, ["rpc", args]),
    schema: () => client,
  } as unknown as ServerSupabase;
  return { client, asked, names: () => asked.map((a) => a.name) };
}
