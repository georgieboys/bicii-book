/**
 * Turns database and PostgREST errors into messages that are safe to show a
 * user (ADR-001 A2; DATA-MODEL §16 error convention). Raw Postgres messages
 * can leak table, column and constraint names, so nothing from the error is
 * echoed: known cases map to fixed text, everything else is generic.
 *
 * Pure (no server imports) so it is unit-tested directly.
 */
import { formatMoney } from "./money";
import { REPORT_RANGE_ERRORS } from "./report-range";

/** The shape PostgREST (supabase-js PostgrestError) and node-postgres share. */
export type DbErrorLike = {
  code?: string;
  message?: string;
  details?: string | null;
  /** node-postgres */
  detail?: string;
  hint?: string | null;
  /** node-postgres */
  constraint?: string;
};

export type MappedError = {
  /** Safe to show. */
  message: string;
  /** Stable category for logs and tests. */
  kind:
    | "forbidden"
    | "business"
    | "not_found"
    | "duplicate"
    | "invalid"
    | "conflict"
    | "unavailable"
    | "unknown";
  /** SQLSTATE or PostgREST code when there was one. */
  code?: string;
  /** P0001 message code or violated constraint, when known. */
  reason?: string;
};

export const GENERIC_ERROR =
  "Something went wrong. Try again, and tell an admin if it keeps happening.";
export const FORBIDDEN_ERROR = "You don't have permission to do that.";

/**
 * P0001 business-error codes raised by our RPCs (MESSAGE = code). Add the
 * code here when a migration introduces one.
 */
