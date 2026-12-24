import { connect, createServer, type AddressInfo, type Socket } from "node:net";

import { test as base } from "@playwright/test";

/**
 * The app at the end of a cable that a test can pull: an address of its own
 * that hands everything on to the app, until it does not. Then every request
 * fails, the service worker's too. `context.setOffline` is not enough for
 * that: in WebKit it stops the page alone, before the worker is asked, which
 * no iPhone does.
 */
export type Cable = { url: string; pull: () => void; mend: () => void };

async function layCable(appUrl: string): Promise<Cable & { remove: () => void }> {
  const app = new URL(appUrl);
  const open = new Set<Socket>();
  let pulled = false;
  const hold = (socket: Socket) => {
    open.add(socket);
    // A cut connection is an error to both ends: that is the point.
    socket.on("error", () => socket.destroy());
    socket.on("close", () => open.delete(socket));
    return socket;
  };
  const server = createServer((from) => {
    if (pulled) return void from.destroy();
    const to = hold(connect(Number(app.port), app.hostname));
    hold(from).on("close", () => to.destroy());
    to.on("close", () => from.destroy());
    from.pipe(to);
    to.pipe(from);
  });
  await new Promise<void>((ready) => server.listen(0, app.hostname, ready));
  return {
    url: `${app.protocol}//${app.hostname}:${(server.address() as AddressInfo).port}`,
    pull: () => {
      pulled = true;
      for (const socket of open) socket.destroy();
    },
    mend: () => {
      pulled = false;
    },
    remove: () => {
      server.close();
      for (const socket of open) socket.destroy();
    },
  };
}

/** Tests whose pages reach the app through a cable of their own. */
export const test = base.extend<{ cable: Cable }>({
  cable: async ({}, provide, testInfo) => {
    const cable = await layCable(String(testInfo.project.use.baseURL));
    await provide(cable);
    cable.remove();
  },
  baseURL: async ({ cable }, provide) => provide(cable.url),
});
