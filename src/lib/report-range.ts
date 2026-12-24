/**
 * Why a report's range is refused (D100), by the database's code: the text
 * BUSINESS_ERRORS (src/lib/db-errors.ts) gives for it, and what the period
 * controls say before asking (customRangeError, src/lib/period-reports.ts).
 * Apart from db-errors, which holds the text of every refusal: the period
 * controls run in the browser. Pure.
 */
export const REPORT_RANGE_ERRORS = {
  report_range_invalid: "Pick a start day on or before the end day, within the allowed range.",
  report_range_too_long: "Reports cover at most two years. Choose a shorter range.",
} as const;
