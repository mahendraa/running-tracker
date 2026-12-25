'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { todayLocal } from '@/lib/format';
import { createClient } from '@/lib/supabase/client';

type WorkoutSection = {
  title: string;
  text?: string;
  items?: string[];
  tone?: 'safety' | 'gear' | 'plan';
};

type Workout = {
  id: string;
  title: string;
  date: string;
  kind: string;
  location: string;
  reportAt: string;
  startAt: string;
  finishAt: string;
  sections: WorkoutSection[];
};

type Draft = Omit<Workout, 'id' | 'sections'> & { instructions: string };
const workoutKinds = [
  'Core training', 'Strength training', 'Speed run', 'Long run', 'Rest day',
  'Stretching', 'Beach Training', 'Circuit Training', 'Boot Camp', 'Plyometrics', 'ABC Drills',
] as const;
type WorkoutRow = {
  id: string;
  title: string;
  workout_date: string;
  kind: string;
  location: string;
  report_at: string;
  start_at: string;
  finish_at: string;
  instructions: string;
};

function dateLabel(iso: string, options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) {
  return new Intl.DateTimeFormat('en-IN', options).format(new Date(`${iso}T12:00:00`));
}

function instructionsOf(workout: Workout) {
  return workout.sections.map((section) => [section.title, section.text, ...(section.items ?? []).map((item) => `- ${item}`)].filter(Boolean).join('\n')).join('\n\n');
}

function workoutShareMessage(workout: Workout, groupName: string) {
  const schedule = [
    `${dateLabel(workout.date)} · ${workout.kind}`,
    workout.location ? `📍 ${workout.location}` : '',
    workout.reportAt ? `⏰ Reporting: ${workout.reportAt}` : '',
    workout.startAt ? `Start: ${workout.startAt}` : '',
    workout.finishAt ? `Finish: ${workout.finishAt}` : '',
  ].filter(Boolean).join('\n');
  const isLocalAddress = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const message = [
    `🏃 ${groupName} · ${workout.title}`,
    schedule,
    instructionsOf(workout),
    !isLocalAddress ? `Open Running Tracker:\n${window.location.origin}` : '',
  ].filter(Boolean).join('\n\n');
  return message;
}

async function shareWorkoutOnWhatsApp(workout: Workout, groupName: string) {
  const message = workoutShareMessage(workout, groupName);
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isMobile && navigator.share) {
    try {
      await navigator.share({ title: workout.title, text: message });
      return;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
    }
  }
  const shareUrl = `https://web.whatsapp.com/send?text=${encodeURIComponent(message)}`;
  window.open(shareUrl, '_blank', 'noopener,noreferrer');
}