export const BUSINESS_ERRORS: Record<string, string> = {
  // Adventures, Phase A (D164-D166): the catalogue editor.
  adventure_revision_sealed: "This version is published and cannot change. Start a new draft.",
  adventure_slug_invalid:
    "Use 2 to 60 lowercase letters, digits and single hyphens, like bicii-125.",
  adventure_slug_taken: "Another adventure already uses this web address.",
  adventure_draft_changed: "Someone changed this draft since you opened it. Reload and try again.",
  adventure_time_zone_invalid: "Use a time zone name such as Asia/Singapore.",
  adventure_checkpoints_invalid: "Each checkpoint needs a label, and there can be up to 100.",
  adventure_not_certifiable: "Certification starts at 125 km. Shorter routes stay free to ride.",
  adventure_planned: 'A planned route cannot be sold. Untick "Still being planned" first.',
  adventure_archived: "Unarchive this adventure before publishing it.",
  // Adventures, Phase B (D167, D170, D172): buying a certification.
  adventure_terms_required: "Choose the published waiver riders sign before selling.",
  adventure_sales_closed: "Certified rides are not on sale yet.",
  adventure_terms_changed: "The terms have changed. Read them again and confirm.",
  adventure_size_invalid: "Choose a T-shirt size from S to XXL.",
  // The owner's sales terms (D212-D218): waivers, signing, board names, late fees.
  adventure_waiver_version: "Give the version as letters, numbers, dots or dashes, like 2026-12.",
  adventure_waiver_text: "Give the waiver a title and its full text (200 to 40,000 characters).",
  adventure_waiver_exists: "That version is already published. Give the new text a new version.",
  adventure_waiver_unknown: "No waiver is published with that version. Publish it first.",
  adventure_waiver_sealed: "A published waiver never changes. Publish a new version instead.",
  adventure_waiver_signed: "A signed waiver for a booking never changes.",
  adventure_waiver_unsigned: "Sign the waiver before paying.",
  adventure_waiver_incomplete: "Tick every box to sign the waiver.",
  adventure_waiver_name: "Type your full name, first and last, to sign.",
  adventure_emergency_contact: "Give your emergency contact's name and phone number.",
  adventure_board_name_invalid:
    "Use 2 to 40 letters, numbers or spaces for your board name, with no links or emails, and not the shop's name.",
  adventure_not_refundable:
    "Your ride has been sent for review, so the ticket can no longer be cancelled or refunded.",
  late_fee_settled: "This late fee is already settled.",
  // Fixes from the 2026-11-14 audit (D220, D221).
  review_booking_cancelled: "This booking is cancelled, so its ride cannot be reviewed.",
  adventure_capture_decided: "This ride has a decision, so its ride window no longer changes.",
  departure_staff_not_permitted:
    "Give them Facilitate adventures first (Settings, Staff), then put them on the date.",
  adventure_board_name_locked:
    "BICII took your board name down. Message the shop to choose another.",
  adventure_file_not_requeueable:
    "Only a recording that could not be read, in a version not yet sent, can be read again.",
  adventure_too_many_open:
    "You have several payment pages open. Finish paying there, or try again in about half an hour.",
  adventure_unavailable: "This adventure is not on sale.",
  adventure_quote_changed: "This adventure's details or price changed. Check them and try again.",
  adventure_offer_unavailable: "That way to ride is not on sale for this adventure.",
  adventure_request_conflict: "This purchase was already started with other details. Start again.",
  adventure_already_paid: "This booking is already paid.",
  adventure_booking_closed: "This checkout has expired. Start again.",
  adventure_payment_processing:
    "Your payment is still being confirmed. Check back in a few minutes.",
  adventure_session_mismatch: "The payment page did not match this booking. Start again.",
  adventure_booking_immutable: "What was bought, by whom and at what price never changes.",
  adventure_payment_immutable: "A payment changes only through Stripe.",
  // Adventures, Phase B (D175-D177): evidence.
  adventure_booking_not_paid: "Evidence can be added once the booking is paid.",
  adventure_submission_locked: "Your evidence is with BICII for review.",
  adventure_file_type:
    "Upload your ride as a GPX or FIT file, and photos as JPEG, PNG, WebP or HEIC.",
  adventure_file_too_large: "Ride files can be up to 25 MB and photos up to 15 MB.",
  adventure_checkpoint_unknown: "Choose which checkpoint the photo is for.",
  adventure_evidence_full:
    "This submission has reached its limit of 100 files or 250 MB. Ask BICII for help.",
  adventure_upload_missing: "The file did not arrive. Upload it again.",
  adventure_evidence_immutable: "Submitted evidence cannot change. Wait for a correction request.",
  adventure_evidence_processing:
    "Your files are still being uploaded or read. Try again in a minute.",
  adventure_evidence_incomplete:
    "Add your ride's recording (a GPX or FIT file with times) before requesting certification.",
  review_not_permitted: "You cannot review this ride. Ask another reviewer.",
  submission_version_conflict: "This version has already been decided. Reload to see it.",
  review_checklist_incomplete: "Tick every check before approving.",
  review_approval_incomplete: "Enter the accepted distance and the completion date to approve.",
  review_distance_short: "The accepted distance is shorter than the route.",
  adventure_booking_attention: "This booking needs attention before it can be certified.",
  adventure_certificate_immutable:
    "Certificates are never deleted. Revoke it with a reason instead.",
  adventure_tracker_hire_closed: "Tracker hire isn't available. Ride with your own device.",
  adventure_hire_dates_invalid:
    "Collect the tracker from tomorrow, and return it within the days allowed.",
  adventure_hire_day_closed: "The shop is closed on one of those days. Choose days it is open.",
  adventure_trackers_unavailable:
    "No tracker is free for those days. Choose other days or ride with your own device.",
  tracker_hire_days_invalid: "Allow from 1 to 30 days of hire.",
  tracker_in_use: "Someone has this tracker. Record its return first.",
  tracker_not_in_service: "That tracker is not in service. Choose another.",
  tracker_hire_not_confirmed: "This hire is not paid, or is already finished.",
  tracker_already_issued: "This rider already has a tracker. Replace it instead.",
  tracker_already_returned: "This tracker was already returned.",
  tracker_hire_not_cancellable: "This hire is finished, or its tracker is still out.",
  tracker_assignment_immutable: "Who held a tracker and when is kept as it was.",
  departure_adventure_unpublished: "Publish the adventure before adding dates.",
  departure_needs_offer: "Add the matching offer to the adventure first.",
  departure_in_past: "Choose a start in the future.",
  departure_changed: "Someone changed this departure since you opened it. Reload and try again.",
  departure_not_scheduled: "This departure is cancelled or finished.",
  departure_capacity_below_riders:
    "More riders have joined than that. Raise the places, or ask riders to leave first.",
  departure_unavailable: "That date is no longer open.",
  departure_needs_ticket: "Joining a group ride needs a paid self-supported ticket for this route.",
  departure_already_joined: "This rider has already joined a date.",
  departure_full: "That date is full.",
  adventure_booking_certified:
    "This ride is certified. Revoke the certificate first if it must go.",
  tracker_still_out: "The rider still has a tracker. Record its return first.",
  adventure_supported_closed: "Supported rides are not on sale yet.",
  live_sharing_off: "Live sharing isn't available yet.",
  ride_not_open: "Start your ride first. A finished ride can't be shared live.",
  public_profiles_off: "Public rider profiles aren't available yet.",
  departure_supported_seat: "A supported ride's place can't be changed online. Message us.",
  departure_staff_invalid: "Choose an active staff member.",
  departure_rider_unknown: "That rider is not on this departure.",
  departure_observation_immutable: "Observations are kept as written. Add another to correct one.",
  adventure_ride_still_open: "Press Finish Ride before sending your ride.",
  adventure_tracker_not_issued: "Collect your tracker from the shop first.",
  adventure_ride_already_started: "Your ride has already started.",
  adventure_ride_not_started: "Start your ride first.",
  adventure_ride_already_finished: "Your ride has already finished.",
  adventure_capture_invalid: "The start must be in the past and before the finish.",
  adventure_rules_incomplete:
    "A route with certification offers needs its nominal days and a maximum time.",
  staff_email_mismatch: "That email does not match the login it belongs to.",
  reason_required: "Give a reason for this change.",
  reason_too_long: "Keep the reason under 500 characters.",
  staff_history_append_only: "Staff history cannot be changed.",
  staff_permission_immutable: "Remove the permission and grant the new one instead.",
  // Staff roles (D92): an exception the person's role already implies.
  permission_implied_by_role: "Their role already includes that.",
  // Staff roles: update_staff's expected_role no longer matches (stale page).
  staff_role_changed: "Someone changed their role in the meantime. Reload and try again.",
  // Customers and bikes (Phase 1)
  customer_archived: "That customer is archived. Unarchive them first.",
  // A-22: customers_guard_archive.
  customer_has_open_work:
    "This customer still has an open job, an upcoming booking, an open quote or payment link, a consignor record that isn't archived, an adventure booking that is waiting for payment or paid and not finished, or a hired tracker that isn't back. Finish or cancel those (archive the consignor, take the tracker back) before archiving.",
  bike_archived: "That bike is archived. Unarchive it before changing its owner or stocking it.",
  bike_short_id_immutable: "A bike keeps its ID for life.",
  bike_history_append_only: "Bike ownership history cannot be changed.",
  // Attachments (Phase 1)
  attachment_object_missing: "The photo did not finish uploading. Try again.",
  attachment_path_mismatch: "The photo was uploaded to the wrong place. Try again.",
  attachment_bucket_mismatch: "The photo was uploaded to the wrong place. Try again.",
  attachment_media_type_unsupported: "Photos must be JPEG, PNG, WebP or HEIC.",
  attachment_media_type_mismatch: "That file is not the type of photo it claims to be.",
  attachment_entity_unsupported: "Photos cannot be added to that kind of record yet.",
  attachment_conflict: "That photo clashes with another one. Upload it again.",
  attachment_deleted: "That photo was deleted. Upload it again.",
  attachment_immutable: "A photo stays on the record it was taken for.",
  attachment_customer_never_public: "Photos on a customer record cannot be made public.",
  attachment_original_never_public:
    "This photo was stored as its original file, which may carry where it was taken. Add it again as a JPEG to make it public.",
  attachment_history_append_only: "Photo history cannot be changed.",
  // Workshop (Phase 3)
  work_order_transition_invalid: "A job can't move to that status from where it is now.",
  work_order_locked:
    "This job is no longer open. Reopen a completed or ready job to change its lines; a collected or cancelled job can't change.",
  work_order_closed: "This job is collected or cancelled and can no longer change.",
  work_order_has_lines:
    "Void the job's lines before cancelling it. Voiding a part returns it to stock.",
  work_order_conflict: "That job clashes with another one. Start the check-in again.",
  work_order_immutable: "A job keeps its number, customer, bike and timestamps.",
  work_order_history_append_only: "A job's timeline cannot be changed.",
  work_order_customer_archived:
    "That customer is archived. Unarchive them before checking in a bike.",
  work_order_bike_archived: "That bike is archived. Unarchive it before checking it in.",
  requested_work_required: "Say what the customer wants done.",
  note_required: "Write the note first.",
  note_too_long: "Keep the note under 5,000 characters.",
  bike_owner_mismatch: "That bike belongs to someone else. Transfer it to this customer first.",
  staff_inactive: "Only active staff can be assigned to a job.",
  assignment_immutable: "Assignments are closed, never edited. Assign again instead.",
  line_conflict: "That line clashes with another one. Add it again.",
  line_immutable: "Lines can't be edited or deleted. Void the line and add a new one.",
  line_voided: "Someone changed or voided that line meanwhile. The job now shows how it stands.",
  line_quantity_fixed: "This line's quantity can't be changed. Void the line and add it again.",
  service_unavailable: "That service is inactive or archived.",
  service_conflict: "That service clashes with another one. Save it again.",
  category_kind_mismatch:
    "Choose a category of the right kind: service categories for services, product categories for products.",
  cult_commons_rate_missing: "No Cult Commons rate is set. Ask an admin to set one.",
  cult_commons_rates_append_only:
    "Cult Commons rates can't be changed. Schedule a new rate instead.",
  cult_commons_rate_in_effect: "That rate is already in effect and can't be cancelled.",
  rate_backdated: "A new rate can start now or later, never in the past.",
  rate_conflict: "That rate clashes with another one. Schedule it again.",
  note_conflict: "That note clashes with another one. Add it again.",
  attachment_work_order_never_public: "Photos on a job can't be made public.",
  // Inventory (Phase 4)
  product_inactive: "That product is inactive.",
  product_archived: "That product is archived. Unarchive it first.",
  product_not_unique: "Only a unique item has individual units.",
  product_not_quantity: "Only stock counted by quantity can be split into a unique item.",
  product_unit_tracked: "This item is counted unit by unit. Change its units instead.",
  product_tracking_type_immutable:
    "A product stays counted or unique. Create a new product instead.",
  product_short_id_immutable: "A product keeps its ID for life.",
  product_slug_immutable: "A published product keeps its public address.",
  product_published: "Unpublish the product before archiving it.",
  product_has_stock: "The product still has stock. Adjust it to zero or write off its units first.",
  unit_required: "Choose which unit to use.",
  unit_product_mismatch: "That unit belongs to another product.",
  unit_not_available: "That unit is not available.",
  unit_status_transition_invalid: "A unit can't move to that status from where it is now.",
  unit_in_stock: "Only a sold, written-off or returned unit can be archived.",
  unit_location_mismatch: "That unit is somewhere else. Refresh and try again.",
  unit_ledger_inconsistent:
    "That unit's stock record doesn't add up. Tell an admin before changing it.",
  unit_conflict: "That unit clashes with another one. Save it again.",
  unit_short_id_immutable: "A unit keeps its ID for life.",
  location_inactive: "That location is inactive. Choose another or reactivate it.",
  location_has_stock: "That location still holds stock. Move or adjust it to zero first.",
  location_required: "There is no active stock location. Add one in Settings → Locations.",
  transfer_same_location: "Choose two different locations.",
  insufficient_stock: "There isn't that much stock at that location.",
  quantity_invalid: "Enter a quantity that's allowed here.",
  movement_type_not_manual: "Only a stock adjustment or damaged stock can be recorded by hand.",
  movement_append_only: "The stock record can't be changed. Record a correction instead.",
  movement_invalid: "That stock change is not consistent. Refresh and try again.",
  request_conflict: "That stock change clashes with another one. Start again.",
  part_price_missing: "This part has no sale price. Enter a price or ask someone to set one.",
  part_cost_missing:
    "This part has no cost yet, so its yield cannot be worked out. Ask someone with cost access to set it.",
  ownership_not_saleable:
    "This item belongs to a customer, or is not shop stock that can be split, so it can't be used here.",
  currency_mismatch: "That item is priced in another currency than the job or sale.",
  publication_transition_invalid:
    "The item can't move to that publication status from where it is now.",
  publication_requires_photo: "Add a public photo before publishing.",
  publication_requires_price: "Set a selling price before publishing.",
  publication_requires_available_unit: "There is no available unit to publish.",
  publication_sold_by_sale:
    "A sold item changes status only through a sale or its reversal. By hand it can only be archived.",
  publication_initial_invalid: "A new product starts as a draft or internal only.",
  bike_has_owner: "That bike belongs to a customer. Only a shop bike can be stock.",
  bike_already_linked: "That bike is already in stock as another unit.",
  bike_in_stock: "This bike is in stock as a unit; sell or write off the unit first.",
  bike_with_customer:
    "That bike now belongs to a customer. Transfer it back to the shop before putting its unit back in stock.",
  product_events_append_only: "Product history can't be changed.",
  inventory_unit_events_append_only: "Unit history can't be changed.",
  attachment_stock_never_customer: "Stock photos have no customer; choose Internal or Public.",
  // Consignment (Phase 6: D4, D44-D52)
  consignment_item_conflict:
    "That consignment clashes with another intake. Start the intake again.",
  consignor_archived: "That consignor is archived. Unarchive them first.",
  consignor_has_open_items:
    "This consignor still has items with the shop. Sell or return them before archiving.",
  consignment_product_required: "Choose a consignment product or name a new one.",
  product_not_consignment: "Consigned stock goes on a consignment product, never on shop stock.",
  // D162: reclassify_as_consignment.
  // D163: booking email recipients (set_booking_alert_recipients).
  booking_alert_staff_invalid: "Choose active staff members only.",
  booking_alert_email_invalid: "Enter each address in full, like team@example.com, one per line.",
  booking_alert_too_many: "Choose at most 10 staff members and 10 other addresses.",
  product_not_shop_owned: "Only the shop's own stock can change owner.",
  product_has_trading_history:
    "This product has been sold, used on a job, ordered or linked, so it can't change owner. Count its stock out and receive the items as a consignment instead.",
  reclassify_not_quantity:
    "Only stock counted by quantity can change owner. Receive a unique item as a consignment instead.",
  reclassify_several_locations:
    "This stock is at more than one location. Move it to one location first.",
  consignment_tracking_mismatch: "That product is tracked differently (unique or by quantity).",
  consignment_unique_quantity_one: "A unique item is taken in one at a time.",
  consignment_quantity_invalid: "Take in between 1 and 9,999.",
  consignment_received_in_future: "The intake date can't be in the future.",
  consignment_item_not_active: "That consigned item is no longer with the shop.",
  consignment_return_quantity_invalid: "Return at least one, and no more than the shop still has.",
  consignment_return_conflict: "That return clashes with another stock change. Start again.",
  consignment_quantity_unavailable:
    "No single consignor has that many of this item at that location. Use fewer, or one consignor's stock at a time.",
  consignor_conflict:
    "That consignor was already saved with other details. Close the form and start again.",
  consignment_quantity_negative: GENERIC_ERROR,
  consignment_unit_write_off_blocked:
    "A consigned unit isn't the shop's to write off. Return it to the consignor or sell it.",
  consignment_stock_adjust_blocked:
    "Consigned stock can't be adjusted, damaged, split or received by hand. Return it to the consignor or sell it.",
  consignment_bike_requires_unique: "Only a unique item can be a bike.",
  consignment_item_immutable:
    "A consignment keeps its consignor, product, unit, quantity and intake date.",
  consignment_item_short_id_immutable: "A consignment item keeps its ID for life.",
  consignment_history_append_only: "Consignment history can't be changed.",
  consignment_charges_immutable: "A charge can't be edited or deleted, only voided with a reason.",
  consignment_charge_conflict: "That charge clashes with another one. Add it again.",
  charge_bearer_required: "Choose who bears the charge: the consignor or the shop.",
  shop_charge_unique_only: "A shop-borne charge goes on a unique item only.",
  shop_charge_unit_not_available:
    "That unit's cost is already fixed on a job or a sale. Change shop charges only while it is available.",
  // Build packages (D246-D251)
  build_labour_service_invalid: "Choose a live service for the build's labour line.",
  build_price_fixed: "This package has a fixed price.",
  build_price_below_from: "That's below the package's starting price.",
  build_package_archived: "That package is archived. Choose a live one.",
  build_missing: "Give the job a build package first.",
  build_line_not_repriceable: "Only the build's parts and its labour line can be repriced.",
  build_line_voided: "That line is voided. Reload the job.",
  build_package_online: "Take the package off Shopify before archiving it.",
  one_off_name_required: "Name the part.",
  one_off_cost_required: "Enter what each cost the shop (0 when nothing).",
  consignor_required: "No consignor is set up yet. Add one under Consignment.",
  one_off_consignor_required: "Choose whose it is and what they're owed for each.",
  build_line_not_part:
    "Only a part from stock can be an extra. Services and manual lines are already charged on top of the package.",
  build_labour_line_voided: "The build's labour line was voided. Set the package again first.",
  // Discounts and round-offs (D271)
  discount_not_positive: "Take off an amount above zero.",
  discount_over_total: "That's more than the job's total. Take off at most the total.",
  discount_job_closed:
    "This job is collected or cancelled, so its money has been taken. Give a refund instead.",
  discount_request_conflict: "This discount was already given with other details. Open it again.",
  discount_too_small:
    "The job's lines come in quantities that can't take this little off. Take off a little more.",
  discount_reason_too_long: "Keep the reason under 300 characters.",
  build_over_budget:
    "The parts cost more than the whole package even after fitting. Check the package price.",
  build_order_linked_elsewhere: "That online order is already on another job.",
  build_order_job_taken: "This job already has an online build order.",
  build_order_customer_mismatch: "That online order belongs to another customer.",
  build_order_package_mismatch:
    "The job has another package than the one ordered. Change the job's package first.",
  build_order_donor_service_missing:
    "That donor-bike order has no donor service. Add the strip to the job by hand.",
  // Product groups (D241, D242)
  product_group_short_id_immutable: "A group keeps its ID for life.",
  product_group_has_members:
    "Take the products out of this group, or archive them, before archiving it.",
  product_group_archived: "That group is archived. Choose another group.",
  product_group_shopify_linked:
    "This product is already on Shopify, so its group can't change. Make a new product for the group instead.",
  product_ownership_immutable:
    "A product with stock history keeps its owner. Consigned stock lives on its own products.",
  line_consignment_mismatch:
    "That consigned part doesn't match its consignment. Refresh and try again.",
  attachment_consignment_internal_only:
    "Photos on a consignment item stay internal. Put listing photos on the product or unit.",
  // Sales, restocks and refunds (Phase 6)
  sale_conflict: "That sale clashes with another one already recorded. Start the sale again.",
  sale_line_invalid: "One of the items on the sale isn't valid. Remove it and add it again.",
  sale_lines_required: "Add at least one item to the sale.",
  sale_too_many_lines: "A sale holds at most 50 lines. Record the rest as another sale.",
  sale_duplicate_unit: "The same item is on the sale twice.",
  sale_recognized_in_future: "A sale can't be dated in the future.",
  sale_before_stock:
    "A sale can't be dated before the item came into the shop. Check the date and time it was sold.",
  sale_price_required: "This item has no selling price. Enter one.",
  sale_cost_missing:
    "This item has no cost yet, so the sale's yield can't be worked out. Ask someone with cost access to enter it.",
  sale_quantity_invalid: "Sell between 1 and 999.",
  sale_product_is_unique: "That product is sold item by item. Choose the item.",
  unit_already_sold: "That item has already been sold.",
  unit_not_sold: "That item isn't sold, so it can't be restocked.",
  restock_line_mismatch: "That sale line is for another item, or the item was sold elsewhere.",
  sale_immutable: "A recorded sale can't be changed or deleted. Record a refund instead.",
  sale_number_immutable: "A sale keeps its number for life.",
  sale_lines_immutable: "A sale line can't be changed or deleted.",
  sale_refund_immutable: "A refund can't be changed or deleted.",
  sale_refund_conflict: "That refund clashes with another one already recorded. Start again.",
  sale_voided: "That sale was voided.",
  refund_exceeds_sale: "That's more than is left to refund on this sale.",
  // Settlements (Phase 6, D47)
  consignor_has_balance:
    "This consignor's balance isn't zero. Pay what is owed first. An overpayment clears with a later sale, by voiding a consignor-paid charge or by reversing a payment.",
  settlement_conflict: "That settlement clashes with another one already recorded. Start again.",
  settlement_paid_in_future: "A settlement can't be dated in the future.",
  settlement_allocations_required:
    "Allocate the payment to the consignor's items, each with an amount above zero.",
  settlement_duplicate_item: "Each item takes one allocation per settlement.",
  settlement_item_wrong_consignor: "Every allocated item must be this consignor's.",
  settlement_allocation_mismatch: "The allocations must add up to the amount paid.",
  settlement_exceeds_outstanding:
    "That's more than is outstanding on the item. Give an override reason to pay more.",
  settlement_immutable:
    "A settlement can't be changed or deleted. Reverse it with a reason instead.",
  settlement_reversal_conflict: "That reversal clashes with another one. Start again.",
  settlement_already_reversed: "That settlement has already been reversed.",
  // Month-end payouts (D276)
  payout_conflict: "That payment clashes with another one already recorded. Start again.",
  payout_paid_in_future: "A payment can't be dated in the future.",
  payout_month_required: "Choose the month this payment is for.",
  payout_payee_required: "Choose who was paid.",
  payout_payee_unexpected: "A Cult Commons payment has no payee to choose.",
  payout_immutable: "A payment can't be changed or deleted. Reverse it with a reason instead.",
  // Labels (Phase 8: D9, D56-D59)
  label_entity_archived: "That record is archived. Unarchive it before printing labels.",
  label_unique_product_needs_unit:
    "Unique items get one label per unit. Open the unit and print its label.",
  label_quantity_out_of_range:
    "Print 1 to 500 labels per job for a product, or up to 10 for a unit or bike. Start another job for more.",
  label_template_missing:
    "There is no label template for this kind of record. Ask an admin to set one up.",
  label_template_inactive: "That label template is switched off. Choose another.",
  label_template_kind_mismatch: "That template is for a different kind of label.",
  label_template_kind_immutable: "A template keeps its label kind. Create a new template instead.",
  label_template_default_required:
    "Make another template the default before switching this one off.",
  label_layout_invalid: "That layout does not fit the label. Check the sizes and fields.",
  printer_profile_inactive: "That printer is switched off. Choose another.",
  printer_profile_adapter_immutable: "A printer keeps its type. Add a new printer instead.",
  printer_profile_default_required:
    "Make another printer the default before switching this one off.",
  printer_config_invalid: "Those printer settings are not valid.",
  print_job_conflict: "This print was already started with different settings.",
  print_job_reprint_mismatch: "A reprint must be for the same record.",
  print_job_transition_invalid:
    "That print job has already been marked. Refresh to see its status.",
  print_job_error_required: "Say what went wrong with the print.",
  print_job_immutable: "A print job's record cannot be changed.",
  public_site_url_invalid:
    "Labels are off until an admin sets a valid public website address in Labels and printers settings.",
  // Reporting (Phase 5; Phase 9 reuses it)
  report_range_invalid: REPORT_RANGE_ERRORS.report_range_invalid,
  // Public site (Phase 11, D121–D123). The public site shows its own
  // wording; these are for staff reading a log or the same refusal here.
  customer_email_unconfirmed: "Confirm the email address with a code first.",
  customer_link_ambiguous:
    "More than one customer has this email address. Archive the duplicate or correct an email.",
  customer_name_required: "Enter a first name.",
  customer_name_too_long: "Keep first and last names under 100 characters each.",
  customer_phone_too_long: "Keep the phone number under 40 characters.",
  slot_range_invalid: "Pick a start day on or before the end day.",
  slot_range_too_long: "Ask for at most 31 days of times at once.",
  // Period reports (Phase 9, D100)
  report_range_too_long: REPORT_RANGE_ERRORS.report_range_too_long,
  report_key_invalid: "That report row no longer exists. Go back and pick it again.",
  // Reconciliation and exceptions (Phase 9, D107)
  alert_days_out_of_range: "Choose between 1 and 365 days.",
  // Appointments and schedule (Phase 2)
  appointment_slot_misaligned: "Pick one of the listed times.",
  appointment_outside_hours: "The shop is not open for the whole of that time.",
  appointment_closed: "The shop is closed then.",
  appointment_capacity_exceeded: "That time has just filled up. Pick another time.",
  appointment_in_past: "That appointment would already be over. Pick a later time.",
  appointment_too_soon: "That is too soon to book online. Pick a later time.",
  appointment_too_far_ahead: "That is too far ahead to book online.",
  appointment_customer_limit:
    "You already have the most upcoming online bookings allowed. Cancel one or contact the shop.",
  appointment_type_unavailable: "That appointment type is not available.",
  appointment_conflict: "That booking clashes with another one. Start again.",
  appointment_bike_not_owned:
    "That bike belongs to someone else. Transfer it first or pick another bike.",
  appointment_bike_archived: "That bike is archived. Unarchive it or pick another bike.",
  appointment_immutable: "That part of the appointment can no longer be changed.",
  appointment_transition_invalid: "That appointment cannot move to that status.",
  appointment_use_check_in: "Use Check in to check this appointment in.",
  appointment_use_cancel: "Use Cancel appointment, with a reason.",
  appointment_not_started: "Mark a no-show only after the appointment has started.",
  appointment_not_cancellable:
    "This appointment can no longer be cancelled online. Please contact the shop.",
  appointment_history_append_only: "Appointment history cannot be changed.",
  appointment_not_checked_in: "Check the appointment in before linking a job.",
  appointment_work_order_mismatch:
    "That job is not an open job for this customer and bike, or it already has an appointment.",
  schedule_history_append_only: "Schedule history cannot be changed.",
  shop_hours_overlap: "Those opening hours overlap.",
  closure_invalid_range: "Check the closure's days and times.",
  closure_custom_hours_overlap: "Another short day already covers those days.",
  closure_conflict: "Someone changed this closure in the meantime. Reload and try again.",
  appointment_type_conflict: "Someone changed this type in the meantime. Reload and try again.",
  shop_capacity_below_type:
    "An active appointment type needs more capacity than that. Change the type first.",
  appointment_type_capacity_too_large:
    "That is more than the shop takes in one slot. Raise the shop's capacity first, or use fewer units.",
  shop_timezone_invalid: "That is not a time zone the database knows.",
  shop_settings_required: "The shop settings cannot be deleted, only changed.",
  // Shopify (Phase 10, D84-D88). The codes stored on an integration event
  // (shopify_variant_unmapped, ...) carry their own human message and are
  // never returned as an error, so they are not listed here.
  shopify_ids_conflict: "This product is already linked to a different Shopify product.",
  shopify_customer_already_linked:
    "That customer is already linked to a different Shopify customer. If that link is wrong, open one of that Shopify customer's orders under More, Shopify and unlink it first.",
  shopify_customer_not_linked:
    "That customer is no longer linked to a Shopify customer. Refresh the page.",
  shopify_gid_invalid: "That is not a valid Shopify ID.",
  shopify_settings_missing:
    "Shopify settings are missing. Ask an admin to set the online location.",
  integration_job_closed: "That item was already resolved.",
  integration_job_running: "That item is being retried right now. Try again in a moment.",
  integration_event_immutable: "Received webhooks cannot be changed.",
  integration_history_append_only: "Integration history cannot be changed.",
  // Publishing online (Phase 10 step 2, D84, D86)
  shopify_requires_public: "Make the product public before publishing it online.",
  shopify_not_saleable: "Customer-owned items cannot be sold online.",
  shopify_product_archived: "Unarchive the product before publishing it online.",
  shopify_price_missing: "Set a sale price before publishing it online.",
  shopify_not_published: "Publish the product online first.",
  // Purchasing (Phase 7)
  supplier_archived: "That supplier is archived. Unarchive it first.",
  supplier_has_open_orders: "This supplier still has open orders. Receive or cancel them first.",
  purchase_order_conflict: "That order clashes with another one. Start the order again.",
  purchase_order_number_immutable: "An order keeps its number for life.",
  purchase_order_supplier_locked: "The supplier can only change while the order is a draft.",
  purchase_order_closed:
    "This order is closed: it has been fully received or cancelled. Extra units go on a new order.",
  purchase_order_not_submitted: "Submit the order before receiving against it.",
  purchase_order_needs_lines: "An order needs at least one line. Add one, or cancel the order.",
  // The waiting parts have not arrived, so they cannot be fitted: receive
  // them or cancel them on the jobs. mapDbError names the jobs when the
  // refusal's detail carries their numbers (BUSINESS_DETAIL_ERRORS).
  purchase_order_has_indent_requests:
    "Customer jobs are waiting for parts on this order that have not arrived. Receive the parts, or cancel them on those jobs (each line of the order names its waiting jobs), then try again.",
  purchase_line_conflict: "That line clashes with another one. Refresh the order and try again.",
  purchase_line_below_received:
    "More than that has already been received. The ordered quantity can't go below it.",
  purchase_line_unique_product:
    "Unique items are registered one by one in Stock, not ordered on a purchase order.",
  purchase_line_not_shop_owned:
    "Only shop-owned products can be ordered from a supplier. A consigned part is already in the shop: once approved, Fit takes it from stock.",
  purchase_line_product_inactive: "That product is inactive or archived. Reactivate it first.",
  purchase_line_duplicate_product:
    "That product is already on this order. Change its line instead.",
  purchase_line_has_receipts:
    "Part of this line has been received, so it can't be removed. Lower its quantity instead.",
  purchase_line_has_job_parts:
    "Customer jobs ordered parts on this line, so it stays. Lower its quantity instead.",
  purchase_currency_mismatch: "That product is priced in another currency than this order.",
  purchase_receipt_key_reused:
    "This submission was already recorded. Check the order before receiving again.",
  purchase_receipt_empty: "Enter at least one received line.",
  purchase_receipt_quantity_invalid: "Enter a whole number of units received, at least 1.",
  purchase_receipt_cost_invalid: `Enter a unit cost between ${formatMoney("0")} and ${formatMoney("99999.99")}.`,
  purchase_receipt_line_foreign: "That line is not on this order. Refresh the order and try again.",
  purchase_receipt_line_duplicate:
    "The same order line appears twice for one location. Combine them into one.",
  purchase_over_receipt:
    "That is more than is still to come on this order. Check the counts, or raise the ordered quantity first.",
  purchase_receipt_in_future: "The delivery date can't be in the future.",
  purchase_receipt_too_old: "A delivery can be back-dated by at most 30 days.",
  purchase_receipt_before_submission: "The delivery date is before the order was submitted.",
  purchase_receipt_immutable:
    "A recorded delivery can't be changed. Correct the stock with an adjustment.",
  purchase_order_history_append_only: "Purchase order history can't be changed.",
  reorder_nothing_selected: "Choose at least one product to order.",
  // Indent parts and quotes (Phase 13, D140-D147)
  part_request_conflict: "That item was already added as something else. Reload and try again.",
  indent_product_invalid:
    "Only products counted by quantity, the shop's or consigned, can be proposed. Use Add part for a one-of-a-kind item.",
  price_invalid: "A price cannot be negative.",
  cost_invalid: "A cost cannot be negative.",
  supplier_unavailable: "That supplier no longer exists or is archived. Choose another.",
  part_request_quoted: "It is on the quote the customer has. Withdraw the quote first.",
  part_request_fitted: "It is already on the job. Void the line instead.",
  quote_already_sent: "This quote was already sent. Send a new one to get a new link.",
  quote_validity_invalid: "A quote is valid for 1 to 30 days.",
  quote_items_invalid: "Choose 1 to 50 different items for the quote.",
  part_request_not_proposed:
    "Only items proposed on this job and not on another quote can be sent.",
  quote_answered: "The customer has already answered this quote.",
  quote_not_found: "This link is not valid. Ask the shop for a new one.",
  quote_not_open:
    "This quote can no longer be answered. Use the newest link the shop sent you, or message the shop.",
  quote_expired: "This quote has expired. Ask the shop for a new one.",
  quote_name_required: "Type your name (up to 100 characters).",
  quote_answer_incomplete: "Answer every item before sending.",
  order_items_invalid: "Choose 1 to 50 different parts to order.",
  part_request_not_approved: "Only approved items can be ordered or put on the job.",
  // Stripe payments (Phase 14 step 1, D153, D155, D159): the guards. Only
  // Stripe's verified word moves a payment, a refund or an event.
  payment_immutable: "A customer payment changes only when Stripe confirms it.",
  payment_refund_immutable: "A refund changes only when Stripe reports it.",
  stripe_event_immutable: "A received Stripe event is kept as evidence and can't be changed.",
  // D273: a Stripe fee is Stripe's word, recorded once from a server read.
  stripe_fee_immutable: "A Stripe fee is recorded only from Stripe and can't be changed.",
  // D274: a Shopify fee is Shopify's word, recorded once from a server read.
  shopify_fee_immutable: "A Shopify fee is recorded only from Shopify and can't be changed.",
  // Indent deposits (Phase 14 step 2, D151, D152, D157, D158): the setting,
  // the quote's snapshot, starting Checkout and the ordering gate.
  deposit_percent_out_of_range: "Choose a deposit from 0 to 100%.",
  quote_deposit_immutable: "A quote's deposit is fixed when it is sent and answered.",
  deposit_not_due: "There's no deposit to pay on this quote.",
  deposit_job_closed: "This job is closed. Ask the shop about the deposit.",
  deposit_parts_cancelled: "The parts this deposit was for were cancelled. Ask the shop.",
  checkout_session_mismatch: "Online payment couldn't be started. Try again in a minute.",
  checkout_session_conflict: "Online payment couldn't be started. Try again in a minute.",
  deposit_unpaid:
    "The customer hasn't paid the deposit for these parts yet. An admin or manager can order them anyway with a reason.",
  // Closing indent items (D149a, D149b, D149c): a part bought outside
  // BICII, and the guard on moves out of the open statuses.
  part_request_ordered: "It is on a purchase order. Receive it in Purchasing, then fit it.",
  outside_purchase_part_only:
    "Only a part can be bought outside BICII. Add a service with Add to job.",
  outside_purchase_cost_invalid: `Enter a unit cost between ${formatMoney("0")} and ${formatMoney("99999.99")}.`,
  outside_purchase_reference_too_long: "Keep where you bought it under 100 characters.",
  work_order_has_unfitted_requests: "Fit or cancel the job's approved and ordered items first.",
  // D160: voiding a fitted line puts its request back; a stale Fit with the
  // voided line's id (a retried form) is refused.
  part_request_line_voided: "That line was voided. Reload the job and fit the item again.",
  // Counter payments (Phase 14 step 3, D161; D270): any active staff member
  // records money the shop took itself; an admin voids a record (recorded in
  // error or given back) and reviews one recorded by someone else.
  work_order_cancelled: "This job is cancelled. Nothing more can be recorded on it.",
  counter_payment_currency: "Counter payments are recorded in Singapore dollars only.",
  counter_payment_in_future: "A counter payment can't be dated in the future.",
  counter_payment_before_job:
    "A counter payment can't be dated before the job was checked in, or before the customer answered the quote for a deposit.",
  counter_payment_too_old: "A counter payment can't be dated more than 30 days ago.",
  counter_payment_conflict:
    "That payment clashes with one already recorded. Reload the job and check before recording again.",
  counter_payment_quote_mismatch: "That quote isn't on this job. Reload the job and try again.",
  counter_deposit_amount:
    "A counter deposit must be the deposit's exact amount. Record any other amount towards the bill.",
  deposit_already_paid: "This deposit is already paid.",
  deposit_processing:
    "Stripe is still confirming an online payment of this deposit. Press Check with Stripe first.",
  counter_payment_stripe_processing:
    "Stripe is still confirming an online payment on this job. Press Check with Stripe first.",
  counter_payment_immutable:
    "A counter payment can't be changed or deleted. Void it with a reason instead.",
  counter_payment_not_found: "That counter payment no longer exists. Reload the job.",
  counter_payment_already_voided: "That counter payment has already been voided.",
  // Balance links (Phase 14 step 3, D156): any staff member sends one on a
  // completed or ready job; the customer's payment page and its Checkout.
  balance_link_validity_invalid: "A payment link is valid for 1 to 30 days.",
  balance_link_already_sent: "That payment link was already sent. Reload the job.",
  balance_link_not_ready: "A payment link can be sent once the job is completed.",
  balance_link_currency: "Payment links are in Singapore dollars only.",
  balance_too_small: `Less than ${formatMoney("0.50")} is left to pay, too little for a payment link.`,
  balance_too_large: "This balance is too large to pay online. It can be paid at the shop.",
  balance_payment_processing:
    "Stripe is still confirming an online payment on this job. Press Check with Stripe first.",
  balance_link_immutable: "A payment link can't be changed or deleted. Send a new one instead.",
  balance_link_not_found: "This link is not valid. Ask the shop for a new one.",
  balance_link_withdrawn: "This link was replaced or withdrawn. Ask the shop for a new one.",
  balance_link_expired: "This link has expired. Ask the shop for a new one.",
  balance_link_job_closed: "This link can't be paid any more. Ask the shop.",
  // Shop suggestions (D127): the public site submits; staff review.
  shop_suggestion_invalid:
    "Check the suggestion: a shop name, a few words of detail and, for a correction, the listing.",
  shop_suggestion_limit: "That's 10 suggestions in 24 hours. Try again tomorrow.",
  shop_suggestion_not_found: "That suggestion no longer exists. Reload the page.",
};

