/**
 * Text limits a Server Action's schema and its sheet share: the schema
 * refuses a longer text and the field stops at the same length. They are
 * apart from the schemas because a sheet that imports a *-forms.ts module
 * brings zod to the browser (30 KB compressed), where nothing validates
 * with it. The reason of an audited change is REASON_MAX_LENGTH
 * (src/lib/reasons.ts). Pure.
 */

/** Why a job is discounted (D271). */
export const DISCOUNT_REASON_MAX = 300;

/**
 * Why a shop product's owner changes (D162): the ledger reason is
 * "Reclassified as consigned stock: " plus this, within its 500 characters
 * (reclassify_as_consignment allows 460).
 */
export const RECLASSIFY_REASON_MAX = 460;

/** A product group's option, such as Colour (D241). */
export const OPTION_NAME_MAX = 40;
/** A product's value of its group's option, such as Black. */
export const OPTION_VALUE_MAX = 60;