function templateFromKind(kind: string, date = todayLocal()): Draft {
  const common = { date, kind, reportAt: '5:40 AM', startAt: '5:45 AM sharp', finishAt: '7:00 AM' };
  const templates: Record<(typeof workoutKinds)[number], Draft> = {
    'Core training': {
      ...common, title: 'Core training', location: 'Mindspace',
      instructions: 'Before you join\nHave a banana or dates before arriving. Hydrate before the session and hydrate again afterwards.\n\nBring along\n- Exercise mat\n- Resistance band\n- Skipping rope\n- Dumbbells\n- Water and electrolytes\n- Napkin\n\nSession notes\nArrive by 5:40 AM so the team can start at 5:45 AM sharp.',
    },
    'Strength training': {
      ...common, title: 'Strength training', location: 'Mindspace',
      instructions: 'Mosquito precautions\nCarry mosquito-control measures and prefer full-length clothing.\n\nBring along\n- Dumbbells\n- Yoga or exercise mat\n- Mini resistance band\n- Skipping rope\n- Water and electrolytes\n- Napkin\n\nBefore and after\nHydrate well and have something to eat before arriving. Hydrate again after the session. Arrive by 5:40 AM; we start at 5:45 AM sharp.',
    },
    'Speed run': {
      ...common, title: 'Speed run', location: 'SAI / Poisar Ground / any track',
      instructions: 'Safety and readiness\nIf you have knee, calf, piriformis, or hip discomfort, walk or rest. Stop immediately if you feel discomfort. Attempt speed only after good sleep; if fasting or returning from a break, run easy or rest. Carry your own hydration and drink while moving.\n\nMain workout\n- 2 km warm-up\n- Repeat 4 times: 4 minutes at S pace, then 3 minutes float\n- 1 km cool-down\nRun continuously without stopping. Keep float pace about 60 seconds per km slower than S pace. Stay in the effort/heart-rate zone prescribed by your coach; ease off if breathless.\n\nRecovery heart rate\nAfter the main run, stop and note your heart rate. Check again after 2 minutes and share the difference with your coach.\n\nDistance guidance\n- Marathon runners: 15 km easy recovery\n- Half-marathon runners: 10 km easy recovery\n- 10K runners: 6 km easy recovery\n- New members: walk and run for 45 minutes\nConfirm or adjust distance guidance for this session before publishing.\n\nFinish\nCool down, stretch, and follow the coach’s breathing and heart-rate instructions.',
    },
    'Long run': {
      ...common, title: 'Easy long run', location: 'Meeting point to be confirmed',
      instructions: 'Effort and safety\nKeep the run comfortably easy and finish feeling fresh. Carry your own hydration. If you have knee, calf, piriformis, or hip discomfort, walk or rest; stop immediately if discomfort develops.\n\nDistance guidance\n- Marathon runners: 20 km easy\n- Half-marathon runners: 12 km easy\n- 10K runners: 9 km easy\n- New members: walk and run for 35 minutes\nAdjust these example distances to match the coach’s plan and race groups.\n\nAfter the run\n- Complete 5 strides of 50–60 metres, walking back between repetitions\n- Cool down and stretch\n- Record heart rate after the run and again after 2 minutes if requested\n- Complete breathing exercises if prescribed',
    },
    'Rest day': {
      ...common, title: 'Rest day', location: '', reportAt: '', startAt: '', finishAt: '',
      instructions: 'Recovery\nRest means rest. Sleep as long as you need to recover from the training week.\n\nOptional activity\nIf you feel good, choose gentle non-impact cross-training such as cycling or swimming. Keep it easy and prioritize recovery.',
    },
    'Stretching': {
      ...common, title: 'Stretching session', location: 'Mindspace',
      instructions: 'Session focus\nCoach: add the mobility and stretching sequence for this session. Keep movements controlled and work within a comfortable range.\n\nBring along\n- Exercise mat\n- Water\n\nSession plan\n- Add the duration or repetitions for each movement\n- Include any breathing or cool-down instructions for the group',
    },
    'Beach Training': {
      ...common, title: 'Beach training', location: 'Beach location to be confirmed',
      instructions: 'Meet-up and conditions\nConfirm the meeting point, tide and surface conditions before publishing. Bring water and suitable footwear.\n\nSession plan\n- Warm-up: add easy running and mobility instructions\n- Main set: add the coach’s beach running or strength activities, distances and repetitions\n- Recovery: add rest intervals and hydration guidance\n- Cool-down: add an easy finish and stretching instructions\n\nSafety\nKeep the session appropriate for the surface and conditions. Members should stop if they feel pain or unwell.',
    },
    'Circuit Training': {
      ...common, title: 'Circuit training', location: 'Mindspace',
      instructions: 'Bring along\n- Water and electrolytes\n- Exercise mat\n- Any equipment listed by the coach\n\nCircuit plan\nAdd each station, work time or repetitions, and rest between stations.\n- Station 1: add exercise and duration/repetitions\n- Station 2: add exercise and duration/repetitions\n- Station 3: add exercise and duration/repetitions\n- Number of rounds: add rounds and recovery between rounds\n\nFinish\nAdd cool-down and stretching instructions.',
    },
    'Boot Camp': {
      ...common, title: 'Boot camp', location: 'Meeting point to be confirmed',
      instructions: 'What to bring\n- Water and electrolytes\n- Exercise mat, if needed\n- Any equipment listed by the coach\n\nSession plan\n- Warm-up: add the group warm-up\n- Main session: list each activity, duration or repetitions, and recovery\n- Team challenge: add details if planned\n- Cool-down: add recovery and stretching instructions\n\nCoach notes\nAdjust activities and intensity for the group. Members should stop if they feel pain or unwell.',
    },
    'Plyometrics': {
      ...common, title: 'Plyometrics session', location: 'Track / ground to be confirmed',
      instructions: 'Readiness and surface\nUse a suitable, clear surface and follow the coach’s demonstration. Keep repetitions controlled and allow recovery between sets.\n\nSession plan\n- Warm-up: add easy movement and dynamic preparation\n- Exercise 1: add movement, repetitions and sets\n- Exercise 2: add movement, repetitions and sets\n- Exercise 3: add movement, repetitions and sets\n- Recovery: add rest between sets\n- Cool-down: add easy movement and stretching\n\nMembers returning from a break or managing discomfort should check with the coach about an alternative.',
    },
    'ABC Drills': {
      ...common, title: 'ABC running drills', location: 'Track / ground to be confirmed',
      instructions: 'Drill sequence\nCoach: select the drills and give the distance, repetitions and recovery for each. Possible options include A-skips, B-skips, high knees, butt kicks and ankling.\n\nSession plan\n- Warm-up: add easy running and mobility\n- Drill 1: add distance/repetitions\n- Drill 2: add distance/repetitions\n- Drill 3: add distance/repetitions\n- Recovery: walk back or add a rest interval\n- Cool-down: add easy running and stretching\n\nFocus on relaxed, controlled movement and follow the coach’s demonstration.',
    },
  };
  return templates[kind as (typeof workoutKinds)[number]] ?? templates['Core training'];
}