/** 23505 unique violations by constraint name. */
export const UNIQUE_ERRORS: Record<string, string> = {
  products_group_option_value_key: "Another product in this group already has that option value.",
  build_packages_name_key: "Another live package has that name.",
  build_packages_shopify_variant_id_key: "That Shopify variant belongs to another package.",
  build_packages_own_frame_variant_key: "That Shopify variant belongs to another package.",
  build_packages_donor_variant_key: "That Shopify variant belongs to another package.",
  frame_grades_sort_order_key: "Two grades can't share a place in the order.",
  build_orders_line_part_key: "That online order line is already recorded.",
  build_orders_work_order_id_key: "This job already has an online build order.",
  work_order_builds_labour_line_id_key: "That labour line belongs to another build. Save again.",
  product_groups_short_id_key: "That group ID is taken. Save again.",
  product_groups_shopify_product_id_key: "That Shopify product belongs to another group.",
  adventure_departure_participants_one_open: "This rider has already joined a date.",
  tracking_feeds_config_key: "That feed is already set up.",
  adventure_ride_shares_one_live: "This ride already has a share link. Make a new one instead.",
  tracking_devices_label_key: "Another tracker already has that label.",
  tracking_devices_provider_key: "That tracker is already registered.",
  tracker_assignments_device_open: "Someone has this tracker. Record its return first.",
  tracker_assignments_reservation_open: "This rider already has a tracker. Replace it instead.",
  adventure_revisions_one_draft: "This adventure already has a draft. Open it instead.",
  adventure_payments_session_key: "That payment page is already linked to another payment.",
  adventure_payments_payment_intent_key:
    "That Stripe payment is already linked to another payment.",
  adventure_submissions_one_draft: "This ride already has a draft. Add to it instead.",
  adventure_payments_one_open: "This booking already has a payment open. Finish or wait for it.",
  staff_email_key: "A staff member with that email already exists.",
  staff_auth_user_id_key: "That login is already linked to a staff member.",
  staff_permissions_pkey: "That permission is already granted.",
  customers_pkey: "That customer has already been saved.",
  customers_auth_user_id_key: "That login is already linked to a customer.",
  customers_shopify_customer_id_key: "That Shopify customer is already linked to someone else.",
  bikes_pkey: "That bike has already been saved.",
  attachments_pkey: "That photo has already been saved.",
  attachments_storage_path_key: "That photo has already been saved.",
  // Workshop (Phase 3)
  work_orders_pkey: "That job has already been saved.",
  work_orders_job_number_key: "That job number is already taken. Try again.",
  work_order_line_items_pkey: "That line has already been saved.",
  services_pkey: "That service has already been saved.",
  services_active_name_key: "A service with that name already exists.",
  categories_pkey: "That category has already been saved.",
  categories_active_name_key: "A category with that name already exists.",
  cult_commons_rates_effective_from_key: "Another rate already starts at that time.",
  work_order_assignments_active_staff_key:
    "Someone else changed the assignments at the same time. Try again.",
  work_order_assignments_one_lead_key:
    "Someone else changed the assignments at the same time. Try again.",
  work_order_events_note_id_key: "That note has already been added.",
  // Inventory (Phase 4)
  products_pkey: "That product has already been saved.",
  products_short_id_key: "That product ID is already taken. Try again.",
  products_sku_key_unique: "Another product already uses that SKU.",
  products_public_slug_key: "Another product already uses that public address.",
  products_shopify_variant_id_key:
    "That Shopify variant is already linked to another BICII product.",
  inventory_units_pkey: "That unit has already been saved.",
  inventory_units_short_id_key: "That unit ID is already taken. Try again.",
  inventory_units_bike_id_key: "That bike is already in stock as another unit.",
  inventory_units_sold_sale_line_id_key: "That sale is already recorded against another unit.",
  bikes_inventory_unit_id_key: "That unit is already linked to another bike.",
  locations_pkey: "That location has already been saved.",
  locations_name_key: "A location with that name already exists.",
  work_order_line_items_unit_once: "That unit is already on a job.",
  inventory_movements_request_once: "That stock change has already been recorded.",
  inventory_movements_job_consumption_once: "That part has already taken its stock.",
  inventory_movements_sale_line_once: "That sale has already taken its stock.",
  inventory_movements_receipt_line_once: "That delivery has already been received.",
  inventory_movements_reversal_of_id_key: "That stock change has already been reversed.",
  // Consignment (Phase 6)
  consignors_pkey: "That consignor has already been saved.",
  consignors_customer_id_key: "That customer is already a consignor.",
  consignment_items_pkey: "That consignment has already been taken in.",
  consignment_items_short_id_key: "That consignment ID is already taken. Try again.",
  consignment_items_inventory_unit_id_key: "That unit already belongs to another consignment.",
  consignment_item_charges_pkey: "That charge has already been added.",
  sales_pkey: "That sale has already been recorded.",
  sales_sale_number_key: "That sale number is already taken. Try again.",
  sales_shopify_order_id_key: "That Shopify order is already recorded.",
  sale_lines_pkey: "That sale line has already been recorded.",
  sale_lines_sale_line_number_key: "That sale line has already been recorded.",
  sale_lines_shopify_line_part_key: "That Shopify line is already recorded.",
  sale_lines_unit_sells_once: "That item has already been sold.",
  sale_refunds_pkey: "That refund has already been recorded.",
  sale_refunds_shopify_refund_id_key: "That Shopify refund is already recorded.",
  inventory_movements_restock_once: "That item has already been restocked.",
  consignment_settlements_pkey: "That settlement has already been recorded.",
  settlement_lines_pkey: "That allocation has already been recorded.",
  settlement_lines_settlement_item_key: "Each item takes one allocation per settlement.",
  consignment_settlement_reversals_pkey: "That reversal has already been recorded.",
  consignment_settlement_reversals_settlement_id_key: "That settlement has already been reversed.",
  // Labels (Phase 8)
  label_templates_pkey: "That label template has already been saved.",
  label_templates_name_key: "A label template with that name already exists.",
  label_templates_one_default_per_kind:
    "Someone else changed the default template at the same time. Try again.",
  printer_profiles_pkey: "That printer has already been saved.",
  printer_profiles_name_key: "A printer with that name already exists.",
  printer_profiles_one_default:
    "Someone else changed the default printer at the same time. Try again.",
  print_jobs_pkey: "That print job was already started.",
  // Appointments and schedule (Phase 2)
  appointments_pkey: "That appointment has already been booked.",
  work_orders_appointment_id_key: "That appointment already has a job.",
  appointment_types_name_key: "An appointment type with that name already exists.",
  appointment_types_pkey: "That appointment type has already been saved.",
  closure_overrides_pkey: "That closure has already been saved.",
  shop_hours_weekday_opens_at_key: "Two opening intervals of that day start at the same time.",
  // Shopify (Phase 10)
  shopify_settings_pkey: "There is only one Shopify settings row.",
  shopify_product_sync_pkey: "That product already has its Shopify sync record.",
  shopify_product_sync_shopify_inventory_item_id_key:
    "That Shopify inventory item is already linked to another product.",
  integration_events_pkey: "That webhook has already been recorded.",
  integration_events_external_id_key: "That webhook has already been recorded.",
  integration_events_rejected_body_key: "That rejected delivery has already been recorded.",
  integration_retry_queue_pkey: "That item is already in the queue.",
  integration_retry_queue_event_open_key: "That Shopify event is already in the queue.",
  integration_retry_queue_product_queued_key: "That product is already waiting to sync.",
  integration_retry_queue_product_running_key:
    "That product is syncing right now. Try again in a moment.",
  integration_audit_events_pkey: "That integration history entry has already been recorded.",
  // Purchasing (Phase 7)
  suppliers_pkey: "That supplier has already been saved.",
  suppliers_name_active_key: "A supplier with that name already exists.",
  supplier_products_pkey: "That supplier is already linked to this product.",
  supplier_products_one_preferred:
    "Someone else changed the preferred supplier at the same time. Try again.",
  purchase_orders_pkey: "That order has already been saved.",
  purchase_orders_po_number_key: "That order number is already taken. Try again.",
  purchase_order_lines_pkey: "That line has already been saved.",
  purchase_order_lines_product_once:
    "That product is already on this order. Change its line instead.",
  purchase_receipts_pkey: "That delivery has already been recorded.",
  purchase_receipts_idempotency_key_key:
    "This submission was already recorded. Check the order before receiving again.",
  purchase_receipt_lines_pkey: "That delivery line has already been recorded.",
  purchase_receipt_lines_purchase_receipt_id_line_number_key:
    "That delivery line has already been recorded.",
  // Indent parts and quotes (Phase 13)
  job_part_requests_line_key: "That item is already on the job.",
  // D149a: one receipt per bought-outside part.
  job_part_requests_outside_purchase_key: "That purchase is already recorded for another item.",
  quotes_one_open_per_job: "This job already has an open quote. Withdraw it or send again.",
  // Stripe payments (Phase 14)
  stripe_events_pkey: "That Stripe event has already been recorded.",
  stripe_events_event_id_key: "That Stripe event has already been recorded.",
  stripe_events_rejected_body_key: "That rejected delivery has already been recorded.",
  payments_pkey: "That payment has already been started.",
  payments_checkout_session_key: "That Checkout session is already recorded.",
  payments_one_open_deposit: "A payment for this deposit is already open.",
  payment_refunds_pkey: "That refund has already been recorded.",
  payment_refunds_refund_key: "That refund has already been recorded.",
  // Counter payments and balance links (Phase 14 step 3, D156, D161): the
  // RPCs answer a reused id first; these keys are the backstop.
  counter_payments_pkey: "That payment has already been recorded.",
  counter_payment_voids_pkey: "That counter payment has already been voided.",
  balance_links_pkey: "That payment link was already sent. Reload the job.",
  balance_links_token_hash_key: "That payment link was already sent. Reload the job.",
  balance_links_one_live: "This job already has a live payment link. Send a new one to replace it.",
  payments_one_open_balance: "A payment of this job's balance is already open.",
};

