/* One planned life activity, one Hearth record — however it was made.

   Hearth had two planning stacks that never met. `PLANS` is what every screen renders and
   what a tap creates. `hearth_occurrences_v1` is what the command layer, the calendar
   sync, and the agent's tools operate on. Nothing wrote `plan.occurrenceId`, nothing called
   `migrateFromPlans`, and so the two stores went on describing the same dinner without
   either being able to see the other.

   That is not merely untidy. It is the one failure a user notices: a plan exported to Apple
   Calendar through the export sheet held its event id on the plan and created no link
   record, so when the agent later committed an occurrence for the same dinner, the sync
   coordinator looked for a link, found none, and wrote a **second** calendar event. Two
   dinners, one evening, and the user has to work out which to delete.

   This file is the join. It is deliberately a bridge rather than a rewrite: `PLANS` keeps
   the workflow Tending owns — reach out, awaiting a reply, elapsed, reflected, released —
   and the Occurrence becomes the canonical record of the *activity itself*: when it is,
   where, who is coming, whether it happened, and which calendar event it is.

   The authority rule follows the one the calendar stack already documents.

     · While a plan has no calendar event, the plan is where the user edits and the
       occurrence follows it.
     · Once it has one, the calendar owns schedule facts, so the occurrence's time is
       projected back onto the plan rather than overwritten by it.
     · The workflow state always follows the plan, because Tending is where the user says
       what happened and no calendar has an opinion about it.

   Reconciliation is idempotent by `legacyPlanId` and writes nothing when nothing differs,
   so it is safe to run at every boot and after every plan change. */
