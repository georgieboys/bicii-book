import type { ActionResult } from "@/lib/actions";
import { echoValues } from "@/lib/form-data";

/**
 * The message when a Server Action never arrived or its answer never came
 * back (U1-1). It may have been saved all the same, and pressing the button
 * again is safe: a form that adds something carries its own id, which the
 * database recognises (DESIGN.md "Forms"), and any other change sets what it
 * says or is refused the second time.
 */
export const UNREACHABLE =
  "Couldn't reach the server. Try again when the connection is back: nothing is saved twice.";

/** For the few forms without such an id: sent again, they would add a second one. */
export const MAYBE_SAVED =
  "Couldn't reach the server, so this may not have been saved. Check the connection, then check the record before trying again.";

/** The message when a search never came back: nothing was being saved. */
export const NOT_SEARCHED = "No connection, so the search didn't run.";

/** Next's own control flow (redirect, notFound) travels as a thrown error with a NEXT_ digest. */
function isNextControlFlow(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_")
  );
}

/**
 * Runs a Server Action from a client component and turns a transport
 * failure (offline, a dropped connection, a deploy mid-request) into an
 * ordinary refusal, so the sheet's inline error or toast shows it instead
 * of the whole page falling through to the 500 screen. A form's typed
 * values come back too, as a server refusal returns them, so nothing typed
 * is lost.
 */
export async function callAction<T>(
  run: () => Promise<ActionResult<T>>,
  formData?: FormData,
  unreachable = UNREACHABLE,
): Promise<ActionResult<T>> {
  try {
    return await run();
  } catch (error) {
    if (isNextControlFlow(error)) throw error;
    return { ok: false, error: unreachable, ...(formData ? { values: echoValues(formData) } : {}) };
  }
}

/** A picker's search: what it found, or an Error saying why not (SearchPicker shows it). */
export async function searchWith<T>(run: () => Promise<ActionResult<T>>): Promise<T> {
  const result = await callAction(run, undefined, NOT_SEARCHED);
  if (!result.ok) throw new Error(result.error);
  return result.data;
}