/** 23514 check violations by constraint name. */
export const CHECK_ERRORS: Record<string, string> = {
  build_packages_name_length: "Give the package a name of up to 80 characters.",
  build_packages_shopify_product_id_format: "That isn't a Shopify product ID.",
  build_packages_shopify_variant_id_format: "That isn't a Shopify variant ID.",
  build_packages_shopify_ids_together: "A package's Shopify product and variant go together.",
  build_packages_online_full_build: "Only a full build is sold online.",
  build_packages_image_url_https: "Give a picture link starting with https://.",
  frame_grades_grade_format: "A frame grade is C, B, A or S with up to two pluses.",
  frame_grades_suggested_price_positive: "A suggested price must be above zero.",
  build_packages_own_frame_variant_format: "That isn't a Shopify variant ID.",
  build_packages_donor_variant_format: "That isn't a Shopify variant ID.",
  build_packages_option_variants_need_product:
    "A package's frame options on Shopify need its main variant first.",
  build_packages_donor_amount_shape: "A donor-bike variant needs its price, and only with it.",
  build_orders_donor_shape: "A donor bike's strip can't be more than what was paid for the build.",
  build_orders_line_part_positive: "That online order line isn't valid.",
  build_orders_link_shape: "A linked online order needs its job and the time it was linked.",
  build_packages_description_length: "Keep the description under 4,000 characters.",
  build_packages_price_positive: "Give the package a price above zero.",
  build_packages_labour_within_price: "The labour can't be more than the package price.",
  build_packages_currency_format: "That isn't a currency code.",
  build_packages_sort_order_range: "Use a sort order from 0 to 10,000.",
  work_order_builds_price_positive: "Give the build a price above zero.",
  work_order_builds_labour_within_price: "The labour can't be more than the build price.",
  // D271: a discount may take a build's price down to zero.
  work_order_builds_price_not_negative: "A build's price can't go below zero.",
  work_order_discounts_amount_check: "Take off an amount above zero.",
  work_order_discounts_applied_check:
    "That's more than the job's total. Take off at most the total.",
  work_order_discounts_reason_check: "Give a reason for the discount (up to 300 characters).",
  work_order_discounts_currency_check: "Use a three-letter currency code.",
  products_group_option_pair:
    "A product in a group needs an option value, and only a grouped product has one.",
  products_option_value_length: "Keep the option value to 60 characters.",
  product_groups_name_length: "Give the group a name of up to 200 characters.",
  product_groups_description_length: "Keep the description under 10,000 characters.",
  product_groups_brand_length: "Keep the brand to 200 characters.",
  product_groups_option_name_length:
    "Name the option in up to 40 characters, such as Colour or Size.",
  product_groups_short_id_format: "That group ID isn't valid.",
  product_groups_shopify_product_id_format: "That isn't a Shopify product ID.",
  distance_km_not_nan: "Enter the distance as a number of kilometres.",
  geo_degrees_not_nan: "Enter coordinates as decimal degrees.",
  adventure_settings_sales_need_terms: "Give the terms version before turning sales on.",
  adventure_bookings_confirmed_at: "A confirmed booking needs its confirmation time.",
  adventure_bookings_attention: "Say why this booking needs attention.",
  adventure_bookings_tshirt_size_check: "Choose a T-shirt size from S to XXL.",
  adventure_bookings_board_name: "Choose a board name, or leave the board.",
  adventure_bookings_board_name_check:
    "Use 2 to 40 letters, numbers or spaces for your board name, with no links or emails, and not the shop's name.",
  adventure_waivers_hash: "The waiver's text and its fingerprint don't match.",
  tracker_late_fees_amount: "A late fee is the day rate times the days late.",
  tracking_feeds_config_not_password: "Name the feed's main variable, not its password variable.",
  tracker_late_fees_settled: "Record who settled the late fee, and when.",
  adventure_payments_paid_at: "A paid payment needs its payment time.",
  payment_refunds_one_subject:
    "A refund belongs to a workshop payment or an adventure payment, not both.",
  adventure_attempts_interval: "A ride cannot finish before it starts.",
  adventure_submissions_submitted_at: "A submitted version needs its submission time.",
  tracker_reservations_dates: "The return day must be after the collection day.",
  tracker_reservations_hold: "A held tracker needs the time its hold ends.",
  tracker_assignments_return: "A return needs who received it, when, and its condition.",
  tracker_assignments_order: "A tracker cannot come back before it went out.",
  adventure_departure_participants_check_in: "A check-in needs who checked the rider in, and when.",
  adventure_departures_finish: "The expected finish must be after the start.",
  adventure_departures_cancelled: "A cancelled departure needs its reason.",
  adventure_departure_participants_left: "A rider who left needs the reason and time.",
  tracking_feeds_lease: "A leased feed needs its lease token and time.",
  tracking_messages_position: "A position needs both latitude and longitude.",
  adventure_attempts_capture: "A ride window needs its start before its finish.",
  adventure_ride_shares_window: "A share link lasts at most 48 hours.",
  adventure_notices_sent_at: "A sent email needs its sending time.",
  adventure_notices_claim: "A claimed email needs its claim token and time.",
  adventure_submissions_claim: "A claimed review needs its reviewer and time.",
  adventure_reviews_approval: "An approval needs its accepted distance and completion date.",
  adventure_reviews_reason: "Tell the rider why.",
  adventure_certificates_revoked: "A revoked certificate needs its reason and time.",
  adventure_evidence_files_photo: "A photo needs its checkpoint; a ride file has none.",
  adventures_published_has_revision: "Publish a version before showing this adventure.",
  adventure_revisions_window_order: "The minimum time cannot be longer than the maximum.",
  adventure_checkpoints_coordinates: "Enter both latitude and longitude, or neither.",
  adventure_offers_supported_days: "A supported offer needs its number of days; others do not.",
  adventure_offers_supported_tracker: "The tracker is included in a supported offer.",
  staff_display_name_check: "Enter a name.",
  staff_events_reason_check: "Keep the reason under 500 characters.",
  customers_identifies_someone: "Enter a name, an email or a phone number.",
  customers_email_check: "Enter a valid email address.",
  customers_first_name_check: "Keep the first name under 100 characters.",
  customers_last_name_check: "Keep the last name under 100 characters.",
  customers_display_name_check: "Keep the name under 200 characters.",
  customers_phone_check: "Keep the phone number under 40 characters.",
  customers_internal_notes_check: "Keep the notes under 10,000 characters.",
  bikes_brand_check: "Keep the brand under 100 characters.",
  bikes_model_check: "Keep the model under 100 characters.",
  bikes_variant_check: "Keep the variant under 100 characters.",
  bikes_frame_size_check: "Keep the frame size under 40 characters.",
  bikes_colour_check: "Keep the colour under 60 characters.",
  bikes_serial_number_check: "Keep the serial number under 100 characters.",
  bikes_description_check: "Keep the description under 2,000 characters.",
  bikes_internal_notes_check: "Keep the notes under 10,000 characters.",
  attachments_caption_check: "Keep the caption under 500 characters.",
  attachments_byte_size_check: "Photos must be under 20 MB.",
  attachments_customer_never_public: "Photos on a customer record cannot be made public.",
  attachments_work_order_never_public: "Photos on a job can't be made public.",
  // Shape checks the RPCs and triggers keep true; reaching one means a
  // writer outside them (an owner backfill, a new path) got something wrong.
  staff_events_permission_matches_type: "That staff history entry is not consistent.",
  bikes_short_id_format: "A bike ID looks like B-000123.",
  bike_ownership_events_registered_shape: "That ownership entry is not consistent.",
  bike_ownership_events_transfer_changes_owner: "A transfer must go to a different owner.",
  bike_ownership_events_transfer_has_reason: "Give a reason for the transfer.",
  bike_ownership_events_reason_check: "Keep the reason under 500 characters.",
  attachments_bucket_matches_visibility:
    "The photo was stored in the wrong place. Upload it again.",
  attachments_media_type_check: "Photos must be JPEG, PNG, WebP or HEIC.",
  attachments_path_shape: "The photo was uploaded to the wrong place. Try again.",
  attachments_extension_matches_media_type: "That file is not the type of photo it claims to be.",
  attachment_events_deleted_has_reason: "Give a reason for deleting the photo.",
  attachment_events_reason_check: "Keep the reason under 500 characters.",
  // Workshop (Phase 3)
  categories_name_check: "Enter a category name under 80 characters.",
  services_name_check: "Enter a service name under 120 characters.",
  services_description_check: "Keep the description under 2,000 characters.",
  services_default_sale_price_check: "Prices can't be negative.",
  services_default_direct_cost_check: "Costs can't be negative.",
  services_currency_check: "Use a three-letter currency code.",
  cult_commons_rates_rate_check: "The rate must be between 0% and 100%.",
  cult_commons_rates_cancelled_shape: "A cancelled rate needs the time it was cancelled.",
  work_orders_job_number_format: "A job number looks like J-000123.",
  work_orders_currency_check: "Use a three-letter currency code.",
  work_orders_collected_stamp: "The job's dates don't match its status. Refresh and try again.",
  work_orders_cancelled_stamp: "The job's dates don't match its status. Refresh and try again.",
  work_orders_completed_stamp: "The job's dates don't match its status. Refresh and try again.",
  work_orders_ready_stamp: "The job's dates don't match its status. Refresh and try again.",
  work_orders_ready_after_completed: "A job is ready for collection only after it is completed.",
  work_orders_completed_after_started: "A job is completed only after work has started.",
  work_orders_started_after_check_in: "Work can't start before the bike was checked in.",
  work_orders_completed_after_check_in: "A job can't be completed before the bike was checked in.",
  work_orders_collected_after_completed: "A job is collected only after it is completed.",
  work_orders_status_changed_after_check_in:
    "A job's status can't change before the bike was checked in.",
  work_order_assignments_unassigned_after_assigned:
    "Someone can't leave a job before they were assigned to it.",
  work_order_events_payload_object: "That timeline entry is not consistent.",
  work_orders_requested_work_check: "Say what the customer wants done, in under 2,000 characters.",
  work_orders_intake_notes_check: "Keep the condition notes under 5,000 characters.",
  work_orders_internal_notes_check: "Keep the internal notes under 10,000 characters.",
  work_orders_completion_notes_check: "Keep the completion notes under 5,000 characters.",
  work_orders_approval_note_check: "Keep the approval note under 500 characters.",
  work_orders_cancellation_reason_check: "Keep the reason under 500 characters.",
  work_order_line_items_description_check: "Enter a description under 300 characters.",
  work_order_line_items_quantity_check: "Quantity must be more than 0 and at most 9,999.",
  work_order_line_items_unit_sale_price_check: "Prices can't be negative.",
  work_order_line_items_unit_direct_cost_check: "Costs can't be negative.",
  work_order_line_items_void_reason_check: "Keep the reason under 500 characters.",
  work_order_line_items_inventory_source: "Parts are counted in whole units.",
  work_order_line_items_unit_quantity: "A unique item is added one at a time.",
  work_order_line_items_rate_check: "The rate must be between 0% and 100%.",
  work_order_line_items_currency_check: "Use a three-letter currency code.",
  work_order_line_items_void_shape: "A voided line needs a reason.",
  work_order_line_items_service_source: "A service line needs its service.",
  work_order_line_items_manual_source: "A manual line can't point at a service or a part.",
  work_order_line_items_cost_pending_shape:
    "Only a manual line without a cost can be cost pending.",
  money_amount_not_nan: "Enter an amount.",
  rate_fraction_not_nan: "Enter a rate.",
  line_quantity_not_nan: "Enter a quantity.",
  // Inventory (Phase 4)
  locations_name_check: "Enter a location name under 80 characters.",
  products_short_id_format: "A product ID looks like P-000123.",
  products_sku_check: "Keep the SKU under 64 characters.",
  products_name_check: "Enter a product name under 200 characters.",
  products_description_check: "Keep the description under 5,000 characters.",
  products_brand_check: "Keep the brand under 100 characters.",
  products_public_slug_format: "That public address is not valid.",
  products_default_sale_price_check: "Prices can't be negative.",
  products_default_direct_cost_check: "Costs can't be negative.",
  products_currency_check: "Use a three-letter currency code.",
  products_reorder_point_check: "The reorder point can't be negative.",
  inventory_units_short_id_format: "A unit ID looks like U-000123.",
  inventory_units_serial_number_check: "Keep the serial number under 100 characters.",
  inventory_units_condition_check: "Keep the condition under 500 characters.",
  inventory_units_internal_notes_check: "Keep the notes under 10,000 characters.",
  inventory_units_sale_price_check: "Prices can't be negative.",
  inventory_units_direct_cost_check: "Costs can't be negative.",
  inventory_units_consignment_shape: "A consigned unit needs its consignment record.",
  inventory_units_sold_shape:
    "The unit's sale date doesn't match its status. Refresh and try again.",
  inventory_movements_quantity_delta_check: "Enter a quantity other than zero, up to 100,000.",
  inventory_movements_unit_delta: "A unique item moves one at a time.",
  inventory_movements_reason_required: "Give a reason for this stock change.",
  inventory_movements_reason_check: "Keep the reason under 500 characters.",
  inventory_movements_reversal_shape: "That stock correction is not consistent.",
  inventory_movements_job_consumption_shape: "A part taken by a job needs its job and line.",
  inventory_movements_damaged_negative: "Damaged stock is removed: use a negative quantity.",
  inventory_movements_transfer_request: "A transfer needs its request.",
  inventory_movements_unit_cost_snapshot_check: "Costs can't be negative.",
  inventory_movements_currency_check: "Use a three-letter currency code.",
  product_events_payload_object: "That product history entry is not consistent.",
  inventory_unit_events_payload_object: "That unit history entry is not consistent.",
  attachments_stock_never_customer: "Stock photos have no customer; choose Internal or Public.",
  // Consignment (Phase 6)
  consignors_display_name_check: "Enter the consignor's name, under 200 characters.",
  consignors_email_check: "Enter a valid email address.",
  consignors_phone_check: "Keep the phone number under 40 characters.",
  consignors_payout_details_check: "Keep the payout details under 2,000 characters.",
  consignors_internal_notes_check: "Keep the notes under 10,000 characters.",
  consignment_items_short_id_format: "A consignment ID looks like C-000123.",
  consignment_items_quantity_check: "Take in between 1 and 9,999.",
  consignment_items_agreed_amount_owed_check: "The amount owed can't be negative.",
  consignment_items_asking_price_check: "Prices can't be negative.",
  consignment_items_currency_check: "Use a three-letter currency code.",
  consignment_items_return_reason_check: "Keep the reason under 500 characters.",
  consignment_items_agreement_notes_check: "Keep the agreement notes under 2,000 characters.",
  consignment_items_internal_notes_check: "Keep the notes under 10,000 characters.",
  consignment_items_unit_quantity_one: "A unique item is taken in one at a time.",
  consignment_items_returned_has_date: "A returned item needs its return date.",
  consignment_items_sold_has_date:
    "The consignment's sale date doesn't match its status. Refresh and try again.",
  consignment_item_charges_description_check: "Describe the charge in under 200 characters.",
  consignment_item_charges_amount_check: "A charge must be more than 0.",
  consignment_item_charges_currency_check: "Use a three-letter currency code.",
  consignment_item_charges_void_reason_check: "Keep the reason under 500 characters.",
  consignment_charges_void_has_reason: "A voided charge needs a reason.",
  consignment_item_events_payload_object: "That consignment history entry is not consistent.",
  consignment_item_events_reason_check: "Keep the reason under 500 characters.",
  sales_sale_number_format: "A sale number looks like S-000123.",
  sales_currency_check: "Use a three-letter currency code.",
  sales_notes_check: "Keep the notes under 2,000 characters.",
  sales_shopify_order_id_check: "That Shopify order reference is too long.",
  sales_shopify_order_name_check: "That Shopify order name is too long.",
  sale_lines_line_number_check: "That sale line is out of order. Start the sale again.",
  sale_lines_description_check: "Describe the line in under 300 characters.",
  sale_lines_quantity_check: "Sell a whole number of at least 1.",
  sale_lines_unit_sale_price_check: "Prices can't be negative.",
  sale_lines_unit_direct_cost_check: "Costs can't be negative.",
  sale_lines_consignor_payout_check: "The amount owed can't be negative.",
  sale_lines_rate_check: "The Cult Commons rate must be between 0% and 100%.",
  sale_lines_currency_check: "Use a three-letter currency code.",
  sale_lines_shopify_line_item_id_check: "That Shopify line reference is too long.",
  sale_lines_unit_quantity_one: "A unique item is sold one at a time.",
  sale_lines_consignment_payout: "A consigned line needs what the consignor is owed.",
  sale_lines_restock_unit_only: "Only a unique item is restocked.",
  sale_lines_restock_shape: "A restock needs its date.",
  sale_refunds_amount_check: "A refund must be more than 0.",
  sale_refunds_currency_check: "Use a three-letter currency code.",
  sale_refunds_reason_check: "Give a reason, under 500 characters.",
  sale_refunds_shopify_refund_id_check: "That Shopify refund reference is too long.",
  consignment_settlements_amount_check: "A settlement must be more than 0.",
  consignment_settlements_currency_check: "Use a three-letter currency code.",
  consignment_settlements_reference_check: "Keep the reference under 200 characters.",
  consignment_settlements_notes_check: "Keep the notes under 2,000 characters.",
  settlement_lines_amount_applied_check: "Each allocation must be more than 0.",
  settlement_lines_override_reason_check: "Keep the override reason under 500 characters.",
  consignment_settlement_reversals_reason_check: "Give a reason, under 500 characters.",
  service_pay_rules_monthly_cap_check: "The monthly cap can't be below 0.",
  service_pay_rules_effective_from_check: "A pay rule starts on the first of a month.",
  payouts_amount_check: "A payment must be more than 0.",
  payouts_currency_check: "Use a three-letter currency code.",
  payouts_period_month_check: "A payment is for a whole month.",
  payouts_payee_check: "Choose who was paid.",
  payouts_payee_name_check: "Keep the name under 200 characters.",
  payouts_reference_check: "Keep the reference under 200 characters.",
  payouts_notes_check: "Keep the notes under 2,000 characters.",
  payout_reversals_reason_check: "Give a reason, under 500 characters.",
  inventory_units_consignment_item_ownership: "Only a consigned unit has a consignment record.",
  work_order_line_items_consignment_shape:
    "A consigned part needs both its consignment and what the consignor is owed.",
  work_order_line_items_consignment_inventory_only: "Only a part can come from a consignment.",
  work_order_line_items_consignor_payout_check: "The amount owed can't be negative.",
  attachments_consignment_item_internal_only:
    "Photos on a consignment item stay internal. Put listing photos on the product or unit.",
  // Labels (Phase 8)
  label_mm_not_nan: "Enter a size in millimetres.",
  label_templates_name_check: "Enter a template name under 80 characters.",
  label_templates_width_mm_check: "Labels are 20 to 150 mm wide.",
  label_templates_height_mm_check: "Labels are 15 to 150 mm high.",
  label_templates_default_is_active: "The default template must be switched on.",
  printer_profiles_name_check: "Enter a printer name under 80 characters.",
  printer_profiles_default_is_active: "The default printer must be switched on.",
  printer_profiles_adapter_available:
    "That printer type needs a hardware adapter that is not installed yet.",
  print_jobs_quantity_check: "Print 1 to 500 labels per job.",
  print_jobs_unique_quantity_check: "Print up to 10 labels per job for a unit or bike.",
  print_jobs_entity_matches_kind: "That print job is not consistent. Start a new one.",
  print_jobs_qr_payload_shape: "That print job is not consistent. Start a new one.",
  print_jobs_content_keys: "A label can only carry its public details and identifiers.",
  print_jobs_error_check: "Say what went wrong with the print, under 500 characters.",
  print_jobs_completed_check: "That print job is not consistent. Refresh and try again.",
  print_jobs_rendered_check: "That print job is not consistent. Refresh and try again.",
  // Appointments and schedule (Phase 2)
  shop_settings_singleton: "There is only one settings row.",
  shop_settings_currency_check: "Use a three-letter currency code.",
  shop_settings_slot_minutes_check:
    "The slot length must divide the day evenly (5 to 240 minutes).",
  shop_settings_capacity_check: "Capacity per slot must be between 1 and 50.",
  shop_settings_notice_check: "Minimum notice must be between 0 minutes and 7 days.",
  shop_settings_horizon_check: "Customers can book between 1 and 365 days ahead.",
  shop_settings_customer_limit_check: "Allow between 1 and 20 upcoming online bookings.",
  shop_settings_cancel_cutoff_check:
    "The online cancellation cutoff must be between 0 minutes and 7 days.",
  shop_settings_public_site_url_check: "Enter the public site's address, starting with https://.",
  shop_settings_consignment_settlement_alert_days_check: "Choose between 1 and 365 days.",
  shop_hours_interval_check: "Opening time must be before closing time.",
  shop_hours_weekday_check: "Pick a day of the week.",
  closure_overrides_range_check: "A closure ends after it starts and lasts at most 366 days.",
  closure_overrides_hours_shape: "Different opening hours need an opening and a closing time.",
  closure_overrides_reason_check: "Give a reason, under 200 characters.",
  appointment_types_name_check: "Enter a name under 80 characters.",
  appointment_types_description_check: "Keep the description under 500 characters.",
  appointment_types_duration_check: "Duration must be 5 to 480 minutes, in steps of 5.",
  appointment_types_capacity_check: "Capacity units must be between 1 and 50.",
  schedule_events_payload_object: "That schedule history entry is not consistent.",
  schedule_events_reason_check: "Keep the reason under 500 characters.",
  appointments_range_check: "An appointment ends after it starts.",
  appointments_capacity_units_check: "Capacity units must be between 1 and 50.",
  appointments_customer_note_check: "Keep the note under 1,000 characters.",
  appointments_internal_note_check: "Keep the internal note under 5,000 characters.",
  appointments_cancellation_reason_check: "Keep the reason under 500 characters.",
  appointments_status_stamps:
    "The appointment's times don't match its status. Refresh and try again.",
  appointments_cancelled_via_check:
    "The appointment's cancellation doesn't match its status. Refresh and try again.",
  appointment_events_payload_object: "That appointment history entry is not consistent.",
  appointment_events_reason_check: "Keep the reason under 500 characters.",
  // Shopify (Phase 10)
  shopify_settings_single_row: "There is only one Shopify settings row.",
  shopify_settings_shopify_location_id_format: "That is not a valid Shopify location ID.",
  shopify_settings_storefront_url_check:
    "Enter the online store's address, starting with https://, under 200 characters.",
  shopify_product_sync_origin_check: "That Shopify link is not consistent. Refresh and try again.",
  shopify_product_sync_inventory_item_format: "That is not a valid Shopify inventory item ID.",
  shopify_product_sync_handle_check: "That Shopify handle is not valid.",
  shopify_product_sync_external_no_handle:
    "A product made in Shopify keeps its own handle; BICII does not set one.",
  shopify_product_sync_last_pushed_quantity_check: "A pushed quantity can't be negative.",
  shopify_product_sync_last_pushed_price_check: "A pushed price can't be negative.",
  shopify_product_sync_desired_hash_check: "That sync record is not consistent. Sync again.",
  shopify_product_sync_api_version_check: "That Shopify API version is not valid.",
  shopify_product_sync_last_error_code_check: "That sync error is too long.",
  shopify_product_sync_last_error_check: "That sync error is too long.",
  shopify_product_sync_publish_changed_shape:
    "That sync record is not consistent. Refresh and try again.",
  integration_events_provider_check: "Only Shopify webhooks are recorded.",
  integration_events_topic_check: "That webhook has no topic.",
  integration_events_external_event_id_check: "That webhook has no id.",
  integration_events_shopify_event_id_check: "That webhook's event id is too long.",
  integration_events_shop_domain_check: "That shop domain is too long.",
  integration_events_api_version_check: "That API version is too long.",
  integration_events_subject_check: "That webhook's subject is too long.",
  integration_events_shopify_order_gid_check: "That is not a valid Shopify order ID.",
  integration_events_payload_object: "That webhook body is not a JSON object.",
  integration_events_headers_object: "That webhook's headers are not consistent.",
  integration_events_result_object: "That webhook's result is not consistent.",
  integration_events_body_sha256_check: "That webhook's checksum is not valid.",
  integration_events_body_bytes_check: "That webhook's size is not valid.",
  integration_events_delivery_count_check: "That webhook's delivery count is not valid.",
  integration_events_attempts_check: "That webhook's attempt count is not valid.",
  integration_events_outcome_check: "That webhook's outcome is not valid.",
  integration_events_last_error_code_check: "That webhook's error is too long.",
  integration_events_last_error_check: "That webhook's error is too long.",
  integration_events_last_error_detail_check: "That webhook's error is too long.",
  integration_events_correlation_id_check: "That correlation id is too long.",
  integration_events_rejected_shape: "A rejected webhook keeps no body.",
  integration_events_payload_present: "A received webhook keeps its body.",
  integration_events_processed_shape: "That webhook's processing state is not consistent.",
  integration_retry_queue_kind_shape: "That queue item is not consistent.",
  integration_retry_queue_resolved_shape:
    "That queue item is not consistent. Refresh and try again.",
  integration_retry_queue_dismiss_reason: "Give a reason to dismiss this.",
  integration_retry_queue_attempts_check: "That queue item's attempt count is not valid.",
  integration_retry_queue_max_attempts_check: "Allow between 1 and 50 attempts.",
  integration_retry_queue_last_error_code_check: "That queue item's error is too long.",
  integration_retry_queue_last_error_check: "That queue item's error is too long.",
  integration_retry_queue_resolution_reason_check: "Give a reason, under 500 characters.",
  integration_audit_events_reason_check: "Give a reason, under 500 characters.",
  integration_audit_events_payload_object: "That integration history entry is not consistent.",
  integration_audit_events_correlation_id_check: "That correlation id is too long.",
  products_shopify_product_id_format: "That is not a valid Shopify product ID.",
  products_shopify_variant_id_format: "That is not a valid Shopify variant ID.",
  customers_shopify_customer_id_format: "That is not a valid Shopify customer ID.",
  sales_shopify_order_id_format: "That is not a valid Shopify order ID.",
  sales_shopify_customer_id_format: "That is not a valid Shopify customer ID.",
  sales_shopify_shape: "Only an online sale carries Shopify references.",
  sale_lines_shopify_line_item_id_format: "That is not a valid Shopify line ID.",
  sale_lines_shopify_line_part_check: "Only a split Shopify line has a part.",
  sale_refunds_shopify_refund_id_format: "That is not a valid Shopify refund ID.",
  // Purchasing (Phase 7)
  suppliers_name_check: "Enter a supplier name under 200 characters.",
  suppliers_contact_name_check: "Keep the contact name under 200 characters.",
  suppliers_email_check: "Enter a valid email address.",
  suppliers_phone_check: "Keep the phone number under 40 characters.",
  suppliers_website_check:
    "Enter a website starting with http:// or https://, under 300 characters.",
  suppliers_account_reference_check: "Keep the account number under 100 characters.",
  suppliers_notes_check: "Keep the notes under 10,000 characters.",
  supplier_products_supplier_sku_check: "Keep the supplier's SKU under 100 characters.",
  supplier_products_lead_days_check: "Lead time must be between 0 and 365 days.",
  supplier_products_last_unit_cost_check: "Costs can't be negative.",
  supplier_products_currency_check: "Use a three-letter currency code.",
  purchase_orders_po_number_format: "An order number looks like PO-000123.",
  purchase_orders_supplier_reference_check: "Keep the supplier's reference under 100 characters.",
  purchase_orders_currency_check: "Use a three-letter currency code.",
  purchase_orders_notes_check: "Keep the notes under 2,000 characters.",
  purchase_orders_cancellation_reason_check: "Keep the reason under 500 characters.",
  purchase_orders_submitted_shape:
    "The order's dates don't match its status. Refresh and try again.",
  purchase_orders_received_shape:
    "The order's dates don't match its status. Refresh and try again.",
  purchase_orders_cancelled_shape: "A cancelled order needs the time and the reason.",
  purchase_order_lines_quantity_ordered_check: "Order between 1 and 100,000 units.",
  purchase_order_lines_unit_cost_check: `Unit cost must be between ${formatMoney("0")} and ${formatMoney("99999.99")}.`,
  purchase_order_lines_currency_check: "Use a three-letter currency code.",
  purchase_order_lines_notes_check: "Keep the line notes under 500 characters.",
  purchase_order_events_payload_object: "That order history entry is not consistent.",
  purchase_order_events_reason_check: "Keep the reason under 500 characters.",
  purchase_receipts_reference_check: "Keep the delivery note reference under 100 characters.",
  purchase_receipts_notes_check: "Keep the notes under 2,000 characters.",
  purchase_receipt_lines_quantity_received_check: "Receive between 1 and 100,000 units.",
  purchase_receipt_lines_unit_cost_actual_check: `Unit cost must be between ${formatMoney("0")} and ${formatMoney("99999.99")}.`,
  purchase_receipt_lines_currency_check: "Use a three-letter currency code.",
  inventory_movements_purchase_received_has_receipt_line:
    "Stock from a supplier is received through its purchase order.",
  // Indent parts and quotes (Phase 13): the RPCs check these first; the
  // constraints are the last line of defence.
  job_part_requests_kind_source: "A proposed item is either a part or a service.",
  job_part_requests_description_check: "Keep the name under 200 characters.",
  job_part_requests_quantity_check: "Add between 1 and 999 (whole numbers for parts).",
  job_part_requests_currency_check: "Use a three-letter currency code.",
  job_part_requests_service_no_purchase: "A service has no supplier, cost or purchase order.",
  job_part_requests_ordered_has_line: "An ordered part must be on a purchase order.",
  job_part_requests_fitted_has_line: "A fitted item must be on the job.",
  job_part_requests_cancelled_has_reason: "Say why it is cancelled.",
  job_part_requests_cancel_reason_check: "Keep the reason under 500 characters.",
  // D149a: fit_part_bought_outside checks these first.
  job_part_requests_outside_purchase_shape:
    "Only a fitted part can be marked bought outside BICII.",
  inventory_movements_outside_purchase_shape:
    "That stock change is not consistent. Refresh and try again.",
  quotes_token_hash_length: "That quote link is not valid.",
  quotes_currency_check: "Use a three-letter currency code.",
  quotes_answered_fields: "An answered quote needs the name of who answered.",
  quotes_withdrawn_fields: "A withdrawn quote needs the time it was withdrawn.",
  quotes_answered_name_check: "Type your name (up to 100 characters).",
  quote_items_decision_check: "Approve or decline each item.",
  // Stripe payments (Phase 14 step 1): the RPCs write only Stripe's
  // projected data; the constraints are the last line of defence.
  stripe_events_rejected_shape: "A rejected Stripe delivery keeps no body.",
  stripe_events_event_id_shape: "Only a verified Stripe webhook carries an event id.",
  stripe_events_event_id_check: "That is not a valid Stripe event id.",
  stripe_events_payload_check: "A recorded Stripe event keeps its allow-listed copy.",
  stripe_events_headers_check: "That Stripe delivery's headers are not consistent.",
  stripe_events_evidence_check: "A Stripe webhook keeps its size and checksum.",
  stripe_events_body_sha256_check: "That Stripe delivery's checksum is not valid.",
  stripe_events_body_bytes_check: "That Stripe delivery's size is not valid.",
  stripe_events_event_type_check: "That Stripe event has no type.",
  stripe_events_api_version_check: "That Stripe API version is too long.",
  stripe_events_object_check: "That Stripe object's id is too long.",
  stripe_events_delivery_count_check: "That Stripe delivery's count is not valid.",
  stripe_events_decided_check: "That Stripe event's decision is not consistent.",
  stripe_events_outcome_check: "That Stripe event's outcome is not valid.",
  stripe_events_correlation_id_check: "That correlation id is too long.",
  payments_kind_quote: "A deposit belongs to a quote; a balance does not.",
  payments_amount_check: `A payment must be between ${formatMoney("0.50")} and ${formatMoney("999999.99")}.`,
  payments_currency_check: "Online payments are in Singapore dollars.",
  // D273: Stripe fee facts (written only by record_stripe_read's apply).
  stripe_payment_fees_txn_check: "Stripe sent a balance transaction BICII could not read.",
  stripe_payment_fees_charge_check: "Stripe sent a charge BICII could not read.",
  stripe_payment_fees_amounts_check: "A Stripe fee can't be negative or less than the tax on it.",
  stripe_payment_fees_currency_check: "Stripe fees are recorded in Singapore dollars only.",
  // D274: Shopify fee facts (written only by record_shopify_fee_read's apply).
  shopify_sale_fees_order_check: "Shopify sent an order BICII could not read.",
  shopify_sale_fees_basis_check: "A Shopify fee needs a known basis.",
  shopify_sale_fees_amounts_check: "A Shopify fee can't be negative.",
  shopify_sale_fees_zero_check: "An order with no Shopify Payments charge has no Shopify fee.",
  shopify_sale_fees_currency_check: "Shopify fees are recorded in Singapore dollars only.",
  shopify_sale_fees_transactions_check: "Shopify sent transactions BICII could not read.",
  shopify_sale_fees_api_version_check: "Shopify sent an API version BICII could not read.",
  payments_amount_received_check: "The amount received can't be negative.",
  payments_refunded_amount_check: "The amount refunded can't be negative.",
  payments_paid_shape: "A paid payment needs the time Stripe confirmed it.",
  payments_closed_shape: "A failed or expired payment needs the time it closed.",
  payments_session_id_check: "That is not a valid Stripe Checkout session id.",
  payments_payment_intent_id_check: "That is not a valid Stripe payment id.",
  payment_refunds_refund_id_check: "That is not a valid Stripe refund id.",
  payment_refunds_payment_intent_id_check: "That is not a valid Stripe payment id.",
  payment_refunds_amount_check: "A refund must be more than zero.",
  payment_refunds_currency_check: "Use a three-letter currency code.",
  payment_refunds_text_check: "That refund's reason is too long.",
  // Booking emails (D163). Only the RPCs and the sender write these.
  shop_settings_booking_alert_staff_ids_check: "Choose at most 10 staff members.",
  shop_settings_booking_alert_emails_check: "List at most 10 other addresses.",
  appointment_notices_claim: "A claimed email needs its claim token and time.",
  appointment_notices_cancelled_by: "Only a cancellation email says who cancelled.",
  appointment_notices_reason_shop_only: "Only the shop's cancellation alert carries a reason.",
  appointment_notices_sent_at: "Only a sent email has a sent time.",
  // Indent deposits (Phase 14 step 2, D151, D157, D158).
  shop_settings_indent_deposit_percent_check: "Choose a deposit from 0 to 100%.",
  quotes_deposit_percent_check: "Choose a deposit from 0 to 100%.",
  quotes_deposit_amount_check: `A deposit must be between ${formatMoney("0.50")} and ${formatMoney("999999.99")}.`,
  quotes_deposit_shape: "Only an answered quote in Singapore dollars asks a deposit.",
  // Counter payments (Phase 14 step 3, D161).
  counter_payments_kind_quote: "A deposit belongs to a quote; a payment towards the bill doesn't.",
  counter_payments_amount_check: `A counter payment must be more than ${formatMoney("0")} and at most ${formatMoney("999999.99")}.`,
  counter_payments_currency_check: "Counter payments are recorded in Singapore dollars only.",
  counter_payments_reference_check: "Keep the reference under 200 characters.",
  counter_payments_note_check: "Keep the note under 2,000 characters.",
  counter_payment_voids_reason_check: "Give a reason, under 500 characters.",
  // D270: a counter payment's review is set whole, once.
  counter_payments_review_check: "That review is incomplete. Reload and press Looks right again.",
  // Balance links (Phase 14 step 3, D156).
  balance_links_token_hash_length: "That payment link is not valid.",
  balance_links_valid_days_check: "A payment link is valid for 1 to 30 days.",
  balance_links_amount_check: `A payment link asks between ${formatMoney("0.50")} and ${formatMoney("999999.99")}.`,
  balance_links_withdrawn_reason_check: "That is not a reason a payment link is withdrawn.",
  balance_links_withdrawn_shape: "A withdrawn payment link needs its time and reason.",
  balance_links_replaced_shape: "Only a replaced payment link names the link that replaced it.",
  payments_balance_link_kind: "Only a balance payment comes from a payment link.",
};

