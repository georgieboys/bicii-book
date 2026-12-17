set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- D127 SHOP SUGGESTIONS (the owner, 2026-12-17): on bicii.sg/shops, the
-- bike shop directory, a rider or a shop owner can suggest a new shop or a
-- correction to a listing. The Suggest links and /shops/suggest are public;
-- signed out, the page offers "Sign in to suggest" (back to the form after
-- sign-in), and the form shows only when signed in. Only a signed-in BICII
-- account can submit. Suggestions are stored here and
-- reviewed by staff in the Admin; nothing is published automatically (the
-- directory is content in the public site's repository). PLAN §6 D127;
-- ADR-023; DATA-MODEL §11 "Shop suggestions"; R-138.
--
--   private.shop_suggestions   one row per suggestion: who (auth user), what
--                              (kind, shop slug, shop name, details) and the
--                              review (status new | done | dismissed,
--                              reviewed_at, reviewed_by). In `private`, RLS
--                              on with no policy and no grants: only the
--                              functions below read or write it.
--   submit_shop_suggestion     the public site's call (authenticated only):
--                              validates, applies the per-user limit (10 in
--                              24 hours) and inserts. Returns the new id.
--   list_shop_suggestions      admins and managers: newest first, optional
--                              status filter, with the submitter's customer
--                              record (when linked) and login email.
--   review_shop_suggestion     admins and managers: mark done or dismissed.
--
-- Errors (DATA-MODEL §16): not signed in is 42501 'not_signed_in'; business
-- refusals are P0001 'shop_suggestion_invalid' and 'shop_suggestion_limit';
-- an unknown id on review is P0002 'shop_suggestion_not_found'.

create table private.shop_suggestions (
  id uuid primary key default gen_random_uuid(),
  -- The submitter's login. A deleted login takes its suggestions with it.
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('new', 'correction')),
  shop_slug text check (shop_slug ~ '^[a-z0-9-]{1,80}$'),
  shop_name text not null check (
    shop_name = pg_catalog.btrim(shop_name, E' \t\r\n') and pg_catalog.char_length(shop_name) between 1 and 120
  ),
  details text not null check (
    details = pg_catalog.btrim(details, E' \t\r\n') and pg_catalog.char_length(details) between 10 and 2000
  ),
  status text not null default 'new' check (status in ('new', 'done', 'dismissed')),
  created_at timestamptz not null default pg_catalog.now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.staff (id) on delete restrict,
  check (kind = 'new' or shop_slug is not null),
  check ((status = 'new') = (reviewed_at is null) and (reviewed_at is null) = (reviewed_by is null))
);

comment on table private.shop_suggestions is
  'D127: suggestions for the public site''s bike shop directory (a new shop or a correction to a listing) from signed-in accounts, for staff review. Written only by submit_shop_suggestion and review_shop_suggestion; read only through list_shop_suggestions. Free text from the public: never published as it is (R-138).';

create index shop_suggestions_user_created_idx on private.shop_suggestions (user_id, created_at desc);
create index shop_suggestions_status_created_idx on private.shop_suggestions (status, created_at desc);

alter table private.shop_suggestions enable row level security;

revoke all on table private.shop_suggestions from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- submit_shop_suggestion (the public site)
-- ---------------------------------------------------------------------------
create function public.submit_shop_suggestion(
  kind text,
  shop_slug text,
  shop_name text,
  details text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k text := submit_shop_suggestion.kind;
  slug text := nullif(pg_catalog.btrim(submit_shop_suggestion.shop_slug, E' \t\r\n'), '');
  v_name text := pg_catalog.btrim(submit_shop_suggestion.shop_name, E' \t\r\n');
  body text := pg_catalog.btrim(submit_shop_suggestion.details, E' \t\r\n');
  recent integer;
  new_id uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;

  if k is null or k not in ('new', 'correction') then
    raise exception using errcode = 'P0001', message = 'shop_suggestion_invalid',
      detail = 'kind must be new or correction.';
  end if;
  if k = 'correction' and slug is null then
    raise exception using errcode = 'P0001', message = 'shop_suggestion_invalid',
      detail = 'A correction names the listing (shop_slug).';
  end if;
  if slug is not null and slug !~ '^[a-z0-9-]{1,80}$' then
    raise exception using errcode = 'P0001', message = 'shop_suggestion_invalid',
      detail = 'shop_slug is 1 to 80 lower-case letters, digits or hyphens.';
  end if;
  if v_name is null or pg_catalog.char_length(v_name) not between 1 and 120 then
    raise exception using errcode = 'P0001', message = 'shop_suggestion_invalid',
      detail = 'shop_name is 1 to 120 characters.';
  end if;
  if body is null or pg_catalog.char_length(body) not between 10 and 2000 then
    raise exception using errcode = 'P0001', message = 'shop_suggestion_invalid',
      detail = 'details is 10 to 2000 characters.';
  end if;

  -- One submitter at a time, so concurrent calls cannot pass the limit together.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('bicii.shop_suggestions.' || me::text)
  );
  select pg_catalog.count(*) into recent
  from private.shop_suggestions s
  where s.user_id = me and s.created_at > pg_catalog.now() - interval '24 hours';
  if recent >= 10 then
    raise exception using errcode = 'P0001', message = 'shop_suggestion_limit',
      detail = 'At most 10 suggestions in 24 hours.';
  end if;

  insert into private.shop_suggestions (user_id, kind, shop_slug, shop_name, details)
  values (me, k, slug, v_name, body)
  returning id into new_id;
  return new_id;
