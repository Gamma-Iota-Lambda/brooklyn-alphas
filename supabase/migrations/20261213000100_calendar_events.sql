-- GIL Content Calendar, fifteenth migration: events on the calendar, coverage by the media
-- committee, and assigning posts and events.
-- Runs after 20261120000100_photo_drop_large_videos.sql. Run it once. It adds to what is there:
-- no post, request, sign-in, or setting changes.
--
-- What changes
-- * Events. Committee chairs and the media team add the chapter's events (cal_events): a date,
--   times and a place when they are known, the committee, details, and a link. An event shows on
--   the calendar right away, with no review. A chair changes and removes the events he added; the
--   media team changes and removes any. Every Brother who is signed in sees them.
-- * Coverage. Whoever adds an event says whether it needs the media committee to shoot it:
--   photos, video, or both, with a note.
-- * The media committee is the media team (the email logins) plus the Brothers the media team
--   marks in Manage access (cal_members.media). A marked Brother keeps signing in with his name
--   and PIN and gets no media team powers. The mark means only that work can be assigned to him.
-- * Assignments. The media team assigns posts and events to people on the media committee
--   (cal_assignments). More than one person can be on a post or an event. Everyone who is signed
--   in sees who has what.
-- * Emails, through Resend with pg_net, the same path as request emails. The media team hears
--   when an upcoming event needs coverage, at most once a day for each event. A person hears when
--   something is assigned to him, and when an event assigned to him moves or comes off the
--   calendar.
--
-- Design notes
-- * Events and assignments are written only through the SECURITY DEFINER functions below. No API
--   role has a direct write on either table, the media team included.
-- * A Brother's sign-in gets a new auth user on each device, so an event and an assignment point
--   at his cal_members row, which stays. A media team login is pointed at through cal_staff.
-- * Brothers cannot read each other's names, so the names are copied onto the rows: contact_name
--   on an event, assignee_name and assigned_by_name on an assignment.
-- * A Brother has no email address on the calendar. The one used is on the directory record
--   linked to his sign-in (dir_brothers.member_id), when he has one. Without it he is assigned
--   all the same and sees it in the calendar; cal_assign says whether an email went out.
-- * Emails stay off until supabase/setup/2-request-emails.sql has set the key and the sender. An
--   email that cannot be sent is logged as a warning and never stops the save.
-- * Nothing here runs when a request, a post, or a sign-in is saved.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- On the media committee: posts and events can be assigned to him.
alter table public.cal_members add column media boolean not null default false;

