create table public.impressions (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  session_id uuid not null,
  policy text not null check (policy in ('fixed', 'bandit')),
  project_id uuid not null references public.projects(id) on delete cascade,
  position int not null,
  is_hobby boolean not null default false,
  dwell_ms int not null default 0,
  watch_s real not null default 0,
  duration_s real,
  loops int not null default 0,
  completed boolean not null default false,
  skipped boolean not null default false,
  unmuted boolean not null default false,
  clicked_link boolean not null default false,
  exit text not null check (exit in ('next', 'prev', 'hidden'))
);

create index impressions_project_id_idx on public.impressions (project_id);
create index impressions_policy_idx on public.impressions (policy);

-- RLS on with no policies: only the service role (supabaseAdmin) can read or write.
alter table public.impressions enable row level security;

create view public.video_stats
with (security_invoker = true) as
select
  project_id,
  count(*)::int as impressions,
  sum(completed::int)::int as completions,
  sum(skipped::int)::int as skips
from public.impressions
group by project_id;