function draftFrom(workout?: Workout): Draft {
  return workout ? { title: workout.title, date: workout.date, kind: workout.kind, location: workout.location, reportAt: workout.reportAt, startAt: workout.startAt, finishAt: workout.finishAt, instructions: instructionsOf(workout) } : templateFromKind('Core training');
}

function sectionsFromInstructions(instructions: string): WorkoutSection[] {
  return instructions.split(/\n\s*\n/).map((block, index) => {
    const [first, ...rest] = block.split('\n');
    const title = first?.trim() || `Instructions ${index + 1}`;
    const lines = rest.length ? rest : [first ?? ''];
    const items = lines.filter((line) => line.trim().startsWith('- ')).map((line) => line.trim().slice(2));
    const text = lines.filter((line) => !line.trim().startsWith('- ')).join(' ').trim();
    return { title, text: text || undefined, items: items.length ? items : undefined };
  }).filter((section) => section.text || section.items?.length);
}

function workoutFromRow(row: WorkoutRow): Workout {
  return {
    id: row.id,
    title: row.title,
    date: row.workout_date,
    kind: row.kind,
    location: row.location,
    reportAt: row.report_at,
    startAt: row.start_at,
    finishAt: row.finish_at,
    sections: sectionsFromInstructions(row.instructions),
  };
}

