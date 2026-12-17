-- GIL Content Calendar, sixteenth migration: the media contacts list, for the media team.
-- Runs after 20261213000100_calendar_events.sql. Run it once. It adds one table and three
-- functions: no post, event, request, sign-in, or setting changes.
--
-- What changes
-- * Media contacts (cal_contacts): the outlets the chapter pitches, each with its desk or editor,
--   phone, website, beats, priority tier, pitch notes, and how far its details were confirmed the
--   last time someone checked. The Contacts tab on calendar.html shows the list to the media team.
--
-- Who can do what
-- * The media team reads the list, adds, changes, and removes contacts, and imports a spreadsheet.
-- * No one else reads or writes it. Committee chairs, Brothers on the media committee, other
--   Brothers, and visitors get nothing: the list holds other people's contact details.
--
-- Design notes
-- * The table is read under row level security and written only through the SECURITY DEFINER
--   functions below, the way the brother directory is. No API role has a direct write on it.
-- * The list itself never goes into the repository, which is public. It comes in through the
--   page's Import, from the chapter's workbook.
-- * An outlet's name is its key: no two rows share one, whatever the capitals. An import updates
--   the rows whose names match and adds the rest.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

-- One outlet the chapter pitches. emails holds one address or several, as the workbook writes
-- them. tier is the playbook's priority: A, B, or C. status says how far the row was confirmed the
-- last time someone checked it (checked_on), check_notes what he found, and source the page he
-- read. updated_by is the media team login that last saved the row.
create table public.cal_contacts (
  id uuid primary key default gen_random_uuid(),
  outlet text not null check (char_length(outlet) between 2 and 120),
  kind text check (kind is null or char_length(kind) <= 120),
  reach text check (reach is null or char_length(reach) <= 120),
  emails text check (emails is null or char_length(emails) <= 300),
  phone text check (phone is null or char_length(phone) <= 60),
  website text check (website is null or (website ~* '^https?://\S+$' and char_length(website) <= 300)),
  pitch_notes text check (pitch_notes is null or char_length(pitch_notes) <= 1000),
  tier text check (tier is null or tier in ('A', 'B', 'C')),
  black_owned boolean not null default false,
  beats text check (beats is null or char_length(beats) <= 300),
  x_url text check (x_url is null or (x_url ~* '^https?://\S+$' and char_length(x_url) <= 300)),
  instagram_url text check (instagram_url is null or (instagram_url ~* '^https?://\S+$' and char_length(instagram_url) <= 300)),
  facebook_url text check (facebook_url is null or (facebook_url ~* '^https?://\S+$' and char_length(facebook_url) <= 300)),
  status text not null default 'unchecked' check (status in ('verified', 'partly', 'unconfirmed', 'unchecked')),
  checked_on date,
  check_notes text check (check_notes is null or char_length(check_notes) <= 2000),
  source text check (source is null or char_length(source) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create unique index cal_contacts_outlet_idx on public.cal_contacts (lower(outlet));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- A field of plain text, tidied, or an error that names the field and its limit.
create or replace function cal_private.contact_text(p text, p_max int, p_what text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := cal_private.clean(p);
begin
  if v is not null and char_length(v) > p_max then
    raise exception 'Keep the % to % characters.', p_what, p_max;
  end if;
  return v;
end;
$$;

-- A link, tidied. A bare address such as example.org gets https:// in front. A dash that stands
-- for "none" in a spreadsheet (a hyphen, chr(8211), or chr(8212)) counts as empty.
create or replace function cal_private.contact_link(p text, p_what text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := cal_private.clean(p);
begin
  if v is null or v in ('-', chr(8211), chr(8212), 'n/a', 'N/A') then
    return null;
  end if;
  if v !~* '^https?://' and v ~* '^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(/\S*)?$' then
    v := 'https://' || v;
  end if;
  if v !~* '^https?://\S+$' or char_length(v) > 300 then
    raise exception 'The % must be a link, like https://example.org.', p_what;
  end if;
  return v;
end;
$$;

-- Reads a contact from a form or a spreadsheet row. cur carries the current values: a field the
-- payload leaves out keeps what it had.
create or replace function cal_private.contact_from_json(p jsonb, cur public.cal_contacts)
returns public.cal_contacts
language plpgsql
stable
set search_path = ''
as $$
declare
  c public.cal_contacts := cur;
  has text[];
  v text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'Fill in the form.';
  end if;
  has := array(select jsonb_object_keys(p));

  if 'outlet' = any (has) then c.outlet := cal_private.clean(p ->> 'outlet'); end if;
  if c.outlet is null or char_length(c.outlet) < 2 then
    raise exception 'Give the outlet a name.';
  end if;
  if char_length(c.outlet) > 120 then
    raise exception 'Keep the outlet''s name to 120 characters.';
  end if;

  if 'kind' = any (has) then c.kind := cal_private.contact_text(p ->> 'kind', 120, 'type'); end if;
  if 'reach' = any (has) then c.reach := cal_private.contact_text(p ->> 'reach', 120, 'borough or reach'); end if;
  if 'emails' = any (has) then
    v := cal_private.contact_text(p ->> 'emails', 300, 'email addresses');
    c.emails := case when v in ('-', chr(8211), chr(8212)) then null else v end;
  end if;
  if 'phone' = any (has) then c.phone := cal_private.contact_text(p ->> 'phone', 60, 'phone number'); end if;
  if 'website' = any (has) then c.website := cal_private.contact_link(p ->> 'website', 'website'); end if;
  if 'pitch_notes' = any (has) then c.pitch_notes := cal_private.contact_text(p ->> 'pitch_notes', 1000, 'pitch notes'); end if;
  if 'tier' = any (has) then
    v := upper(cal_private.clean(p ->> 'tier'));
    if v is not null and v not in ('A', 'B', 'C') then
      raise exception 'The tier is A, B, or C.';
    end if;
    c.tier := v;
  end if;
  if 'black_owned' = any (has) then
    c.black_owned := coalesce(lower(cal_private.clean(p ->> 'black_owned')) in ('true', 't', 'yes', 'y', '1'), false);
  end if;
  if 'beats' = any (has) then c.beats := cal_private.contact_text(p ->> 'beats', 300, 'beats'); end if;
  if 'x_url' = any (has) then c.x_url := cal_private.contact_link(p ->> 'x_url', 'X link'); end if;
  if 'instagram_url' = any (has) then c.instagram_url := cal_private.contact_link(p ->> 'instagram_url', 'Instagram link'); end if;
  if 'facebook_url' = any (has) then c.facebook_url := cal_private.contact_link(p ->> 'facebook_url', 'Facebook link'); end if;
  if 'status' = any (has) then
    v := coalesce(lower(cal_private.clean(p ->> 'status')), 'unchecked');
    if v not in ('verified', 'partly', 'unconfirmed', 'unchecked') then
      raise exception 'Choose a status from the list.';
    end if;
    c.status := v;
  end if;
  if 'checked_on' = any (has) then
    v := cal_private.clean(p ->> 'checked_on');
    if v is null then
      c.checked_on := null;
    else
      if v !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'Write the date checked as 2026-11-19.';
      end if;
      begin
        c.checked_on := v::date;
      exception when others then
        raise exception 'Write the date checked as 2026-11-19.';
      end;
      if c.checked_on > (cal_private.clock() at time zone 'America/New_York')::date + 1 then
        raise exception 'The date checked is in the future.';
      end if;
    end if;
  end if;
  if 'check_notes' = any (has) then c.check_notes := cal_private.contact_text(p ->> 'check_notes', 2000, 'notes from the check'); end if;
  if 'source' = any (has) then c.source := cal_private.contact_text(p ->> 'source', 500, 'source'); end if;
  return c;
end;
$$;

create or replace function cal_private.contact_touch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := cal_private.clock();
  new.updated_by := (select auth.uid());
  if tg_op = 'INSERT' then
    new.created_at := new.updated_at;
  else
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

create trigger cal_contacts_touch
before insert or update on public.cal_contacts
for each row execute function cal_private.contact_touch();

-- ---------------------------------------------------------------------------
-- Row level security: the media team reads the list. Everything is written through functions.
-- ---------------------------------------------------------------------------

alter table public.cal_contacts enable row level security;

create policy "the media team reads the media contacts"
  on public.cal_contacts for select to authenticated using ((select cal_private.is_staff()));

-- ---------------------------------------------------------------------------
-- Media team
-- ---------------------------------------------------------------------------

-- Adds (p_id null) or changes a contact. A change that leaves every field as it was writes
-- nothing, so the row keeps when it was last changed and by whom.
create or replace function public.cal_contact_save(p_id uuid, p jsonb)
returns public.cal_contacts
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur public.cal_contacts;
  c public.cal_contacts;
begin
  perform cal_private.assert_staff();
  if p_id is not null then
    select * into cur from public.cal_contacts where id = p_id for update;
    if not found then
      raise exception 'That contact is no longer on the list.';
    end if;
  else
    cur.black_owned := false;
    cur.status := 'unchecked';
  end if;
  c := cal_private.contact_from_json(p, cur);
  if exists (select 1 from public.cal_contacts x where lower(x.outlet) = lower(c.outlet) and (p_id is null or x.id <> p_id)) then
    raise exception '% is already on the list.', c.outlet;
  end if;
  if p_id is null then
    insert into public.cal_contacts (
      outlet, kind, reach, emails, phone, website, pitch_notes, tier, black_owned, beats, x_url, instagram_url, facebook_url,
      status, checked_on, check_notes, source)
    values (
      c.outlet, c.kind, c.reach, c.emails, c.phone, c.website, c.pitch_notes, c.tier, c.black_owned, c.beats, c.x_url,
      c.instagram_url, c.facebook_url, c.status, c.checked_on, c.check_notes, c.source)
    returning * into c;
  elsif c is not distinct from cur then
    return cur;
  else
    update public.cal_contacts
    set outlet = c.outlet, kind = c.kind, reach = c.reach, emails = c.emails, phone = c.phone, website = c.website,
        pitch_notes = c.pitch_notes, tier = c.tier, black_owned = c.black_owned, beats = c.beats, x_url = c.x_url,
        instagram_url = c.instagram_url, facebook_url = c.facebook_url, status = c.status, checked_on = c.checked_on,
        check_notes = c.check_notes, source = c.source
    where id = p_id
    returning * into c;
  end if;
  return c;
end;
$$;

create or replace function public.cal_contact_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform cal_private.assert_staff();
  delete from public.cal_contacts where id = p_id;
  if not found then
    raise exception 'That contact is no longer on the list.';
  end if;
end;
$$;

-- Imports rows from a spreadsheet: [{outlet, kind, reach, ...}]. A row whose outlet is already on
-- the list updates the fields it carries, and the row keeps its own spelling of the name. The
-- rest are added. A row that matches the list already is left as it is. One row that cannot be
-- saved stops the whole import, and the message names it.
-- Returns {added, updated, unchanged}.
create or replace function public.cal_contacts_import(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  cur public.cal_contacts;
  nxt public.cal_contacts;
  v_added int := 0;
  v_updated int := 0;
  v_same int := 0;
  v_n int := 0;
begin
  perform cal_private.assert_staff();
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Nothing to import.';
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception 'Import at most 500 rows at a time.';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_n := v_n + 1;
    begin
      if jsonb_typeof(r) <> 'object' then
        raise exception 'This row is not a contact.';
      end if;
      select x.* into cur from public.cal_contacts x where lower(x.outlet) = lower(cal_private.clean(r ->> 'outlet'));
      if found then
        nxt := public.cal_contact_save(cur.id, r - 'outlet');
        if nxt is distinct from cur then
          v_updated := v_updated + 1;
        else
          v_same := v_same + 1;
        end if;
      else
        perform public.cal_contact_save(null, r);
        v_added := v_added + 1;
      end if;
    exception when others then
      raise exception 'Row % (%): %', v_n, coalesce(cal_private.clean(r ->> 'outlet'), 'no outlet name'), sqlerrm;
    end;
  end loop;
  return jsonb_build_object('added', v_added, 'updated', v_updated, 'unchanged', v_same);
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on public.cal_contacts from anon, authenticated;
grant select on public.cal_contacts to authenticated;
grant all on public.cal_contacts to service_role;

revoke execute on function
  cal_private.contact_text(text, int, text), cal_private.contact_link(text, text),
  cal_private.contact_from_json(jsonb, public.cal_contacts), cal_private.contact_touch()
  from public, anon, authenticated;

revoke execute on function
  public.cal_contact_save(uuid, jsonb), public.cal_contact_delete(uuid), public.cal_contacts_import(jsonb)
  from public, anon;

grant execute on function
  public.cal_contact_save(uuid, jsonb), public.cal_contact_delete(uuid), public.cal_contacts_import(jsonb)
  to authenticated;
