-- Bug reports from the site's "Report a Bug" form.
--
-- Formspree still emails each report but deletes it after 30 days. This table
-- keeps them. Visitors, signed in or not, can add a report and nothing else:
-- no reading, changing or deleting, and they cannot set status or dates.

create table public.bug_reports (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  description text not null check (btrim(description) <> '' and length(description) <= 5000),
  email       text check (length(email) <= 254),
  page        text check (length(page) <= 300),
  user_agent  text check (length(user_agent) <= 500),
  status      text not null default 'new' check (status in ('new', 'fixed', 'closed', 'spam'))
);
create index bug_reports_created_at_idx on public.bug_reports (created_at);

alter table public.bug_reports enable row level security;
revoke all on public.bug_reports from anon, authenticated;
grant insert (description, email, page, user_agent) on public.bug_reports to anon, authenticated;

create policy "Anyone can send a bug report"
  on public.bug_reports for insert to anon, authenticated
  with check (status = 'new');

-- Flood guard: at most 200 reports in any 24 hours, so a script cannot fill
-- the database. Past that the API answers 429 and Formspree still gets it.
-- Security definer because visitors cannot read the table to count it.
create function public.bug_reports_daily_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.bug_reports
      where created_at > now() - interval '24 hours') >= 200 then
    raise exception 'Too many reports today' using errcode = 'PT429';
  end if;
  return new;
end;
$$;
revoke execute on function public.bug_reports_daily_cap() from public, anon, authenticated;

create trigger bug_reports_daily_cap
  before insert on public.bug_reports
  for each row execute function public.bug_reports_daily_cap();
