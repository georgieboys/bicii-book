/**
 * Android's Back button and gesture while a sheet is open. Chrome tells a page
 * about them through CloseWatcher (which TypeScript's DOM types do not have
 * yet), so Back closes the sheet and the page behind it stays. Other browsers
 * have no such request and nothing happens here.
 */
type CloseWatcher = {
  oncancel: ((e: Event) => void) | null;
  onclose: (() => void) | null;
  destroy: () => void;
};

/**
 * Calls `close` on Back until the returned function is called. While `keep`
 * says so, Back leaves the sheet open; pressed twice in a row, the browser
 * closes it all the same, so nobody is held in a sheet.
 */
export function onCloseRequest(keep: () => boolean, close: () => void): () => void {
  const Watcher = (window as { CloseWatcher?: new () => CloseWatcher }).CloseWatcher;
  if (!Watcher) return () => {};
  let watcher: CloseWatcher | null = null;
  let stopped = false;
  const watch = () => {
    watcher = new Watcher();
    watcher.oncancel = (e) => {
      if (keep()) e.preventDefault();
    };
    watcher.onclose = () => {
      watcher = null;
      close();
      // Still open (a save is running): go on listening.
      window.setTimeout(() => {
        if (!stopped && !watcher) watch();
      });
    };
  };
  watch();
  return () => {
    stopped = true;
    watcher?.destroy();
  };
}