(function installPlanBridge(root, factory) {
  const api = factory();
  if (root) root.HearthPlanBridge = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function planBridgeFactory() {
  'use strict';

  const finite = (value, fallback) => {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };

  /* Exactly the three places app.js already looks for a link, so a plan written by an
     older build is recognised rather than adopted a second time. */
  const statedOccurrenceId = plan =>
    plan?.occurrenceId || plan?.calendarOccurrenceId || plan?.schedule?.occurrenceId || null;

  const participantsOf = plan => (Array.isArray(plan?.personIds) && plan.personIds.length)
    ? plan.personIds
    : (plan?.personId !== undefined && plan?.personId !== null ? [plan.personId] : []);

  const sameIds = (left, right) => left.length === right.length
    && left.every((value, index) => value === right[index]);

  /* A plan `releaseDeleted` let go because its calendar event was deleted, and still let go. It
     says so in the two places that release writes and nothing else does; a plan opened again is
     no longer released, and is a plan like any other. */
  const releasedWithItsEvent = plan => plan?.state === 'released' && (plan.outcome === 'calendar_deleted'
    || (Array.isArray(plan.stateLog) && plan.stateLog.some(entry => entry && entry.source === 'calendar_deleted')));

  function createPlanBridge({ occurrences, links, plans, persistPlans, lifecycleOf, now = Date.now } = {}) {
    if (!occurrences || !links) throw new Error('createPlanBridge requires occurrences and links');
    if (typeof plans !== 'function' || typeof persistPlans !== 'function') {
      throw new Error('createPlanBridge requires plans() and persistPlans()');
    }
    if (typeof lifecycleOf !== 'function') throw new Error('createPlanBridge requires lifecycleOf(plan)');

    const list = () => (plans() || []).filter(Boolean);
    const planById = planId => list().find(plan => String(plan.id) === String(planId)) || null;
    const planForOccurrence = occurrenceId => list().find(plan => {
      if (String(statedOccurrenceId(plan) || '') === String(occurrenceId)) return true;
      const occurrence = occurrences.find(occurrenceId);
      return !!occurrence && occurrence.legacyPlanId !== null && occurrence.legacyPlanId === String(plan.id);
    }) || null;

    /* The occurrence this plan is. Created if it has none, adopted if a previous run made
       one and the write-back did not land — which is why the lookup by `legacyPlanId`
       comes before creating anything. Without it a half-finished migration would build a
       second occurrence for every plan on the next launch. */
    function ensureOccurrence(plan, { fromPlan } = {}) {
      if (!plan || plan.id === undefined || plan.id === null) return { ok: false, reason: 'invalid_plan' };

      const stated = statedOccurrenceId(plan);
      const statedOccurrence = stated ? occurrences.find(stated) : null;
      if (statedOccurrence) {
        /* The join, recorded on the occurrence's side as well. An older build could point a
           plan at an occurrence without naming the plan back, and `legacyPlanId` is how the
           occurrence store knows a plan owns it — so without this, "did it happen?" could be
           answered beside the plan and then overwritten from it at the next reconciliation.
           Written once, and only where nothing is named yet. */
        if (statedOccurrence.legacyPlanId === null) {
          const stamped = occurrences.update(statedOccurrence.id, { legacyPlanId: String(plan.id) });
          if (!stamped.ok) return { ok: false, reason: stamped.reason, occurrenceId: String(stated) };
        }
        return { ok: true, occurrenceId: String(stated), created: false };
      }

      /* A plan that was joined and whose occurrence is now gone must never be rebuilt.

         Occurrences are cancelled, not removed — the single exception is the sync
         coordinator confirming, on a clean year-wide sweep, that the calendar event was
         deleted. Hearth and Apple Calendar are one shared time layer, so that deletion is
         the user letting the plan go. Reconciling it back into existence would resurrect a
         dinner they cancelled in Calendar, which is the worst possible reading of "keep
         them in step". */
      if (stated) return { ok: false, reason: 'occurrence_deleted', occurrenceId: String(stated) };

      /* Nor rebuilt on the pass after. Releasing clears the pointer so nothing follows it, which
         left the guard above nothing to find next time — and the next reconciliation built the
         plan a fresh, cancelled occurrence it never had, writing on its second run what its first
         had just settled. */
      if (releasedWithItsEvent(plan)) return { ok: false, reason: 'occurrence_deleted', occurrenceId: null };

      const adopted = occurrences.byLegacyPlanId(plan.id);
      if (adopted) {
        return writeBack(plan, adopted.id)
          ? { ok: true, occurrenceId: adopted.id, created: false, adopted: true }
          : { ok: false, reason: 'persistence_failed' };
      }

      const draft = fromPlan(plan);
      if (!draft) return { ok: false, reason: 'invalid_plan' };
      const created = occurrences.create({ ...draft, id: undefined, legacyPlanId: String(plan.id) });
      if (!created.ok) return { ok: false, reason: created.reason };
      if (!writeBack(plan, created.occurrence.id)) {
        occurrences.remove(created.occurrence.id);
        return { ok: false, reason: 'persistence_failed' };
      }
      return { ok: true, occurrenceId: created.occurrence.id, created: true };
    }

    function writeBack(plan, occurrenceId) {
      if (String(plan.occurrenceId || '') === String(occurrenceId)) return true;
      const previous = plan.occurrenceId;
      plan.occurrenceId = String(occurrenceId);
      if (persistPlans(plans()) === false) {
        if (previous === undefined) delete plan.occurrenceId; else plan.occurrenceId = previous;
        return false;
      }
      return true;
    }

    /* An event this plan already put on the calendar through the old export path.

       `plan.calendarWrite.eventId` is not a guess — it is the identifier Apple Calendar
       returned when Hearth created the event, recorded at the moment of the write. Turning
       it into a proper link is what stops the sync coordinator from creating a second
       event for the same evening.

       The modification-date baseline is deliberately left null. Hearth never saw one for
       these, and inventing one would make every such event look either freshly synced or
       externally modified. Null means "no baseline yet", and the first successful pull
       records the real one. */
    function adoptLegacyCalendarWrite(plan, occurrenceId) {
      const eventId = plan?.calendarWrite?.eventId;
      if (!eventId) return { ok: true, adopted: false };
      const existing = links.forOccurrence(occurrenceId);
      if (existing && existing.externalEventIdentifier) {
        return { ok: true, adopted: false, alreadyLinked: true };
      }
      /* A link deliberately let go is not adopted back. `unlinked` is what the user unlinking,
         a conflict resolved by unlinking, and the sync coordinator letting go of an answered
         plan's event all leave behind — and `plan.calendarWrite` outlives every one of them, so
         without this the next reconciliation would re-link at the next launch, and the year-wide
         deletion sweep would run again every time. This adopts only a plan that has never had a
         link record at all, which is the one case it was built for. */
      if (existing && existing.syncStatus === 'unlinked') {
        return { ok: true, adopted: false, released: true };
      }
      const upserted = links.upsert({
        occurrenceId,
        externalEventIdentifier: String(eventId),
        lastKnownExternalModificationDate: null,
        lastSuccessfulSyncDate: null,
        syncStatus: 'synced'
      });
      return upserted.ok ? { ok: true, adopted: true, link: upserted.link } : { ok: false, reason: upserted.reason };
    }

    /* Bring one plan and its occurrence into agreement, writing only what actually differs.

       The diff matters more than it looks: this runs at boot and after every plan change,
       and an unconditional update would rewrite the whole occurrence store on every render
       and move `updatedAt` on records nothing touched. */
    function syncPlan(plan, { fromPlan }) {
      const ensured = ensureOccurrence(plan, { fromPlan });
      if (!ensured.ok) return ensured;
      const occurrenceId = ensured.occurrenceId;
      adoptLegacyCalendarWrite(plan, occurrenceId);

      const occurrence = occurrences.find(occurrenceId);
      if (!occurrence) return { ok: false, reason: 'not_found' };
      const link = links.forOccurrence(occurrenceId);
      const linked = !!(link && link.externalEventIdentifier);
      const state = lifecycleOf(plan);

      const patch = {};
      if (occurrence.lifecycleStatus !== state.lifecycleStatus) patch.lifecycleStatus = state.lifecycleStatus;
      if (occurrence.occurredAt !== state.occurredAt) patch.occurredAt = state.occurredAt;
      /* "It didn't happen" as against "let go". Both close the plan as cancelled; only the
         plan's own answer says which, and the canonical record should say it too. */
      const outcome = state.outcome ?? null;
      if ((occurrence.outcome ?? null) !== outcome) patch.outcome = outcome;

      const participants = [...new Set(participantsOf(plan).map(String))];
      if (!sameIds(occurrence.participantIds, participants)) patch.participantIds = participants;

      const title = String(plan.what || plan.activity || plan.title || 'Time together').slice(0, 200);
      if (occurrence.title !== title) patch.title = title;

      /* Time. Unlinked, the plan is where the user edits and the occurrence follows it.
         Linked, the calendar owns the schedule and the occurrence already holds what the
         calendar last said, so the plan is the one brought up to date.

         Once the occurrence has been answered, its time is history and the plan does not move
         it: the store refuses to, and asking would fail the rest of this patch with it. */
      let planPatched = false;
      const answered = typeof occurrences.isAnswered === 'function' && occurrences.isAnswered(occurrence);
      if (!linked) {
        const minutes = finite(plan.durationMinutes, 60);
        if (!answered && occurrence.startDate !== state.startDate) {
          patch.startDate = state.startDate;
          patch.endDate = state.startDate === null ? null : state.startDate + minutes * 60000;
        }
      } else if (occurrence.startDate !== null && finite(plan.whenTimestamp, null) !== occurrence.startDate) {
        plan.whenTimestamp = occurrence.startDate;
        plan.whenLabel = new Date(occurrence.startDate).toLocaleString(undefined, {
          weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
        });
        planPatched = true;
      }

      if (Object.keys(patch).length) {
        const updated = occurrences.update(occurrenceId, patch);
        if (!updated.ok) return { ok: false, reason: updated.reason, occurrenceId };
      }
      if (planPatched && persistPlans(plans()) === false) return { ok: false, reason: 'persistence_failed', occurrenceId };

      return {
        ok: true,
        occurrenceId,
        created: ensured.created === true,
        changed: Object.keys(patch).length > 0 || planPatched
      };
    }

    /* Adopt everything at once. Safe to call repeatedly: a plan already joined to an
       occurrence is checked and left alone, and nothing is created twice. */
    function reconcile({ fromPlan } = {}) {
      if (typeof fromPlan !== 'function') return { ok: false, reason: 'missing_projection' };
      const summary = { ok: true, checked: 0, created: 0, changed: 0, adoptedLinks: 0, released: 0, failed: [] };
      for (const plan of list()) {
        summary.checked += 1;
        const hadLegacyEvent = !!plan?.calendarWrite?.eventId;
        const before = hadLegacyEvent ? links.forOccurrence(statedOccurrenceId(plan) || '') : null;
        const result = syncPlan(plan, { fromPlan });
        if (result.reason === 'occurrence_deleted') {
          if (releaseDeleted(plan)) summary.released += 1;
          continue;
        }
        if (!result.ok) { summary.failed.push({ planId: String(plan.id), reason: result.reason }); continue; }
        if (result.created) summary.created += 1;
        if (result.changed) summary.changed += 1;
        if (hadLegacyEvent && !(before && before.externalEventIdentifier)) {
          const after = links.forOccurrence(result.occurrenceId);
          if (after && after.externalEventIdentifier) summary.adoptedLinks += 1;
        }
      }
      summary.ok = summary.failed.length === 0;
      return summary;
    }

    /* The plan side of an event deleted in Apple Calendar. It leaves Tending and stays in
       profile history, exactly as a plan cancelled by tap does, and the stale pointer is
       cleared so nothing tries to follow it again. The `calendarWrite` note goes with it:
       leaving it would have the next reconciliation adopt a link to an event that is not
       there. */
    function releaseDeleted(plan) {
      if (plan.state === 'released' && !plan.occurrenceId) return false;
      plan.state = 'released';
      plan.done = true;
      plan.outcome = plan.outcome || 'calendar_deleted';
      plan.cancelledAt = plan.cancelledAt || now();
      plan.stateLog = Array.isArray(plan.stateLog) ? plan.stateLog : [];
      plan.stateLog.push({ state: 'released', at: now(), source: 'calendar_deleted' });
      delete plan.occurrenceId;
      delete plan.calendarWrite;
      return persistPlans(plans()) !== false;
    }

    /* The other direction, used after a command changes an occurrence: put the new time
       and the new lifecycle onto the plan every Hearth surface renders, so a plan moved by
       voice moves in Tending too. */
    function projectToPlan(occurrenceId) {
      const plan = planForOccurrence(occurrenceId);
      if (!plan) return { ok: true, projected: false, reason: 'no_plan' };
      const occurrence = occurrences.find(occurrenceId);
      if (!occurrence) return { ok: false, reason: 'not_found' };

      let changed = false;
      if (occurrence.startDate !== null && finite(plan.whenTimestamp, null) !== occurrence.startDate) {
        plan.whenTimestamp = occurrence.startDate;
        plan.whenLabel = new Date(occurrence.startDate).toLocaleString(undefined, {
          weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
        });
        changed = true;
      }
      if (occurrence.title && plan.what !== occurrence.title) { plan.what = occurrence.title; changed = true; }
      if (occurrence.location !== undefined && plan.location !== occurrence.location) { plan.location = occurrence.location; changed = true; }
      /* Cancelling reaches the plan, because a plan let go by voice that stays open in
         Tending is Hearth disagreeing with itself in front of the user. Completion does
         not: Tending owns what "it happened" means, including the memory it creates. */
      if (occurrence.lifecycleStatus === 'cancelled' && plan.state !== 'released') {
        plan.state = 'released';
        plan.done = true;
        plan.outcome = plan.outcome || 'cancelled';
        plan.cancelledAt = plan.cancelledAt || now();
        plan.stateLog = Array.isArray(plan.stateLog) ? plan.stateLog : [];
        plan.stateLog.push({ state: 'released', at: now() });
        changed = true;
      }
      if (!changed) return { ok: true, projected: false };
      if (persistPlans(plans()) === false) return { ok: false, reason: 'persistence_failed' };
      return { ok: true, projected: true, planId: String(plan.id) };
    }

    /* Does this occurrence already exist as something the user can see? Asked before a new
       plan is made from a calendar event, so an event Hearth itself created never comes
       back in as a second plan. */
    function isRepresented(externalEventIdentifier) {
      const link = links.byExternalId(externalEventIdentifier);
      if (!link) return { represented: false };
      const occurrence = occurrences.find(link.occurrenceId);
      return {
        represented: !!occurrence,
        occurrenceId: link.occurrenceId,
        planId: occurrence ? (planForOccurrence(link.occurrenceId)?.id ?? null) : null
      };
    }

    return Object.freeze({
      ensureOccurrence, adoptLegacyCalendarWrite, syncPlan, reconcile, releaseDeleted,
      projectToPlan, planForOccurrence, planById, isRepresented, statedOccurrenceId
    });
  }

  return Object.freeze({ createPlanBridge, statedOccurrenceId });
});
