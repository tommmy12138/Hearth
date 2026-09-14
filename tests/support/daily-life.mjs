/* One ordinary morning, as a fixture.

   Phase 18 is judged by opening Hearth and seeing whether the day makes sense, so the browser
   suite and anyone evaluating the screen by eye need the same small, believable life to open
   it on. Six people and one thing each — enough to have a hierarchy, too few to be a list:

     Sarah Park   a promise due today              → Today, first
     Carly Chen   dinner tonight, on a Tending card → Today
     James Ortiz  "I should catch up with James"   → Today, the one intention with room
     Noah Reyes   a reminder due today, already let rest → nowhere
     Mom          her birthday on a stated date this week → Coming up
     Priya Shah   coffee yesterday                 → only on her page

   Every write goes through the typed tool boundary the model calls, so identity, provenance
   and the plan projection come from the product's own paths. The one exception is the Tending
   plan card, which is pushed as a plan row and reconciled — the way `browser-core-loop.mjs`
   already builds one, because that is how a plan made in the Gathering arrives.

   Times are anchored to the moment of seeding and clamped inside today, so the morning is the
   same morning whenever the suite runs. The last quarter hour before midnight is waited out,
   because a scenario that starts then cannot keep an evening both later today and still ahead
   of the clock for as long as it takes to run.

   Not a test file. Lives under `tests/support/` so `node --test tests/*.mjs` does not collect
   it. */

const MINUTE = 60000;

export const DAILY_LIFE_PEOPLE = Object.freeze([
  ['Sarah Park', 'The user promised to send her the internship information today'],
  ['Carly Chen', 'The user has dinner with her tonight'],
  ['James Ortiz', 'The user said they should catch up with him'],
  ['Noah Reyes', 'The user asked to be reminded to return his ladder'],
  ['Mom', 'Her birthday is this week'],
  ['Priya Shah', 'The user had coffee with her yesterday']
]);

export async function waitOutMidnight(sleep) {
  const lateEvening = new Date(); lateEvening.setHours(23, 45, 0, 0);
  const now = Date.now();
  if (now >= lateEvening.getTime()) await sleep(lateEvening.getTime() + 16 * MINUTE - now);
}

/* Later today, never tomorrow: `minutes` ahead of now, or the last minute of the day. */
export function laterToday(minutes) {
  const last = new Date(); last.setHours(23, 59, 0, 0);
  return new Date(Math.min(Date.now() + minutes * MINUTE, last.getTime()));
}
export function dayAt(days, hour, minute = 0) {
  const at = new Date(); at.setDate(at.getDate() + days); at.setHours(hour, minute, 0, 0);
  return at;
}
const dateOnly = at => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;

export async function seedDailyLife({ call, evaluate, mutation, sleep }) {
  await waitOutMidnight(sleep);
  const ids = {};
  for (const [name, reason] of DAILY_LIFE_PEOPLE) {
    const added = await call('add_hearth_person', { name, reason });
    ids[name] = added?.value?.personId ?? null;
  }

  const dinnerAt = laterToday(150);
  const dinner = await evaluate(`(() => {
    const person = ${JSON.stringify(ids['Carly Chen'])};
    PLANS.push({ id: 'plan-daily-dinner', personId: person, personIds: [String(person)], activity: 'Dinner', what: 'Dinner at Lucia’s',
      whenTimestamp: ${dinnerAt.getTime()}, planned: Date.now() - 3 * 86400000, done: false, state: 'confirmed', everConfirmed: true });
    savePlans();
    hearthReconcilePlans('daily-life');
    return PLANS.find(p => p.id === 'plan-daily-dinner').occurrenceId || null;
  })()`);

  const promise = await call('create_commitment', {
    mutation_id: mutation(), person_ref: 'Sarah Park', text: 'send her the internship information', kind: 'promise',
    due_at: laterToday(90).toISOString(), owed_to_ref: 'Sarah Park'
  });
  const intention = await call('create_commitment', {
    mutation_id: mutation(), person_ref: 'James Ortiz', text: 'catch up with James', kind: 'intention', completion_effect: 'interaction'
  });
  const reminder = await call('create_commitment', {
    mutation_id: mutation(), person_ref: 'Noah Reyes', text: 'return Noah’s ladder', kind: 'reminder', due_at: laterToday(120).toISOString()
  });
  await call('record_interaction', {
    mutation_id: mutation(), person_refs: ['Priya Shah'], channel: 'in_person', title: 'Coffee with Priya', occurred_at: dayAt(-1, 10).toISOString()
  });
  const birthdayOn = dayAt(5, 12);
  await call('remember_life_context', {
    mutation_id: mutation(), notes: [{ person_ref: 'Mom', kind: 'life_event', text: 'her birthday', occurred_on: dateOnly(birthdayOn), confidence: 'stated' }]
  });

  const commitments = {
    promise: promise?.value?.written?.intentions?.[0] ?? null,
    intention: intention?.value?.written?.intentions?.[0] ?? null,
    reminder: reminder?.value?.written?.intentions?.[0] ?? null
  };
  /* Noah's reminder was let rest on an earlier morning. Dismissed through attention's own
     ledger, the way the button does it, so what is being tested is the real suppression. */
  const rested = await evaluate(`(() => { const attention = hearthAttention(); return attention ? attention.dismiss('commitment:${commitments.reminder}') : null; })()`);

  return { people: ids, dinner: { planId: 'plan-daily-dinner', occurrenceId: dinner, at: dinnerAt.getTime() }, commitments, birthdayOn: birthdayOn.getTime(), rested };
}