end;
$$;

comment on function public.submit_shop_suggestion(text, text, text, text) is
  'D127: a signed-in account (any authenticated login; 42501 not_signed_in without one) suggests a new shop (kind new, shop_slug optional) or a correction to a listing (kind correction, shop_slug required) for bicii.sg/shops. shop_slug ^[a-z0-9-]{1,80}$ (blank = none), shop_name 1-120 and details 10-2000 characters after trimming spaces, tabs and line breaks at both ends, else P0001 shop_suggestion_invalid; more than 10 by the same login in 24 hours: P0001 shop_suggestion_limit. Stores the trimmed values with status new and returns the id. Nothing is published.';

revoke all on function public.submit_shop_suggestion(text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.submit_shop_suggestion(text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Staff review (admins and managers)
-- ---------------------------------------------------------------------------
create function public.list_shop_suggestions(p_status text default null, p_limit integer default 200)
returns table (
  id uuid,
  kind text,
  shop_slug text,
  shop_name text,
  details text,
  status text,
  created_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by_name text,
  submitter_customer_id uuid,
  submitter_name text,
  submitter_email text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin_or_manager();
  if list_shop_suggestions.p_status is not null
     and list_shop_suggestions.p_status not in ('new', 'done', 'dismissed') then
    raise exception 'p_status must be new, done or dismissed' using errcode = '22023';
  end if;
  return query
    select s.id,
           s.kind,
           s.shop_slug,
           s.shop_name,
           s.details,
           s.status,
           s.created_at,
           s.reviewed_at,
           st.display_name,
           c.id,
           case when c.id is null then null
                else private.customer_label(c.first_name, c.last_name, c.display_name, c.email::text, c.phone)
           end,
           u.email::text
    from private.shop_suggestions s
    left join auth.users u on u.id = s.user_id
    left join public.customers c on c.auth_user_id = s.user_id
    left join public.staff st on st.id = s.reviewed_by
    where list_shop_suggestions.p_status is null or s.status = list_shop_suggestions.p_status
    order by s.created_at desc, s.id desc
    limit greatest(1, least(coalesce(list_shop_suggestions.p_limit, 200), 500));
end;
$$;

comment on function public.list_shop_suggestions(text, integer) is
  'D127: active admins and managers (42501 otherwise) list shop suggestions newest first, all or one status (new, done, dismissed; 22023 otherwise), at most p_limit (1-500, default 200). Each with the submitter''s customer record (id and label) when their login is linked to one, their login email, and who reviewed it.';

revoke all on function public.list_shop_suggestions(text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.list_shop_suggestions(text, integer) to authenticated;

create function public.review_shop_suggestion(p_id uuid, p_status text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  actor uuid := private.require_admin_or_manager();
begin
  if review_shop_suggestion.p_id is null then
    raise exception 'p_id is required' using errcode = '22004';
  end if;
  if review_shop_suggestion.p_status is null
     or review_shop_suggestion.p_status not in ('done', 'dismissed') then
    raise exception 'p_status must be done or dismissed' using errcode = '22023';
  end if;
  if not exists (select 1 from private.shop_suggestions s where s.id = review_shop_suggestion.p_id) then
    raise exception using errcode = 'P0002', message = 'shop_suggestion_not_found',
      detail = 'That suggestion does not exist.';
  end if;
  -- The same status again changes nothing; the other one replaces it.
  update private.shop_suggestions s
  set status = review_shop_suggestion.p_status,
      reviewed_at = pg_catalog.now(),
      reviewed_by = actor
  where s.id = review_shop_suggestion.p_id
    and s.status <> review_shop_suggestion.p_status;
end;
$$;

comment on function public.review_shop_suggestion(uuid, text) is
  'D127: an active admin or manager (42501 otherwise) marks a shop suggestion done or dismissed (22023 for any other status), setting reviewed_at and reviewed_by. The same status again changes nothing; P0002 shop_suggestion_not_found for an unknown id.';

revoke all on function public.review_shop_suggestion(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.review_shop_suggestion(uuid, text) to authenticated;
