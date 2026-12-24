import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// How long findBy and waitFor keep looking: long enough for a machine that is
// busy with other work. What they look for ends the wait at once.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
});