-- A chapter event. member_id is the chair who added it (null for the media team) and contact_name
-- the name he gave, which stays if his sign-in is removed. An end time can be earlier than the
-- start, for an event that runs past midnight. coverage_asked_at is when the media team was last
-- emailed that it needs coverage; the page does not use it.
create table public.cal_events (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  start_time time,
  end_time time,
  title text not null check (char_length(title) between 3 and 120),
  location text check (location is null or char_length(location) <= 160),
  committee text not null check (char_length(committee) between 2 and 60),
  details text check (details is null or char_length(details) <= 2000),
  link text check (link is null or link ~* '^https?://\S+$'),
  coverage boolean not null default false,
  coverage_kinds text[] not null default '{}'
    check (coverage_kinds <@ array['photo', 'video']::text[]),
  coverage_note text check (coverage_note is null or char_length(coverage_note) <= 800),
  coverage_asked_at timestamptz,
  member_id uuid references public.cal_members (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  contact_name text not null check (char_length(contact_name) between 2 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  constraint cal_events_times_check check (end_time is null or start_time is not null),
  constraint cal_events_coverage_check check (
    (coverage and cardinality(coverage_kinds) >= 1)
    or (not coverage and cardinality(coverage_kinds) = 0 and coverage_note is null))
);
create index cal_events_date_idx on public.cal_events (date);
create index cal_events_member_idx on public.cal_events (member_id);

-- Keeps updated_at, updated_by, and created_at honest on events, the way touch_post does on
-- posts. When a Brother's sign-in or a login is removed, the event stops pointing at it
-- (member_id, created_by, updated_by) and nothing else changes: that is not an edit, so the
-- stamps stay as they were.
create or replace function cal_private.touch_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  was public.cal_events;
begin
  if tg_op = 'INSERT' then
    new.updated_at := cal_private.clock();
    new.updated_by := (select auth.uid());
    new.created_at := coalesce(new.created_at, cal_private.clock());
    return new;
  end if;
  new.created_at := old.created_at;
  was := old;
  was.member_id := new.member_id;
  was.created_by := new.created_by;
  was.updated_by := new.updated_by;
  if new is distinct from old and new is not distinct from was then
    return new;
  end if;
  new.updated_at := cal_private.clock();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

create trigger cal_events_touch
before insert or update on public.cal_events
for each row execute function cal_private.touch_event();

-- Who has a post or an event. One row per person and item: the item is a post or an event, and
-- the person is a Brother on the media committee (member_id) or a media team login (staff_id).
-- The row goes when the item goes, and when the person's sign-in or login is removed.
create table public.cal_assignments (
  id uuid primary key default gen_random_uuid(),
  post_id text references public.cal_posts (id) on delete cascade,
  event_id uuid references public.cal_events (id) on delete cascade,
  member_id uuid references public.cal_members (id) on delete cascade,
  staff_id uuid references public.cal_staff (user_id) on delete cascade,
  assignee_name text not null,
  note text check (note is null or char_length(note) <= 300),
  assigned_by uuid references auth.users (id) on delete set null,
  assigned_by_name text,
  created_at timestamptz not null default now(),
  constraint cal_assignments_item_check check (num_nonnulls(post_id, event_id) = 1),
  constraint cal_assignments_person_check check (num_nonnulls(member_id, staff_id) = 1)
);
-- No one is on the same post or event twice.
create unique index cal_assignments_post_member_key on public.cal_assignments (post_id, member_id)
  where post_id is not null and member_id is not null;
create unique index cal_assignments_post_staff_key on public.cal_assignments (post_id, staff_id)
  where post_id is not null and staff_id is not null;
create unique index cal_assignments_event_member_key on public.cal_assignments (event_id, member_id)
  where event_id is not null and member_id is not null;
create unique index cal_assignments_event_staff_key on public.cal_assignments (event_id, staff_id)
  where event_id is not null and staff_id is not null;
create index cal_assignments_member_idx on public.cal_assignments (member_id);
create index cal_assignments_staff_idx on public.cal_assignments (staff_id);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- What a Brother's sign-in answers. The role is still member or chair; media says whether he is
-- on the media committee.
create or replace function cal_private.member_json(m public.cal_members)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('role', case when m.chair then 'chair' else 'member' end,
                            'name', m.display_name, 'member_id', m.id, 'committee', m.committee,
                            'media', m.media)
$$;

-- Free text as it is kept (an event's details, its coverage note, the note on an assignment):
-- spaces and line breaks come off both ends, and text that was nothing else is null. What comes
-- off is what JavaScript's trim() takes off, so the demo and the database keep the same text: the
-- space, tab, line feed, vertical tab, form feed and carriage return, then the no-break space,
-- U+1680, U+2000 to U+200A, the line and paragraph separators, U+202F, U+205F, U+3000 and the
-- byte order mark. A zero-width space is not one of them and stays.
create or replace function cal_private.trimmed(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(btrim(coalesce(p, ''),
    E' \t\n\x0B\x0C\r\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF'), '')
$$;

-- Turns an event payload into checked fields, with messages written for the person filling in
-- the form. When the event needs no coverage, what was asked for and the note are cleared.
-- The one-line fields lose characters that take no room (a zero-width space, say) and a no-break
-- space becomes a plain one, so a name cannot be blank and look filled in. Details and the note
-- lose spaces and line breaks at both ends (cal_private.trimmed). The date has to be one someone
-- would mean: 2000 or later, and no more than five years from today.
create or replace function cal_private.event_from_json(p jsonb)
returns public.cal_events
language plpgsql
stable
set search_path = ''
as $$
declare
  e public.cal_events;
  v_date text;
  v_start text;
  v_end text;
  -- No-break space and narrow no-break space, which become spaces, then the characters that are
  -- dropped: zero-width space, word joiner, and the byte order mark. The zero-width joiner and
  -- non-joiner stay: an emoji made of several parts (a graduate with a skin tone, a family, a
  -- flag) is held together by one.
  v_odd constant text := chr(160) || chr(8239) || chr(8203) || chr(8288) || chr(65279);
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'Fill in the event form.';
  end if;
  e.title := cal_private.clean(translate(p ->> 'title', v_odd, '  '));
  e.location := cal_private.clean(translate(p ->> 'location', v_odd, '  '));
  e.committee := cal_private.clean(translate(p ->> 'committee', v_odd, '  '));
  e.contact_name := cal_private.clean(translate(p ->> 'contact_name', v_odd, '  '));
  e.details := cal_private.trimmed(p ->> 'details');
  e.link := nullif(trim(coalesce(p ->> 'link', '')), '');
  e.coverage_note := cal_private.trimmed(p ->> 'coverage_note');
  begin
    e.coverage := coalesce((p ->> 'coverage')::boolean, false);
  exception when others then
    raise exception 'Fill in the event form.';
  end;

  v_date := nullif(trim(coalesce(p ->> 'date', '')), '');
  begin
    if v_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'not a date';
    end if;
    e.date := v_date::date;
    if e.date < date '2000-01-01' or e.date > (cal_private.today() + interval '5 years')::date then
      raise exception 'not a date anyone would mean';
    end if;
  exception when others then
    raise exception 'Use a real date for the event.';
  end;
  -- Times arrive as 19:00, with or without seconds.
  v_start := nullif(trim(coalesce(p ->> 'start_time', '')), '');
  v_end := nullif(trim(coalesce(p ->> 'end_time', '')), '');
  if v_start !~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
     or v_end !~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
    raise exception 'Use real times, like 7:00 PM.';
  end if;
  e.start_time := v_start::time;
  e.end_time := v_end::time;

  if e.title is null or char_length(e.title) < 3 then
    raise exception 'Add the event''s name.';
  end if;
  if char_length(e.title) > 120 then
    raise exception 'Keep the event name under 120 characters.';
  end if;
  if e.date is null then
    raise exception 'Choose a date.';
  end if;
  if e.end_time is not null and e.start_time is null then
    raise exception 'Add a start time, or clear the end time.';
  end if;
  if char_length(coalesce(e.location, '')) > 160 then
    raise exception 'Keep the place under 160 characters.';
  end if;
  if e.committee is null or char_length(e.committee) < 2 then
    raise exception 'Choose the committee.';
  end if;
  if char_length(e.committee) > 60 then
    raise exception 'Keep the committee name under 60 characters.';
  end if;
  if e.contact_name is null or char_length(e.contact_name) < 2 then
    raise exception 'Add your name.';
  end if;
  if char_length(e.contact_name) > 80 then
    raise exception 'Keep your name under 80 characters.';
  end if;
  if char_length(coalesce(e.details, '')) > 2000 then
    raise exception 'Keep the details under 2,000 characters.';
  end if;
  if e.link is not null and e.link !~* '^https?://\S+$' then
    raise exception 'Links need to start with https://.';
  end if;

  if not e.coverage then
    e.coverage_kinds := '{}';
    e.coverage_note := null;
    return e;
  end if;
  if jsonb_typeof(coalesce(p -> 'coverage_kinds', '[]'::jsonb)) <> 'array' then
    raise exception 'Choose what you need: photos, video, or both.';
  end if;
  e.coverage_kinds := array(
    select distinct x from jsonb_array_elements_text(coalesce(p -> 'coverage_kinds', '[]'::jsonb)) x order by x);
  if cardinality(e.coverage_kinds) = 0 then
    raise exception 'Choose what you need: photos, video, or both.';
  end if;
  if not e.coverage_kinds <@ array['photo', 'video']::text[] then
    raise exception 'Choose photos or video from the list.';
  end if;
  if char_length(coalesce(e.coverage_note, '')) > 800 then
    raise exception 'Keep the note for the media committee under 800 characters.';
  end if;
  return e;
end;
$$;

-- When an event is, the way the emails say it: Friday, December 18, 2026, 7:00 PM to 10:00 PM.
create or replace function cal_private.event_when(e public.cal_events)
returns text
language sql
stable
set search_path = ''
as $$
  select to_char(e.date, 'FMDay, FMMonth FMDD, YYYY')
    || coalesce(', ' || to_char(e.date + e.start_time, 'FMHH12:MI AM')
                || coalesce(' to ' || to_char(e.date + e.end_time, 'FMHH12:MI AM'), ''), '')
$$;

-- What an event needs, in words. The labels match COVERAGE in assets/calendar/data.js.
create or replace function cal_private.coverage_label(p_kinds text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_kinds @> array['photo', 'video']::text[] then 'Photos and video'
              when p_kinds @> array['photo']::text[] then 'Photos'
              when p_kinds @> array['video']::text[] then 'Video' end
$$;

-- ---------------------------------------------------------------------------
-- Emails
-- ---------------------------------------------------------------------------

-- Free text on its way into an email: every line after the first starts with two spaces, so
-- nothing a person typed can pass for one of the email's own lines. A line ends at a carriage
-- return or a line feed, and also at a vertical tab, a form feed, a next line (U+0085), or a line
-- or paragraph separator (U+2028, U+2029), which some mail programs break on too.
create or replace function cal_private.indented(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(p, E'\r\n?|[\n\x0B\x0C\u0085\u2028\u2029]', E'\n  ', 'g')
$$;

-- The address the calendar knows for someone on the media committee: his login's for a media team
-- login, and for a Brother the one on the directory record linked to his sign-in. Null when
-- there is none.
create or replace function cal_private.person_email(p_member_id uuid, p_staff_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(lower(trim(coalesce(
    (select u.email::text from auth.users u where u.id = p_staff_id),
    (select b.email from public.dir_brothers b where b.member_id = p_member_id),
    ''))), '')
$$;

-- True when an address belongs to the person who is signed in: his login's, or the one on the
-- directory record linked to his sign-in. No one is emailed about what he did himself.
create or replace function cal_private.is_own_email(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(lower(trim(p_email)) in (
    cal_private.person_email(null, (select auth.uid())),
    cal_private.person_email((select cal_private.member_id()), null)), false)
$$;

-- Emails one person. Returns the pg_net request id, or null when emails aren't set up yet or
-- there is no address.
create or replace function cal_private.email_person(p_to text, p_subject text, p_text text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_from text;
  v_to text := nullif(lower(trim(coalesce(p_to, ''))), '');
begin
  select s.decrypted_secret into v_key
  from vault.decrypted_secrets s
  where s.name = 'calendar_resend_api_key'
  limit 1;
  select c.value into v_from from cal_private.config c where c.key = 'email_from';
  if coalesce(v_key, '') = '' or coalesce(v_from, '') = '' or v_to is null then
    return null;
  end if;

  return net.http_post(
    url := 'https://api.resend.com/emails',
    body := jsonb_build_object('from', v_from, 'to', jsonb_build_array(v_to), 'subject', p_subject, 'text', p_text),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    timeout_milliseconds := 10000
  );
end;
$$;

-- The addresses of the people assigned to an event, each once, without the person who is signed
-- in. Someone with no address on file is left out.
create or replace function cal_private.event_assignee_emails(p_event_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct x.email order by x.email), '{}'::text[])
  from (
    select cal_private.person_email(a.member_id, a.staff_id) as email
    from public.cal_assignments a
    where a.event_id = p_event_id
  ) x
  where x.email is not null and not cal_private.is_own_email(x.email)
$$;

-- Tells the media team that an event needs coverage. p_skip_user is the person who asked, so a
-- media team member isn't emailed about his own event.
create or replace function cal_private.email_coverage_needed(e public.cal_events, p_skip_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lines text[];
begin
  v_lines := array[
    format('%s (%s) added an event that needs the media committee.', e.contact_name, e.committee),
    '',
    'Event: ' || e.title,
    'When: ' || cal_private.event_when(e)
  ];
  if e.location is not null then
    v_lines := v_lines || ('Where: ' || e.location);
  end if;
  v_lines := v_lines || ('Needs: ' || cal_private.coverage_label(e.coverage_kinds));
  if e.coverage_note is not null then
    v_lines := v_lines || ('Notes: ' || cal_private.indented(e.coverage_note));
  end if;
  if e.details is not null then
    v_lines := v_lines || ('Details: ' || cal_private.indented(e.details));
  end if;
  if e.link is not null then
    v_lines := v_lines || ('Link: ' || e.link);
  end if;
  v_lines := v_lines || array[
    '',
    'Assign someone in the calendar: https://www.gil1906.org/calendar.html#agenda',
    '',
    'You get this email because you have a media team login for the GIL content calendar.'
  ];

  perform cal_private.email_media_team('Coverage needed: ' || e.title, array_to_string(v_lines, E'\n'), p_skip_user);
exception when others then
  raise warning 'GIL content calendar: the email about coverage for event % was not sent: %', e.id, sqlerrm;
end;
$$;

-- Tells the people assigned to an event that its date, time, or place changed, or that it came
-- off the calendar. One email each, so no one sees another person's address, and one that
-- cannot be sent does not stop the others. An event whose date has passed sends nothing: tidying
-- up old events is not news.
create or replace function cal_private.email_event_assignees(e public.cal_events, p_cancelled boolean, p_to text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lines text[];
  v_to text;
begin
  if coalesce(cardinality(p_to), 0) = 0 or e.date < cal_private.today() then
    return;
  end if;
  v_lines := array[
    case when p_cancelled
      then 'An event assigned to you came off the calendar. You no longer need to cover it.'
      else 'The date, time, or place changed for an event assigned to you.' end,
    '',
    'Event: ' || e.title,
    'When: ' || cal_private.event_when(e)
  ];
  if e.location is not null then
    v_lines := v_lines || ('Where: ' || e.location);
  elsif not p_cancelled then
    v_lines := v_lines || 'Where: Not given'::text;
  end if;
  v_lines := v_lines || array[
    '',
    case when p_cancelled
      then 'See the calendar: https://www.gil1906.org/calendar.html#agenda'
      else 'See it in the calendar: https://www.gil1906.org/calendar.html#agenda' end,
    '',
    'You get this email because you are on the media committee for the GIL content calendar.'
  ];

  foreach v_to in array p_to loop
    begin
      perform cal_private.email_person(
        v_to, case when p_cancelled then 'Cancelled: ' else 'Changed: ' end || e.title, array_to_string(v_lines, E'\n'));
    exception when others then
      raise warning 'GIL content calendar: an email about the change to event % was not sent: %', e.id, sqlerrm;
    end;
  end loop;
exception when others then
  raise warning 'GIL content calendar: the email about the change to event % was not sent: %', e.id, sqlerrm;
end;
$$;

-- Tells a person what was just assigned to him. Returns true when an email was handed over for
-- sending, and false when emails aren't set up, no address is on file for him, he assigned it to
-- himself, or the email could not be sent. Labels match assets/calendar/data.js.
create or replace function cal_private.email_assignment(a public.cal_assignments)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_formats constant jsonb := '{"graphic": "Single graphic", "carousel": "Carousel", "reel": "Reel or video",
    "story": "Story", "flyer": "Event flyer", "text": "Text post"}';
  v_platforms constant jsonb := '{"instagram": "Instagram", "facebook": "Facebook", "threads": "Threads", "x": "X",
    "website": "gil1906.org", "substack": "Substack", "whatsapp": "WhatsApp"}';
  v_to text := cal_private.person_email(a.member_id, a.staff_id);
  v_by text := coalesce(a.assigned_by_name, 'The media team');
  p public.cal_posts;
  e public.cal_events;
  v_title text;
  v_lines text[];
begin
  if v_to is null or cal_private.is_own_email(v_to) then
    return false;
  end if;

  if a.event_id is not null then
    select * into e from public.cal_events where id = a.event_id;
    v_title := e.title;
    v_lines := array[
      format('%s asked you to cover an event for the media committee.', v_by),
      '',
      'Event: ' || e.title,
      'When: ' || cal_private.event_when(e)
    ];
    if e.location is not null then
      v_lines := v_lines || ('Where: ' || e.location);
    end if;
    if e.coverage then
      v_lines := v_lines || ('Needs: ' || cal_private.coverage_label(e.coverage_kinds));
    end if;
    if e.coverage_note is not null then
      v_lines := v_lines || ('Notes from the committee: ' || cal_private.indented(e.coverage_note));
    end if;
  else
    select * into p from public.cal_posts where id = a.post_id;
    -- The media team types a post's title straight into the table, so it is put on one line here.
    -- A title that is blank once that is done (spaces, a tab, a line break) reads "Untitled post".
    v_title := coalesce(nullif(btrim(cal_private.clean(p.title)), ''), 'Untitled post');
    v_lines := array[
      format('%s assigned you a post on the content calendar.', v_by),
      '',
      'Post: ' || v_title,
      'Post date: ' || to_char(p.date, 'FMDay, FMMonth FMDD, YYYY'),
      'Format: ' || coalesce(v_formats ->> p.format, p.format)
    ];
    if cardinality(p.platforms) > 0 then
      v_lines := v_lines || ('Platforms: ' || (
        select string_agg(coalesce(v_platforms ->> x.key, x.key), ', ' order by x.ord)
        from unnest(p.platforms) with ordinality as x(key, ord)));
    end if;
  end if;
  if a.note is not null then
    v_lines := v_lines || ('Note for you: ' || cal_private.indented(a.note));
  end if;
  v_lines := v_lines || array[
    '',
    'See it in the calendar: https://www.gil1906.org/calendar.html#agenda',
    '',
    'You get this email because you are on the media committee for the GIL content calendar.'
  ];

  return cal_private.email_person(v_to, 'Assigned to you: ' || v_title, array_to_string(v_lines, E'\n')) is not null;
exception when others then
  raise warning 'GIL content calendar: the email about assignment % was not sent: %', a.id, sqlerrm;
  return false;
end;
$$;

-- ---------------------------------------------------------------------------
-- Events: committee chairs and the media team add them
-- ---------------------------------------------------------------------------

-- Adds an event (p_id null) or changes one. The media team adds and changes any event. A chair
-- adds events and changes the ones he added. A new event that needs coverage, or a change that
-- asks for it, emails the media team, and coverage_asked_at keeps when. An event whose date has
-- passed sends no such email: it asks when a later change moves it to a day still to come with
-- coverage on, since it has never asked. Nor does one that already asked in the last 24 hours, so
-- turning coverage off and on again does not fill the media team's inboxes. A change of date,
-- time, or place emails whoever is assigned. A change that leaves the name blank keeps the name
-- already on the event.
create or replace function public.cal_save_event(p_id uuid, p_event jsonb)
returns public.cal_events
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur public.cal_events;
  e public.cal_events;
  v_event jsonb := p_event;
  v_uid uuid := (select auth.uid());
  v_staff boolean := cal_private.is_staff();
  v_member uuid := cal_private.member_id();
  v_now timestamptz := cal_private.clock();
  v_today date := cal_private.today();
  v_ask boolean;
begin
  if not v_staff and not cal_private.is_chair() then
    if v_member is not null then
      raise exception 'Events are added by committee chairs and the media team. Ask your chair to add it, or ask the media team to set you up as a chair.';
    end if;
    raise exception 'Sign in as a committee chair to add an event.';
  end if;
  if p_id is not null then
    select * into cur from public.cal_events where id = p_id for update;
    if not found then
      raise exception 'That event no longer exists.';
    end if;
    if not v_staff and cur.member_id is distinct from v_member then
      raise exception 'You can change only the events you added.';
    end if;
  end if;

  if p_id is not null and jsonb_typeof(v_event) = 'object' and cal_private.clean(v_event ->> 'contact_name') is null then
    v_event := v_event || jsonb_build_object('contact_name', cur.contact_name);
  end if;
  e := cal_private.event_from_json(v_event);
  if not v_staff and e.date < v_today and (p_id is null or e.date is distinct from cur.date) then
    raise exception 'That date has passed. Choose today or a later date.';
  end if;
  -- Counted when a chair puts one more upcoming event on the calendar: a new one, or a past one
  -- moved forward.
  if not v_staff and e.date >= v_today and (p_id is null or cur.date < v_today) and (
       select count(*) from public.cal_events x
       where x.member_id = v_member and x.date >= v_today) >= 40 then
    raise exception 'You have 40 upcoming events on the calendar. Remove one, or ask the media team.';
  end if;

  -- Whether the media team is emailed that it needs coverage: the event is new, or the change
  -- turns coverage on, or the event has never asked (it was saved with coverage on a date that
  -- had passed). Its date has not passed, and it has not asked in the last 24 hours.
  v_ask := e.coverage and e.date >= v_today
    and (p_id is null or not cur.coverage or cur.coverage_asked_at is null)
    and (p_id is null or cur.coverage_asked_at is null or cur.coverage_asked_at < v_now - interval '24 hours');

  if p_id is null then
    insert into public.cal_events (
      date, start_time, end_time, title, location, committee, details, link, coverage, coverage_kinds,
      coverage_note, coverage_asked_at, member_id, created_by, contact_name, created_at, updated_at)
    values (
      e.date, e.start_time, e.end_time, e.title, e.location, e.committee, e.details, e.link, e.coverage,
      e.coverage_kinds, e.coverage_note, case when v_ask then v_now end,
      case when v_staff then null else v_member end, v_uid, e.contact_name, v_now, v_now)
    returning * into e;
    if v_ask then
      perform cal_private.email_coverage_needed(e, v_uid);
    end if;
    return e;
  end if;

  update public.cal_events
  set date = e.date, start_time = e.start_time, end_time = e.end_time, title = e.title, location = e.location,
      committee = e.committee, details = e.details, link = e.link, coverage = e.coverage,
      coverage_kinds = e.coverage_kinds, coverage_note = e.coverage_note, contact_name = e.contact_name,
      coverage_asked_at = case when v_ask then v_now else cur.coverage_asked_at end
  where id = p_id
  returning * into e;
  if v_ask then
    perform cal_private.email_coverage_needed(e, v_uid);
  end if;
  if (e.date, e.start_time, e.end_time, e.location) is distinct from (cur.date, cur.start_time, cur.end_time, cur.location) then
    perform cal_private.email_event_assignees(e, false, cal_private.event_assignee_emails(e.id));
  end if;
  return e;
end;
$$;

-- Takes an event off the calendar, with its assignments. The media team removes any event and a
-- chair the ones he added. Whoever was assigned gets an email.
create or replace function public.cal_delete_event(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur public.cal_events;
  v_staff boolean := cal_private.is_staff();
  v_member uuid := cal_private.member_id();
  v_to text[];
begin
  if not v_staff and not cal_private.is_chair() then
    if v_member is not null then
      raise exception 'Events are added by committee chairs and the media team. Ask your chair to add it, or ask the media team to set you up as a chair.';
    end if;
    raise exception 'Sign in as a committee chair to add an event.';
  end if;
  select * into cur from public.cal_events where id = p_id for update;
  if not found then
    raise exception 'That event no longer exists.';
  end if;
  if not v_staff and cur.member_id is distinct from v_member then
    raise exception 'You can remove only the events you added.';
  end if;

  -- The addresses are read first: the assignments go with the event.
  v_to := cal_private.event_assignee_emails(p_id);
  delete from public.cal_events where id = p_id;
  perform cal_private.email_event_assignees(cur, true, v_to);
end;
$$;

-- ---------------------------------------------------------------------------
-- The media committee: the media team marks Brothers
-- ---------------------------------------------------------------------------

-- Puts a Brother on the media committee, or takes him off. Taking him off leaves what he already
-- has assigned to him; it only stops new assignments.
create or replace function public.cal_set_media(p_member_id uuid, p_media boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.cal_members;
begin
  perform cal_private.assert_staff();
  update public.cal_members
  set media = coalesce(p_media, false)
  where id = p_member_id
  returning * into m;
  if not found then
    raise exception 'That Brother is no longer on the list.';
  end if;
  return cal_private.member_json(m);
end;
$$;

-- The member list gains media and has_email at the end, so it is dropped and created again.
-- has_email says whether an assignment can be emailed to him: a directory record is linked to his
-- sign-in and has an address.
drop function public.cal_member_list();

create or replace function public.cal_member_list()
returns table (
  id uuid, display_name text, committee text, chair boolean, created_at timestamptz, last_seen_at timestamptz,
  requests bigint, locked boolean, signed_in boolean, media boolean, has_email boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform cal_private.assert_staff();
  return query
    select m.id, m.display_name, m.committee, m.chair, m.created_at, m.last_seen_at,
           (select count(*) from public.cal_requests r where r.member_id = m.id),
           coalesce(s.locked_until > cal_private.clock(), false),
           m.user_id is not null,
           m.media,
           cal_private.person_email(m.id, null) is not null
    from public.cal_members m
    left join cal_private.member_secrets s on s.member_id = m.id
    order by m.chair desc, lower(m.display_name);
end;
$$;

-- Everyone a post or an event can be assigned to: the media team's logins, then the Brothers
-- marked as media committee members, each group by name. A Brother who chose Media as his
-- committee when he signed in is not on it until the media team marks him. Someone who has a
-- media team login and also signed in as a Brother with it is listed once, as the login.
create or replace function public.cal_assignable()
returns table (kind text, id uuid, name text, has_email boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform cal_private.assert_staff();
  return query
    select x.kind, x.id, x.name, x.has_email
    from (
      select 'staff'::text as kind, s.user_id as id, s.display_name as name,
             cal_private.person_email(null, s.user_id) is not null as has_email, 1 as ord
      from public.cal_staff s
      union all
      select 'member'::text, m.id, m.display_name, cal_private.person_email(m.id, null) is not null, 2
      from public.cal_members m
      where m.media
        and not exists (select 1 from public.cal_staff s where s.user_id = m.user_id)
    ) x
    order by x.ord, lower(x.name), x.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Assignments: the media team gives posts and events to the media committee
-- ---------------------------------------------------------------------------

-- Assigns a post or an event to someone on the media committee. p_kind is 'post' or 'event', p_id
-- the post's id or the event's id as text, and p_person_kind 'staff' (a media team login, by its
-- user id) or 'member' (a marked Brother, by his member id). Returns {assignment, emailed}:
-- emailed is true when an email went out to him. The item and the person are read with a lock
-- that waits for anyone removing them at the same moment, so the answer is a plain sentence. A
-- media team login who also signed in as a Brother with it is one person: he is on a post or an
-- event once, whichever way he was chosen.
create or replace function public.cal_assign(
  p_kind text, p_id text, p_person_kind text, p_person_id uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_note text := cal_private.trimmed(p_note);
  v_post text;
  v_event uuid;
  v_member uuid;
  v_staff uuid;
  v_name text;
  v_media boolean;
  v_twin_member uuid;
  v_twin_staff uuid;
  a public.cal_assignments;
begin
  perform cal_private.assert_staff();

  if p_kind = 'post' then
    select p.id into v_post from public.cal_posts p where p.id = p_id for key share;
    if v_post is null then
      raise exception 'That post no longer exists.';
    end if;
  elsif p_kind = 'event' then
    if coalesce(p_id, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select x.id into v_event from public.cal_events x where x.id = p_id::uuid for key share;
    end if;
    if v_event is null then
      raise exception 'That event no longer exists.';
    end if;
  else
    raise exception 'Choose a post or an event.';
  end if;

  if p_person_kind = 'staff' then
    select s.user_id, s.display_name into v_staff, v_name
    from public.cal_staff s where s.user_id = p_person_id for key share;
    select m.id into v_twin_member from public.cal_members m where m.user_id = v_staff;
  elsif p_person_kind = 'member' then
    select m.id, m.display_name, m.media, m.user_id into v_member, v_name, v_media, v_twin_staff
    from public.cal_members m where m.id = p_person_id for key share;
    select s.user_id into v_twin_staff from public.cal_staff s where s.user_id = v_twin_staff;
  else
    raise exception 'Choose someone from the media committee.';
  end if;
  if v_name is null then
    raise exception 'That person is no longer on the list.';
  end if;
  if v_member is not null and not v_media then
    raise exception '% is not on the media committee. Add him in Manage access first.', v_name;
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
    raise exception 'Keep the note under 300 characters.';
  end if;
  if exists (
       select 1 from public.cal_assignments x
       where (x.post_id = v_post or x.event_id = v_event)
         and (x.member_id = v_twin_member or x.staff_id = v_twin_staff)) then
    raise exception '% already has this one.', v_name;
  end if;

  insert into public.cal_assignments (
    post_id, event_id, member_id, staff_id, assignee_name, note, assigned_by, assigned_by_name, created_at)
  values (
    v_post, v_event, v_member, v_staff, v_name, v_note, v_uid,
    (select s.display_name from public.cal_staff s where s.user_id = v_uid), cal_private.clock())
  on conflict do nothing
  returning * into a;
  if not found then
    raise exception '% already has this one.', v_name;
  end if;

  return jsonb_build_object('assignment', to_jsonb(a), 'emailed', cal_private.email_assignment(a));
end;
$$;

-- Takes a post or an event back from one person.
create or replace function public.cal_unassign(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform cal_private.assert_staff();
  delete from public.cal_assignments where id = p_assignment_id;
  if not found then
    raise exception 'That assignment is no longer there.';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Access: everyone who is signed in reads, and only the functions above write
-- ---------------------------------------------------------------------------

alter table public.cal_events enable row level security;
alter table public.cal_assignments enable row level security;

create policy "Brothers and the media team read events"
  on public.cal_events for select to authenticated using ((select cal_private.can_view()));
create policy "Brothers and the media team read assignments"
  on public.cal_assignments for select to authenticated using ((select cal_private.can_view()));

revoke all on public.cal_events, public.cal_assignments from anon, authenticated;
grant select on public.cal_events, public.cal_assignments to authenticated;
grant all on public.cal_events, public.cal_assignments to service_role;

-- Only the functions above run these.
revoke execute on function
  cal_private.touch_event(), cal_private.indented(text), cal_private.trimmed(text),
  cal_private.member_json(public.cal_members), cal_private.event_from_json(jsonb),
  cal_private.event_when(public.cal_events), cal_private.coverage_label(text[]),
  cal_private.person_email(uuid, uuid), cal_private.is_own_email(text),
  cal_private.email_person(text, text, text), cal_private.event_assignee_emails(uuid),
  cal_private.email_coverage_needed(public.cal_events, uuid),
  cal_private.email_event_assignees(public.cal_events, boolean, text[]),
  cal_private.email_assignment(public.cal_assignments)
  from public, anon, authenticated;

revoke execute on function
  public.cal_save_event(uuid, jsonb), public.cal_delete_event(uuid), public.cal_set_media(uuid, boolean),
  public.cal_member_list(), public.cal_assignable(), public.cal_assign(text, text, text, uuid, text),
  public.cal_unassign(uuid)
  from public, anon;
grant execute on function
  public.cal_save_event(uuid, jsonb), public.cal_delete_event(uuid), public.cal_set_media(uuid, boolean),
  public.cal_member_list(), public.cal_assignable(), public.cal_assign(text, text, text, uuid, text),
  public.cal_unassign(uuid)
  to authenticated;