export default function WorkoutsView({ canManage, groupId, groupName }: { canManage: boolean; groupId: string; groupName: string }) {
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [filter, setFilter] = useState<'all' | 'upcoming' | 'past'>('all');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');
  const today = todayLocal();

  useEffect(() => {
    let active = true;
    async function loadWorkouts() {
      setLoading(true);
      setWorkouts([]);
      setSelectedId('');
      const { data, error } = await createClient().from('workouts').select('*').eq('group_id', groupId).order('workout_date', { ascending: false }).order('created_at', { ascending: false });
      if (!active) return;
      if (error) setLoadError(`Could not load workouts: ${error.message}. Apply the team-workouts SQL migration in Supabase, then try again.`);
      else {
        const loaded = ((data ?? []) as WorkoutRow[]).map(workoutFromRow);
        setWorkouts(loaded);
        setSelectedId((current) => current || loaded[0]?.id || '');
      }
      setLoading(false);
    }
    void loadWorkouts();
    return () => { active = false; };
  }, [groupId]);
  const visibleWorkouts = useMemo(() => workouts
    .filter((workout) => filter === 'all' || (filter === 'upcoming' ? workout.date >= today : workout.date < today))
    .sort((a, b) => b.date.localeCompare(a.date)), [filter, today, workouts]);
  const selected = visibleWorkouts.find((workout) => workout.id === selectedId) ?? visibleWorkouts[0];

  function openEditor(workout?: Workout) {
    setEditingId(workout?.id ?? null);
    setDraft(draftFrom(workout));
  }

  function selectWorkoutKind(kind: string) {
    setDraft((current) => current ? { ...templateFromKind(kind, current.date), kind } : current);
  }

  async function saveWorkout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setLoadError('');
    const supabase = createClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      setLoadError('Your session expired. Sign in again to publish this workout.');
      setSaving(false);
      return;
    }
    const row = {
      group_id: groupId,
      title: draft.title.trim(),
      workout_date: draft.date,
      kind: draft.kind.trim(),
      location: draft.location.trim(),
      report_at: draft.reportAt.trim(),
      start_at: draft.startAt.trim(),
      finish_at: draft.finishAt.trim(),
      instructions: draft.instructions.trim(),
      updated_at: new Date().toISOString(),
    };
    const result = editingId
      ? await supabase.from('workouts').update(row).eq('id', editingId).select('*').single()
      : await supabase.from('workouts').insert({ ...row, created_by: authData.user.id }).select('*').single();
    if (result.error) {
      setLoadError(`Could not ${editingId ? 'update' : 'publish'} workout: ${result.error.message}`);
      setSaving(false);
      return;
    }
    const updated = workoutFromRow(result.data as WorkoutRow);
    setWorkouts((current) => editingId ? current.map((workout) => workout.id === editingId ? updated : workout) : [updated, ...current]);
    setSelectedId(updated.id);
    setFilter('all');
    setDraft(null);
    setSavedNote(editingId ? `Workout updated for ${groupName}.` : `Workout published for ${groupName}.`);
    window.setTimeout(() => setSavedNote(''), 4500);
    setSaving(false);
  }

  async function deleteWorkout(workout: Workout) {
    if (deletingId) return;
    if (!window.confirm(`Delete “${workout.title}”? This removes it for all ${groupName} members.`)) return;
    setDeletingId(workout.id);
    setLoadError('');
    const { error } = await createClient().from('workouts').delete().eq('id', workout.id);
    if (error) {
      setLoadError(`Could not delete workout: ${error.message}`);
      setDeletingId(null);
      return;
    }
    const nextWorkout = visibleWorkouts.find((item) => item.id !== workout.id);
    setWorkouts((current) => current.filter((item) => item.id !== workout.id));
    setSelectedId(nextWorkout?.id ?? '');
    setSavedNote(`Workout deleted for ${groupName}.`);
    window.setTimeout(() => setSavedNote(''), 4500);
    setDeletingId(null);
  }

  return (
    <section className="workouts-view" aria-label="Team workouts">
      {loadError && <div className="banner err" role="alert">{loadError}</div>}
      {savedNote && <div className="banner workout-saved-note" role="status">{savedNote}</div>}

      <div className="card workouts-toolbar">
        <div>
          <h2>{groupName} workouts</h2>
          <p>Coach-published plans and instructions for this group.</p>
        </div>
        {canManage && <button type="button" className="btn" onClick={() => openEditor()} disabled={loading}>Publish for {groupName}</button>}
      </div>

      <div className="workout-filters" role="group" aria-label="Filter workouts">
        {([['all', 'All posts'], ['upcoming', 'Upcoming'], ['past', 'Past']] as const).map(([value, label]) => (
          <button key={value} type="button" className={`workout-filter${filter === value ? ' active' : ''}`} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>
        ))}
      </div>

      <div className="workouts-layout">
        <nav className="card workout-list" aria-label="Workout posts">
          {loading ? <p className="workout-empty muted">Loading workouts…</p> : visibleWorkouts.length ? visibleWorkouts.map((workout) => (
            <button key={workout.id} type="button" className={`workout-list-item${selected?.id === workout.id ? ' active' : ''}`} aria-current={selected?.id === workout.id ? 'true' : undefined} onClick={() => setSelectedId(workout.id)}>
              <span className="workout-kind">{workout.kind}</span>
              <b>{workout.title}</b>
              <span className="muted small">{dateLabel(workout.date, { weekday: 'short', day: 'numeric', month: 'short' })} · {workout.location}</span>
            </button>
          )) : <p className="workout-empty muted">No workouts here yet. Coaches can publish the first plan.</p>}
        </nav>

        {selected ? (
          <article className="card workout-detail">
            <header className="workout-detail-header">
              <div>
                <span className="workout-kind">{selected.kind}</span>
                <h2>{selected.title}</h2>
                <p className="workout-date">{dateLabel(selected.date)}</p>
              </div>
              {canManage && <div className="actions"><button type="button" className="btn ghost" onClick={() => shareWorkoutOnWhatsApp(selected, groupName)}>Share on WhatsApp</button><button type="button" className="btn ghost" onClick={() => openEditor(selected)}>Edit workout</button><button type="button" className="btn workout-delete" onClick={() => void deleteWorkout(selected)} disabled={deletingId === selected.id}>{deletingId === selected.id ? 'Deleting…' : 'Delete workout'}</button></div>}
            </header>
            <div className="workout-facts">
              <div><span>Location</span><b>{selected.location || 'Not specified'}</b></div>
              <div><span>Report</span><b>{selected.reportAt || 'Not specified'}</b></div>
              <div><span>Start</span><b>{selected.startAt || 'Not specified'}</b></div>
              <div><span>Finish</span><b>{selected.finishAt || 'Not specified'}</b></div>
            </div>
            <div className="workout-sections">
              {selected.sections.map((section, index) => (
                <section key={`${selected.id}-${index}`} className={`workout-section${section.tone ? ` ${section.tone}` : ''}`}>
                  <h3>{section.title}</h3>
                  {section.text && <p>{section.text}</p>}
                  {section.items && <ul>{section.items.map((item) => <li key={item}>{item}</li>)}</ul>}
                </section>
              ))}
            </div>
            <p className="workout-visible-note">Visible to all {groupName} members</p>
          </article>
        ) : (
          <div className="card workout-detail workout-empty-detail">Choose a workout to view the full plan.</div>
        )}
      </div>

      {draft && (
        <div className="overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDraft(null); }}>
          <form className="sheet workout-editor" role="dialog" aria-modal="true" aria-labelledby="workout-editor-title" onSubmit={saveWorkout}>
            <h2 id="workout-editor-title">{editingId ? `Edit ${groupName} workout` : `Publish ${groupName} workout`}</h2>
            <p className="hint">This workout will be visible to members of {groupName}.</p>
            <div className="workout-form-grid">
              <div className="workout-form-wide"><label htmlFor="workout-title">Workout title</label><input id="workout-title" required maxLength={100} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="For example, 4 x 4 Norwegian speed run" /></div>
              <div><label htmlFor="workout-date">Date</label><input id="workout-date" required type="date" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} /></div>
              <div><label htmlFor="workout-kind">Workout type</label><select id="workout-kind" required value={draft.kind} onChange={(event) => selectWorkoutKind(event.target.value)}>{!workoutKinds.includes(draft.kind as (typeof workoutKinds)[number]) && <option value={draft.kind}>{draft.kind} (existing type)</option>}{workoutKinds.map((kind) => <option key={kind} value={kind}>{kind}</option>)}</select><p className="hint">Choosing a type fills in an editable starting plan.</p></div>
              <div className="workout-form-wide"><label htmlFor="workout-location">Location</label><input id="workout-location" maxLength={120} value={draft.location} onChange={(event) => setDraft({ ...draft, location: event.target.value })} placeholder="Meeting point or route" /></div>
              <div><label htmlFor="workout-report">Reporting time</label><input id="workout-report" maxLength={40} value={draft.reportAt} onChange={(event) => setDraft({ ...draft, reportAt: event.target.value })} placeholder="5:40 AM" /></div>
              <div><label htmlFor="workout-start">Start time</label><input id="workout-start" maxLength={40} value={draft.startAt} onChange={(event) => setDraft({ ...draft, startAt: event.target.value })} placeholder="5:45 AM sharp" /></div>
              <div><label htmlFor="workout-finish">Finish time</label><input id="workout-finish" maxLength={40} value={draft.finishAt} onChange={(event) => setDraft({ ...draft, finishAt: event.target.value })} placeholder="7:00 AM" /></div>
              <div className="workout-form-wide"><label htmlFor="workout-instructions">Workout plan and instructions</label><textarea id="workout-instructions" required rows={11} value={draft.instructions} onChange={(event) => setDraft({ ...draft, instructions: event.target.value })} placeholder={'Safety notes\nDescribe precautions or who should rest.\n\nMain workout\nList the intervals, pace, or distance.\n- Example step'} /><p className="hint">Separate sections with a blank line. Start list items with a hyphen.</p></div>
            </div>
            <div className="row"><button type="button" className="btn ghost" onClick={() => setDraft(null)}>Cancel</button><button type="submit" className="btn" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Publish workout'}</button></div>
          </form>
        </div>
      )}
    </section>
  );
}
