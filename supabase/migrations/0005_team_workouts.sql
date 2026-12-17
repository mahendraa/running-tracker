-- Coach-published workout posts. All authenticated team members can read;
-- only coaches can create, edit, or delete posts (enforced by RLS).
create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 100),
  workout_date date not null,
  kind text not null check (char_length(btrim(kind)) between 1 and 40),
  location text not null default '',
  report_at text not null default '',
  start_at text not null default '',
  finish_at text not null default '',
  instructions text not null check (char_length(btrim(instructions)) > 0),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index workouts_date_idx on public.workouts (workout_date desc, created_at desc);

alter table public.workouts enable row level security;
grant select, insert, update, delete on public.workouts to authenticated;

create policy "workouts read for team" on public.workouts
  for select to authenticated using (true);
create policy "workouts coach insert" on public.workouts
  for insert to authenticated with check (public.is_coach() and created_by = auth.uid());
create policy "workouts coach update" on public.workouts
  for update to authenticated using (public.is_coach()) with check (public.is_coach());
create policy "workouts coach delete" on public.workouts
  for delete to authenticated using (public.is_coach());

-- Seed the example posts supplied by the coach. They can be edited or removed
-- from the coach account after this migration is applied.
insert into public.workouts (title, workout_date, kind, location, report_at, start_at, finish_at, instructions)
select seed.title, seed.workout_date, seed.kind, seed.location, seed.report_at, seed.start_at, seed.finish_at, seed.instructions
from (values
  (
    'Strength training', date '2026-12-16', 'Strength', 'Mindspace', '5:40 AM', '5:45 AM', '7:00 AM',
    E'Mosquito precautions\nCarry mosquito-control measures and wear full-length clothing to protect yourself.\n\nWhat to bring\n- Dumbbells\n- Yoga or exercise mat\n- Mini resistance band\n- Skipping rope\n- Water or electrolytes\n- Napkin\n\nBefore you join\nHydrate well and have something to eat before arriving. Hydrate again after the session.\n\nStart time\nPlease arrive by 5:40 AM. We start sharply at 5:45 AM and finish by 7:00 AM.'
  ),
  (
    '4 x 4 Norwegian speed run', date '2026-11-10', 'Speed workout', 'SAI / Poisar ground / any track', 'Before your run', 'Self-paced', 'After cool-down',
    E'Safety first\nIf you have knee, calf, piriformis, or hip stress, walk or rest. If you feel discomfort, stop immediately. If you feel breathless, slow down or run easy.\n\nBefore attempting speed\nCarry your own hydration. Attempt speed only after good sleep. If fasting, run easy instead. Runners returning from a break, new runners, and anyone with a niggle should avoid speed and do 10K easy.\n\nMain workout\n- 2K warm-up\n- (4 minutes at S pace + 3 minutes float) x 4\n- 1K cool-down\n- Keep moving throughout; carry water so you can hydrate without stopping.\n\nPace guidance\nTry to maintain the pace from your previous 400 m workout for S. Float pace is about 60 seconds per kilometre slower. Example: S pace 4:30/km, float 5:30/km.\n\nDistance by race group\n- FM: 15K easy recovery (VVHM); 16K for TUM 50K; 13K for TUM 35K\n- HM: 10K easy recovery\n- 10K: 6K easy recovery\n- Fitness members and new runners: 45 minutes walk and run\n- Yusuf: 12K easy recovery; Nikkhat: 9K; Mayank and Varun: 8K easy\n- Rajesh: 15K progressive run\n\nRecovery heart rate\nAfter the main run, stop the activity and note your heart rate. Check it again after 2 minutes and send the difference to the coach.\n\nFinish\nCool down, stretch, measure your heart rate as advised, and do your breathing exercises.'
  ),
  (
    'Core training', date '2026-12-14', 'Strength', 'Mindspace', '5:40 AM', '5:45 AM', 'See coach',
    E'What to bring\n- Exercise mat\n- Resistance band\n- Skipping rope\n- Water and electrolytes\n- Napkin\n- Dumbbells\n\nBefore you join\nHave a banana or dates before you come. Hydrate well before and after the workout.'
  ),
  (
    'Easy long run - recovery week', date '2026-12-13', 'Easy run', 'Vasai-Virar and Pune runners: race day', 'Before your run', 'Self-paced', 'After cool-down',
    E'Safety first\nAnyone with knee, calf, piriformis, or hip stress should walk or rest. Stop immediately if you feel discomfort. Carry your own hydration.\n\nDistance by group\n- FM: 20K easy\n- HM: 12K easy\n- 10K: 9K easy\n- Ram, Priya, and Sweta: 10K easy\n- Sameer J: 8K easy\n- Mayank, Nazneen, and Anu: 6K walk and run\n- Fitness members and new runners: 35 minutes walk and run\n\nWhat easy means\nRun comfortably at a relaxed effort. Forget the pace, enjoy the run, and finish feeling fresh, not fatigued.\n\nAfter your run\n- Do 5 strides of 50-60 metres; walk back between repeats\n- Cool down and stretch\n- Note your heart rate, then check it again after 2 minutes and share the difference\n- Do your breathing exercises\n\nRecovery option\nRunners who are inconsistent, returning after a break, new, or managing a niggling injury should avoid speed and do 10K easy.'
  ),
  (
    'Active rest day', date '2026-12-11', 'Rest', 'Your choice', 'Any time', 'Rest', 'Rest',
    E'Recovery\nRest means rest. Sleep as long as you need to recover after a hard week. If you want to move, choose non-impact cross-training such as cycling or swimming.'
  ),
  (
    'Race gear preparation', date '2026-12-10', 'Race preparation', 'Mindspace', '5:40 AM', 'As advised by coach', 'See coach',
    E'Bring along\n- Chocolate to carry in your shorts or tights\n- Race vest or T-shirt\n- Race shoes\n- Skipping rope\n- Water or electrolytes\n\nBefore and after\nHydrate well before and after the workout, and have something to eat before joining.'
  )
) as seed(title, workout_date, kind, location, report_at, start_at, finish_at, instructions)
where not exists (
  select 1 from public.workouts existing
  where existing.workout_date = seed.workout_date and existing.title = seed.title
);