/**
 * Foreign-key violations (23503) whose generic text would mislead: a row
 * still refers to the one being removed, so "no longer exists" is wrong.
 */
const FOREIGN_KEY_ERRORS: Record<string, string> = {
  // Backstop of remove_purchase_order_line's purchase_line_has_job_parts.
  job_part_requests_purchase_order_line_id_fkey:
    "Customer jobs ordered parts on this line, so it stays. Lower its quantity instead.",
};

/** Other fixed SQLSTATEs our RPCs raise on purpose. */
const SQLSTATE_ERRORS: Record<string, Pick<MappedError, "message" | "kind">> = {
  "42501": { message: FORBIDDEN_ERROR, kind: "forbidden" },
  P0002: { message: "That record no longer exists. Refresh and try again.", kind: "not_found" },
  "55000": {
    // Raised by staff_keep_an_active_admin: the only 55000 we use so far.
    message: "The shop must keep at least one active admin.",
    kind: "conflict",
  },
  "40001": { message: "Someone else changed this at the same time. Try again.", kind: "conflict" },
  "40P01": { message: "Someone else changed this at the same time. Try again.", kind: "conflict" },
  "22004": { message: "Some required values are missing.", kind: "invalid" },
  "22023": { message: "Some values are not allowed.", kind: "invalid" },
  "22P02": { message: "Some values are not in the right format.", kind: "invalid" },
  "22003": { message: "That amount is too large.", kind: "invalid" },
  // Exclusion constraints (Phase 2: closure_overrides_custom_hours_no_overlap,
  // the backstop of closure_custom_hours_overlap).
  "23P01": { message: "That overlaps with another entry.", kind: "conflict" },
};

