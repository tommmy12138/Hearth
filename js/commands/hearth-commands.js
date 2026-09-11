/* One way to change a plan.

   A tap in Tending, a time chosen in a Gathering, a sentence said to the agent, and a
   notification action all arrive here. Before this existed each of those had its own
   idea of what "move the dinner" meant, which is how the same plan could read two ways
   in two places and how a voice path could reach a calendar write without the review a
   button would have required.

   Two rules hold the whole thing together.

   Nothing that touches Apple Calendar happens without a confirmation the user actually
   saw. The agent gets no exemption; it proposes, and a proposal is inert until confirmed.

   A receipt says what happened, not what was attempted. If Hearth's own record was saved
   and the calendar write failed, the receipt says exactly that. Reporting a success that
   did not occur is the one failure mode that would make the whole feature untrustworthy,
   because the user would stop checking. */
(function installHearthCommands(root, factory) {
  const api = factory();
  if (root) root.HearthCommands = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function commandsFactory() {
  'use strict';

  // Commands that reach outside Hearth. Everything here needs a confirmed intent.
  const EXTERNAL = Object.freeze(['commit_occurrence', 'update_calendar_event', 'cancel_occurrence', 'unlink_calendar_event', 'resolve_calendar_conflict']);

  const describeTime = (ms, formatter) => {
    if (ms === null || ms === undefined) return 'no time yet';
    if (typeof formatter === 'function') { try { return formatter(ms); } catch (e) {} }
    return new Date(ms).toISOString();
  };

  function createHearthCommandService({
    occurrences, links, sync, confirm = null, now = Date.now, emit = null, formatTime = null,
    onChanged = null
  } = {}) {
    if (!occurrences || !links || !sync) throw new Error('createHearthCommandService requires occurrences, links and sync');
    const announce = (type, detail) => { if (typeof emit === 'function') { try { emit(type, detail); } catch (e) {} } };
    const when = ms => describeTime(ms, formatTime);
    /* Every successful mutation says so, so the plan the user sees in Tending follows the
       occurrence rather than drifting from it. Injected, because whether a plan exists at
       all is not this layer's business. */
    const changed = (occurrenceId, reason) => {
      if (typeof onChanged !== 'function') return;
      try { onChanged(occurrenceId, reason); } catch (e) {}
    };

    // Does this command, right now, actually have an Apple Calendar event to touch?
    const reachesCalendar = occurrenceId => {
      const link = links.forOccurrence(occurrenceId);
      return !!(link && link.externalEventIdentifier);
    };

    /* The confirmation gate. A command that reaches outside Hearth and has no confirmer
       is refused rather than allowed through — a missing gate must fail closed, or a
       wiring mistake becomes a silent permission to write to someone's calendar.

       `reaches` lets a command say that this particular call will not leave Hearth. Moving
       a plan that has no calendar event writes nothing outward, so asking "may I change
       your calendar?" about it is a question with no subject — and one the user learns to
       dismiss without reading, which is how a confirmation stops being one. The gate is
       unchanged wherever something really does leave the device. */
    async function confirmed(command, prompt, { reaches = true } = {}) {
      if (!EXTERNAL.includes(command) || reaches === false) return true;
      if (typeof confirm !== 'function') return false;
      try { return (await confirm({ command, ...prompt })) === true; }
      catch (e) { return false; }
    }

    const receipt = (ok, message, extra = {}) => ({ ok, message, at: now(), ...extra });

    /* A plan the user has said happened, or didn't, keeps the day it was held for, and there is
       nothing left to let go of. Two sentences, because those are two different refusals, and
       each says what is still there and what the user can do instead. */
    const ANSWERED = 'You told Hearth how this one went, so it keeps its day. Nothing was changed. You can make a new plan for another day.';
    const ANSWERED_STANDS = 'You told Hearth how this one went, so it stays in your shared history. Nothing was changed.';
    const isAnswered = occurrence => !!occurrence && typeof occurrences.isAnswered === 'function' && occurrences.isAnswered(occurrence);

    /* Draft and proposed states write nothing outward, so these need no confirmation.
       Exploring a Thursday is not claiming it. */
    async function propose_occurrence(input = {}) {
      const created = occurrences.create({ ...input, lifecycleStatus: input.lifecycleStatus || 'draft' });
      if (!created.ok) return receipt(false, 'Hearth could not keep this plan. Nothing was saved.', { reason: created.reason });
      announce('occurrence:created', { occurrenceId: created.occurrence.id });
      return receipt(true, 'Kept in Hearth. Nothing is on your calendar yet.', { occurrence: created.occurrence });
    }

    async function propose_occurrence_change(occurrenceId, changes = {}) {
      const updated = occurrences.update(occurrenceId, changes);
      if (!updated.ok && updated.reason === 'answered') return receipt(false, ANSWERED, { reason: 'answered' });
      if (!updated.ok) return receipt(false, 'Hearth could not change this plan.', { reason: updated.reason });
      announce('occurrence:updated', { occurrenceId });
      changed(occurrenceId, 'proposed_change');
      return receipt(true, 'Updated in Hearth.', { occurrence: updated.occurrence });
    }

    /* Something that already happened.

       Not a plan, and deliberately not one: "I ran into Ryan after church" had no
       intention behind it, and inventing a plan for it purely so the record has somewhere
       to live would put a fictional Sunday afternoon into Tending. It carries no start
       date, so it can never reach a calendar, and it writes nothing outward — which is why
       it needs no confirmation. */
    async function record_interaction(input = {}) {
      const created = occurrences.recordInteraction(input);
      if (!created.ok) return receipt(false, 'Hearth could not keep this.', { reason: created.reason });
      announce('occurrence:interaction', { occurrenceId: created.occurrence.id });
      return receipt(true, 'Kept in Hearth.', { occurrence: created.occurrence });
    }

    /* What the user said about a plan whose time has come: it happened, or it did not.

       Local only, both ways. The calendar does not need to hear that dinner went ahead, and
       an evening that fell through is still an evening that was on it — the event stays
       exactly where it is either way, which is why neither answer asks for confirmation.

       The store decides everything that matters — whether the plan has begun, whether a plan
       in Tending owns the question, whether it was already answered, and whether this answer
       disagrees with that one. The receipt reports what it decided rather than what was
       asked for, so a second tap reads as nothing having changed rather than as a second
       success. */
    const SETTLE_REFUSED = Object.freeze({
      not_found: 'Hearth could not find this plan.',
      not_yet: 'This plan hasn’t happened yet. Nothing was changed.',
      not_scheduled: 'This plan does not have a time yet. Nothing was changed.',
      owned_by_plan: 'This plan is answered on its card in Tending. Nothing was changed.',
      already_settled: 'Hearth already has an answer for this plan. Nothing was changed.'
    });
    function settle(occurrenceId, answer, options = {}) {
      const settled = occurrences.settleOutcome(occurrenceId, answer, options);
      if (!settled.ok) {
        return receipt(false, SETTLE_REFUSED[settled.reason] || 'Hearth could not update this plan. Nothing was changed.',
          { reason: settled.reason, outcome: settled.outcome ?? null, changed: false });
      }
      if (!settled.changed) {
        return receipt(true, 'Hearth already has this. Nothing was changed.', { outcome: settled.outcome, changed: false, occurrence: settled.occurrence });
      }
      announce('occurrence:updated', { occurrenceId });
      changed(occurrenceId, answer);
      return receipt(true, answer === 'happened' ? 'Kept in Hearth.' : 'Kept in Hearth. Your calendar is unchanged.',
        { outcome: settled.outcome, changed: true, occurrence: settled.occurrence });
    }
    const mark_occurrence_happened = async (occurrenceId, options = {}) => settle(occurrenceId, 'happened', options);
    const mark_occurrence_did_not_happen = async occurrenceId => settle(occurrenceId, 'did_not_happen');

    /* The user changing their answer: it happened after all, or it didn't.

       Its own command, and not a looser `settle`, so the other button on a question still
       cannot flip an answer by landing there. Only a surface whose control says it changes the
       answer calls this — never the agent, which has no tool for it — and it names one plan by
       its id. Local only, like the answer it corrects: the calendar is not told either way.

       The receipt carries what the answer was before, because the surface has one consequence
       of its own to put back: the outreach clock an "it happened" moved. */
    const CORRECT_REFUSED = Object.freeze({
      not_found: 'Hearth couldn’t find this plan.',
      owned_by_plan: 'This one was answered in Tending, and can’t be changed here yet. Nothing was changed.',
      not_scheduled: 'This plan doesn’t have a time. Nothing was changed.',
      not_answered: 'Hearth doesn’t have an answer for this plan yet. Nothing was changed.'
    });
    async function correct_occurrence_outcome(occurrenceId, answer) {
      const corrected = occurrences.correctOutcome(occurrenceId, answer);
      if (!corrected.ok) {
        return receipt(false, CORRECT_REFUSED[corrected.reason] || 'Hearth could not change this answer. Nothing was changed.',
          { reason: corrected.reason, outcome: corrected.outcome ?? null, changed: false });
      }
      if (!corrected.changed) {
        return receipt(true, 'Hearth already has this. Nothing was changed.', { outcome: corrected.outcome, previous: corrected.previous, changed: false, occurrence: corrected.occurrence });
      }
      announce('occurrence:updated', { occurrenceId });
      changed(occurrenceId, 'corrected');
      return receipt(true, answer === 'happened' ? 'Now kept as time together.' : 'Now marked as didn’t happen.',
        { outcome: corrected.outcome, previous: corrected.previous, changed: true, occurrence: corrected.occurrence });
    }

    /* Confirming a plan is the moment it becomes real enough for the calendar. */
    async function commit_occurrence(occurrenceId) {
      const occurrence = occurrences.find(occurrenceId);
      if (!occurrence) return receipt(false, 'Hearth could not find this plan.', { reason: 'not_found' });
      if (occurrence.startDate === null) return receipt(false, 'This plan does not have a time yet.', { reason: 'no_time' });
      /* Confirming an answered plan would make "it didn't happen" into a plan that is coming up
         — the lifecycle it writes has no room for the answer — and put an evening already over
         back on the calendar. Refused before anything is asked. */
      if (isAnswered(occurrence)) return receipt(false, ANSWERED, { reason: 'answered' });
      const agreed = await confirmed('commit_occurrence', {
        summary: `Add “${occurrence.title}” to your calendar for ${when(occurrence.startDate)}?`,
        occurrenceId
      });
      if (!agreed) return receipt(false, 'Nothing was added to your calendar.', { reason: 'not_confirmed' });
      occurrences.update(occurrenceId, { lifecycleStatus: 'confirmed', confirmationStatus: 'confirmedByUser' });
      const linked = await sync.linkAndCreate(occurrenceId);
      changed(occurrenceId, 'committed');
      if (!linked.ok) {
        return receipt(true, `“${occurrence.title}” is confirmed in Hearth, but could not be added to Apple Calendar (${linked.reason}). It is safe here, and you can try again.`,
          { reason: linked.reason, externalWritten: false, occurrenceKept: true });
      }
      if (linked.alreadyLinked) return receipt(true, 'This plan is already on your calendar.', { externalWritten: false });
      return receipt(true, `“${occurrence.title}” was added to your calendar for ${when(occurrence.startDate)}. No one was invited.`, { externalWritten: true });
    }

    async function update_calendar_event(occurrenceId, changes = {}, options = {}) {
      const occurrence = occurrences.find(occurrenceId);
      if (!occurrence) return receipt(false, 'Hearth could not find this plan.', { reason: 'not_found' });
      // Asked before the confirmation, so nobody is asked to approve a move that cannot happen.
      if (isAnswered(occurrence) && ((changes.startDate !== undefined && changes.startDate !== occurrence.startDate)
        || (changes.endDate !== undefined && changes.endDate !== occurrence.endDate))) {
        return receipt(false, ANSWERED, { reason: 'answered' });
      }
      const nextStart = changes.startDate !== undefined ? changes.startDate : occurrence.startDate;
      const agreed = await confirmed('update_calendar_event', {
        summary: `Move “${occurrence.title}” from ${when(occurrence.startDate)} to ${when(nextStart)}?`,
        occurrenceId, changes
      }, { reaches: reachesCalendar(occurrenceId) });
      if (!agreed) return receipt(false, 'Nothing was changed.', { reason: 'not_confirmed' });
      const pushed = await sync.pushUpdate(occurrenceId, changes, options);
      if (pushed.ok) changed(occurrenceId, 'moved');
      if (!pushed.ok) {
        if (pushed.reason === 'conflict') {
          return receipt(false, 'This event also changed in Apple Calendar. Choose which version to keep before moving it again.', { reason: 'conflict' });
        }
        if (pushed.reason === 'answered') return receipt(false, ANSWERED, { reason: 'answered' });
        return receipt(false, 'Hearth could not change this plan.', { reason: pushed.reason });
      }
      if (pushed.externalWritten) {
        return receipt(true, `“${occurrence.title}” was moved to ${when(nextStart)}. Apple Calendar and Tending are updated.`, { externalWritten: true });
      }
      if (pushed.unsupported === 'entireSeries') {
        return receipt(true, 'This plan was updated in Hearth. Changing a whole repeating series has to be done in Apple Calendar.', { externalWritten: false, reason: pushed.reason });
      }
      if (pushed.reason === 'unlinked') return receipt(true, 'Updated in Hearth. This plan is not on your calendar.', { externalWritten: false });
      return receipt(true, `This plan was updated in Hearth, but Apple Calendar could not be updated (${pushed.reason}).`, { externalWritten: false, reason: pushed.reason });
    }

    /* Cancelling always asks what should happen to the calendar event, and never assumes.
       Silently deleting something from someone's calendar is unrecoverable. */
    async function cancel_occurrence(occurrenceId, { externalAction = 'leave', span } = {}) {
      const occurrence = occurrences.find(occurrenceId);
      if (!occurrence) return receipt(false, 'Hearth could not find this plan.', { reason: 'not_found' });
      const link = links.forOccurrence(occurrenceId);
      const hasEvent = !!(link && link.externalEventIdentifier);
      /* An answered plan has nothing to let go of. Only its calendar event is left to act on,
         and the question says so — the user is agreeing to lose an event, not an evening. */
      const answered = isAnswered(occurrence);
      if (answered && (!hasEvent || externalAction === 'leave')) return receipt(false, ANSWERED_STANDS, { reason: 'answered' });
      const agreed = await confirmed('cancel_occurrence', {
        summary: answered
          ? (externalAction === 'delete'
            ? `Delete “${occurrence.title}” from Apple Calendar? It stays in your shared history.`
            : `Stop keeping “${occurrence.title}” in step with Apple Calendar? It stays in your shared history.`)
          : hasEvent && externalAction === 'delete'
            ? `Let go of “${occurrence.title}” and delete it from Apple Calendar?`
            : `Let go of “${occurrence.title}”?`,
        occurrenceId, externalAction
      }, { reaches: hasEvent && externalAction !== 'leave' });
      if (!agreed) return receipt(false, 'Nothing was changed.', { reason: 'not_confirmed' });
      const result = await sync.cancelOccurrence(occurrenceId, { externalAction, span });
      if (!result.ok && result.reason === 'answered') return receipt(false, ANSWERED_STANDS, { reason: 'answered' });
      if (!result.ok) return receipt(false, 'Hearth could not let go of this plan.', { reason: result.reason });
      if (result.answered) {
        if (result.externalAction === 'delete') return receipt(true, `“${occurrence.title}” was deleted from Apple Calendar. It stays in your shared history.`, { externalWritten: true, answered: true });
        if (result.externalAction === 'failed') return receipt(true, `Your calendar couldn’t remove “${occurrence.title}” just now. Nothing in Hearth changed. You can try again, or delete it in Apple Calendar.`, { externalWritten: false, reason: result.reason, answered: true });
        return receipt(true, `“${occurrence.title}” is no longer linked to your calendar. The event stays there, and the evening stays in your shared history.`, { externalWritten: false, answered: true });
      }
      announce('occurrence:cancelled', { occurrenceId });
      changed(occurrenceId, 'cancelled');
      if (result.externalAction === 'delete') return receipt(true, `“${occurrence.title}” was let go, and removed from Apple Calendar.`, { externalWritten: true });
      if (result.externalAction === 'failed') return receipt(true, `“${occurrence.title}” was let go in Hearth, but the calendar event could not be removed (${result.reason}).`, { externalWritten: false, reason: result.reason });
      if (result.externalAction === 'unlink') return receipt(true, `“${occurrence.title}” was let go. The calendar event is still there, no longer linked.`, { externalWritten: false });
      return receipt(true, `“${occurrence.title}” was let go. Your calendar is unchanged.`, { externalWritten: false });
    }

    async function unlink_calendar_event(occurrenceId) {
      const agreed = await confirmed('unlink_calendar_event', { summary: 'Stop keeping this plan in step with Apple Calendar?', occurrenceId });
      if (!agreed) return receipt(false, 'Nothing was changed.', { reason: 'not_confirmed' });
      const result = links.unlink(occurrenceId);
      if (!result.ok) return receipt(false, 'Hearth could not unlink this plan.', { reason: result.reason });
      return receipt(true, 'Unlinked. The calendar event is untouched.', { externalWritten: false });
    }

    async function resolve_calendar_conflict(occurrenceId, resolution, options = {}) {
      const agreed = await confirmed('resolve_calendar_conflict', { summary: 'Apply this choice to Apple Calendar?', occurrenceId, resolution });
      if (!agreed) return receipt(false, 'Nothing was changed.', { reason: 'not_confirmed' });
      const result = await sync.resolveConflict(occurrenceId, resolution, options);
      if (!result.ok) return receipt(false, 'Hearth could not settle this difference.', { reason: result.reason });
      return receipt(true, resolution === 'keepCalendar' ? 'Hearth now matches Apple Calendar.'
        : resolution === 'keepHearth' ? 'Apple Calendar now matches Hearth.'
        : 'This plan is no longer linked to Apple Calendar.', { externalWritten: resolution === 'keepHearth' });
    }

    // Reads. No confirmation, no writes, safe for the agent to call freely.
    const get_occurrence = id => occurrences.find(id);
    const list_occurrences = () => occurrences.all();
    const get_sync_state = id => links.forOccurrence(id);
    const list_needing_attention = () => links.needingAttention();
    const list_interactions = (personId, options) => occurrences.interactions(personId, options);
    const last_interaction = (personId, options) => occurrences.lastInteraction(personId, options);

    return Object.freeze({
      propose_occurrence, propose_occurrence_change, commit_occurrence,
      update_calendar_event, cancel_occurrence, unlink_calendar_event, resolve_calendar_conflict,
      record_interaction, mark_occurrence_happened, mark_occurrence_did_not_happen, correct_occurrence_outcome,
      get_occurrence, list_occurrences, get_sync_state, list_needing_attention,
      list_interactions, last_interaction,
      EXTERNAL
    });
  }

  return Object.freeze({ EXTERNAL, createHearthCommandService });
});