/** Constraint name from the error, or parsed from Postgres's message. */
export function constraintOf(error: DbErrorLike): string | undefined {
  if (error.constraint) return error.constraint;
  const match = /constraint "([^"]+)"/.exec(error.message ?? "");
  return match?.[1];
}

function isDbErrorLike(error: unknown): error is DbErrorLike {
  return typeof error === "object" && error !== null && ("code" in error || "message" in error);
}

/** Job numbers (J-######) in a refusal's detail, in order, each once. */
function jobNumbersIn(detail: string | null | undefined): string[] {
  return [...new Set((detail ?? "").match(/\bJ-[0-9]{6}\b/g) ?? [])];
}

/** "J-000101", "J-000101 and J-000102", "J-000101, J-000102 and J-000103". */
function listOf(items: string[]): string {
  return items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * Business refusals whose message names something from the exception's
 * detail. The detail itself is never echoed: each entry takes only tokens
 * of a known, safe shape out of it (here job numbers) and returns null to
 * keep the fixed text of BUSINESS_ERRORS.
 */
const BUSINESS_DETAIL_ERRORS: Record<string, (detail: string | null | undefined) => string | null> =
  {
    // A-21: cancel_purchase_order and remove_purchase_order_line list the
    // waiting jobs in the detail. Those parts have not arrived, so Fit is
    // not offered on the job: receiving or cancelling them is what clears it.
    purchase_order_has_indent_requests: (detail) => {
      const jobs = jobNumbersIn(detail);
      if (jobs.length === 0) return null;
      return jobs.length === 1
        ? `Job ${jobs[0]} is waiting for a part on this order that has not arrived. Receive the part, or cancel it on that job, then try again.`
        : `Jobs ${listOf(jobs)} are waiting for parts on this order that have not arrived. Receive the parts, or cancel them on those jobs, then try again.`;
    },
  };

export function mapDbError(error: unknown): MappedError {
  if (!isDbErrorLike(error) || typeof error.code !== "string" || error.code === "") {
    return { message: GENERIC_ERROR, kind: "unknown" };
  }
  const code = error.code;

  if (code === "P0001") {
    const reason = (error.message ?? "").trim();
    const fixed = BUSINESS_ERRORS[reason];
    const known = fixed ? (BUSINESS_DETAIL_ERRORS[reason]?.(error.details) ?? fixed) : undefined;
    return known
      ? { message: known, kind: "business", code, reason }
      : { message: GENERIC_ERROR, kind: "unknown", code, reason: reason || undefined };
  }

  if (code === "23505") {
    const constraint = constraintOf(error);
    return {
      message: (constraint && UNIQUE_ERRORS[constraint]) ?? "That already exists.",
      kind: "duplicate",
      code,
      reason: constraint,
    };
  }

  if (code === "23514") {
    const constraint = constraintOf(error);
    return {
      message: (constraint && CHECK_ERRORS[constraint]) ?? "Some values are not allowed.",
      kind: "invalid",
      code,
      reason: constraint,
    };
  }

  if (code === "23503") {
    const constraint = constraintOf(error);
    return {
      message:
        (constraint && FOREIGN_KEY_ERRORS[constraint]) ??
        "That refers to something that no longer exists.",
      kind: "invalid",
      code,
      reason: constraint,
    };
  }
  if (code === "23502") {
    return { message: "Some required values are missing.", kind: "invalid", code };
  }

  const fixed = SQLSTATE_ERRORS[code];
  if (fixed) return { ...fixed, code };

  // PostgREST's own errors: PGRST301 (JWT expired/invalid) and friends.
  if (code === "PGRST301" || code === "PGRST302") {
    return { message: "Your session has expired. Sign in again.", kind: "forbidden", code };
  }
  // Connection problems surface as fetch errors without a SQLSTATE; 08xxx
  // and 57P0x when the database itself is going away.
  if (code.startsWith("08") || code.startsWith("57P")) {
    return {
      message: "The database is unavailable. Try again shortly.",
      kind: "unavailable",
      code,
    };
  }

  return { message: GENERIC_ERROR, kind: "unknown", code };
}

/** A PostgREST error rethrown with its fields intact (`throw new DbError(error)`). */
export class DbError extends Error implements DbErrorLike {
  code?: string;
  details?: string | null;
  hint?: string | null;
  constructor(error: DbErrorLike) {
    super(error.message ?? "database error");
    this.name = "DbError";
    this.code = error.code;
    this.details = error.details ?? error.detail ?? null;
    this.hint = error.hint ?? null;
  }
}

/** `{ data, error }` -> data, or throw DbError. */
export function unwrap<T>(result: { data: T; error: DbErrorLike | null }): T {
  if (result.error) throw new DbError(result.error);
  return result.data;
}
