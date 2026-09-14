/* Keeping one Hearth occurrence and one Apple Calendar event agreeing with each other.

   Hearth and Apple Calendar are one shared time layer, so they follow each other in both
   directions: an external change to a time is accepted, and an event deleted in Apple
   Calendar deletes the plan here too.

   Deletion is the one rule that has to be paranoid about its evidence, because it is the
   only one that destroys something. Absent from the window `findById` searched is not
   proof — an event dragged eight months out is still an event — and a read that failed is
   not proof of anything at all. Only a clean year-wide sweep that finds nothing removes a
   plan, and a revoked permission short-circuits the whole pass rather than making every
   linked event look deleted at once. The same goes for the calendar the event lived in:
   while it is not on the device, its events are absent from every read without any read
   failing, and that is an outage to wait out — nothing is removed and nothing is let go.

   Both rules stop at a plan the user has already answered for. The calendar owns when a
   plan is meant to be; once somebody has said it happened, or that it didn't, that answer
   is Hearth's, and the time it was held for is part of it. An event moved or deleted after
   that is the user doing something with their calendar, not rewriting their past — so the
   link is let go and the record is left exactly as it was. Hearth never guesses that a moved
   event is a second attempt; a new evening is a new plan.

   Nothing here decides to write on its own. Every push arrives already confirmed by the
   command layer above; this file's job is to make the write happen, notice when the two
   sides disagree, and record what is now true.

   Conflict resolution lives here rather than in a file of its own — it is four lines of
   policy over the same two records, and separating it would have meant passing both
   stores to a second object for no gain. */
(function installCalendarSyncCoordinator(root, factory) {
  const api = factory();
  if (root) root.HearthCalendarSync = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function syncCoordinatorFactory() {
  'use strict';

  const RESOLUTION = Object.freeze({
    KEEP_HEARTH: 'keepHearth',
    KEEP_CALENDAR: 'keepCalendar',
    UNLINK: 'unlink'
  });

  function createCalendarSyncCoordinator({
    occurrences, links, events, authorization = null, now = Date.now, emit = null,
    linkStatus, occurrenceStatus, describeOccurrence = null
  } = {}) {
    if (!occurrences || !links || !events) throw new Error('createCalendarSyncCoordinator requires occurrences, links and events');
    const SYNC = linkStatus;
    const LIFE = occurrenceStatus;
    const announce = (type, detail) => { if (typeof emit === 'function') { try { emit(type, detail); } catch (e) {} } };
    // The store's own rule, so this file and the store can never disagree about what is history.
    const answered = occurrence => !!occurrence && typeof occurrences.isAnswered === 'function' && occurrences.isAnswered(occurrence);

    /* The calendar event of an answered plan changed or went away. The schedule has stopped
       being the authority on this record, so the two stop following each other: the link is
       forgotten, the occurrence is untouched, and the event — wherever it now is — is simply
       the user's own. Nothing is deleted in either place. */
    function detach(occurrenceId, reason, extra = {}) {
      links.unlink(occurrenceId);
      announce('calendar:detached', { occurrenceId, reason });
      return { ok: true, changed: false, deleted: false, detached: true, reason, ...extra };
    }

    const titleFor = occurrence => occurrence.title || 'Time together';
    /* What Hearth writes into the event's notes. The owner asked for the relationship
       detail to live on the calendar too — one shared layer rather than two — so who this
       is with and what it is for travel with the event.

       This is the one place Hearth's own words leave it. The calendar syncs wherever the
       user's calendar syncs, so this is real exposure and the permission copy says so.
       The builder is injected because names live in `PEOPLE`, which this file has no
       business reaching into. */
    const descriptionFor = occurrence => {
      if (typeof describeOccurrence !== 'function') return '';
      try { return String(describeOccurrence(occurrence) || '').slice(0, 2000); }
      catch (e) { return ''; }
    };

    /* Create the external event for an occurrence, once.

       Duplicate prevention is the whole point of the early return: a retry after a write
       that actually succeeded but whose response was lost would otherwise put a second
       identical dinner on the user's calendar, and they would have to find and delete it. */
    async function linkAndCreate(occurrenceId) {
      const occurrence = occurrences.find(occurrenceId);
      if (!occurrence) return { ok: false, reason: 'not_found' };
      if (occurrence.startDate === null || occurrence.endDate === null) return { ok: false, reason: 'no_time' };
      if (!(LIFE ? [LIFE.CONFIRMED, LIFE.COMPLETED] : ['confirmed', 'completed']).includes(occurrence.lifecycleStatus)) {
        return { ok: false, reason: 'not_confirmed' };
      }
      const existing = links.forOccurrence(occurrenceId);
      if (existing && existing.externalEventIdentifier) {
        return { ok: true, alreadyLinked: true, link: existing };
      }
      if (authorization && !(await authorization.canWrite())) {
        links.upsert({ occurrenceId, syncStatus: SYNC.PERMISSION_DENIED });
        return { ok: false, reason: 'permission_denied' };
      }
      links.upsert({ occurrenceId, syncStatus: SYNC.PENDING_CREATION });
      const created = await events.create({
        title: titleFor(occurrence),
        startDate: occurrence.startDate,
        endDate: occurrence.endDate,
        location: occurrence.location,
        description: descriptionFor(occurrence)
      });
      if (!created.ok) {
        links.setStatus(occurrenceId, created.reason === 'permissionDenied' ? SYNC.PERMISSION_DENIED : SYNC.FAILED, { lastError: created.reason });
        return { ok: false, reason: created.reason };
      }
      // Read back so the modification-date baseline is the calendar's, not a guess.
      const readBack = await events.findById(created.externalEventIdentifier, { aroundMs: occurrence.startDate });
      links.markSynced(occurrenceId, {
        externalEventIdentifier: created.externalEventIdentifier,
        externalCalendarIdentifier: readBack.ok ? readBack.event.calendarId : null,
        externalModificationDate: readBack.ok ? readBack.event.lastModifiedDate : now()
      });
      announce('calendar:linked', { occurrenceId });
      return { ok: true, externalEventIdentifier: created.externalEventIdentifier };
    }

    /* Push an already-confirmed change outward. Hearth's own record is updated first and
       stays updated even if the calendar write fails — the plan the user made is not lost
       because a calendar was unreachable. The link carries the failure instead. */
    async function pushUpdate(occurrenceId, changes = {}, { span = 'thisEvent' } = {}) {
      const updated = occurrences.update(occurrenceId, changes);
      if (!updated.ok) return { ok: false, reason: updated.reason, externalWritten: false };
      const link = links.forOccurrence(occurrenceId);
      if (!link || !link.externalEventIdentifier) {
        announce('calendar:occurrence-updated', { occurrenceId });
        return { ok: true, externalWritten: false, reason: 'unlinked' };
      }
      if (link.syncStatus === SYNC.CONFLICT) {
        return { ok: false, reason: 'conflict', externalWritten: false, occurrence: updated.occurrence };
      }
      if (authorization && !(await authorization.canWrite())) {
        links.setStatus(occurrenceId, SYNC.PERMISSION_DENIED);
        return { ok: true, externalWritten: false, reason: 'permission_denied', occurrence: updated.occurrence };
      }
      links.setStatus(occurrenceId, SYNC.LOCALLY_MODIFIED);
      const external = {};
      if (changes.title !== undefined) external.title = updated.occurrence.title;
      if (changes.startDate !== undefined) external.startDate = updated.occurrence.startDate;
      if (changes.endDate !== undefined) external.endDate = updated.occurrence.endDate;
      if (changes.location !== undefined) external.location = updated.occurrence.location;
      /* The notes carry participants and intention, so a change to either has to reach
         the calendar as well or the two drift apart in exactly the way this feature
         exists to prevent. */
      if (changes.participantIds !== undefined || changes.intention !== undefined
        || changes.relationshipContext !== undefined || changes.preparationNotes !== undefined) {
        external.description = descriptionFor(updated.occurrence);
      }
      if (!Object.keys(external).length) {
        links.setStatus(occurrenceId, SYNC.SYNCED);
        return { ok: true, externalWritten: false, reason: 'nothing_external_changed', occurrence: updated.occurrence };
      }
      const wrote = await events.update(link.externalEventIdentifier, external, { span });
      if (!wrote.ok) {
        const status = wrote.reason === 'missingExternalEvent' ? SYNC.MISSING_EXTERNAL_EVENT
          : wrote.reason === 'readOnlyCalendar' ? SYNC.READ_ONLY_CALENDAR
          : wrote.reason === 'permissionDenied' ? SYNC.PERMISSION_DENIED
          : SYNC.FAILED;
        links.setStatus(occurrenceId, status, { lastError: wrote.reason });
        return { ok: true, externalWritten: false, reason: wrote.reason, unsupported: wrote.unsupported, occurrence: updated.occurrence };
      }
      const readBack = await events.findById(link.externalEventIdentifier, { aroundMs: updated.occurrence.startDate ?? now() });
      links.markSynced(occurrenceId, { externalModificationDate: readBack.ok ? readBack.event.lastModifiedDate : now() });
      announce('calendar:occurrence-updated', { occurrenceId });
      return { ok: true, externalWritten: true, occurrence: updated.occurrence };
    }

    /* Take in a change made in Apple Calendar.

       Schedule fields follow the calendar; nothing Hearth owns is touched. When Hearth has
       its own unsynced edit to the same event the two are left disagreeing and flagged,
       because picking a winner silently is how one of them gets lost. */
    async function pullOccurrence(occurrenceId) {
      const link = links.forOccurrence(occurrenceId);
      if (!link || !link.externalEventIdentifier) return { ok: false, reason: 'unlinked' };
      const occurrence = occurrences.find(occurrenceId);
      if (!occurrence) return { ok: false, reason: 'not_found' };
      const found = await events.findById(link.externalEventIdentifier, { aroundMs: occurrence.startDate ?? now() });
      /* What a successful read saw, recorded as the new baseline. The event's calendar goes with
         it: a link adopted from an older build learns which calendar to look for, and an event
         moved to another calendar is followed there, so an outage can be told from a deletion. */
      const seen = event => ({ externalModificationDate: event.lastModifiedDate, externalCalendarIdentifier: event.calendarId });
      if (!found.ok) {
        if (found.reason === 'missingExternalEvent') {
          /* Absent from the usual window is not the same as deleted. Before removing a
             plan, sweep a year either side: an event dragged months out is still an event,
             and a read that fails anywhere in the sweep is not evidence of anything. Only
             a clean sweep that finds nothing is a deletion. */
          /* Centred on now, not on the plan's own start. An event the user dragged far
             forward is near today; a plan whose stored start is stale would otherwise put
             the search window in the wrong year and read a live event as deleted. The
             calendar the event was last seen in has to still be there for "gone" to mean
             deleted; while it is away the plan, its answer and its link all wait for it. */
          const verified = await events.verifyExists(link.externalEventIdentifier, {
            aroundMs: now(), calendarId: link.externalCalendarIdentifier
          });
          if (!verified.ok) {
            links.setStatus(occurrenceId, SYNC.FAILED, { lastError: verified.reason });
            return { ok: false, reason: verified.reason, occurrenceKept: true };
          }
          if (verified.exists) {
            // It moved a long way rather than disappearing. Take the new time — unless the
            // plan has been answered, in which case its time is history and stays.
            if (answered(occurrence)) return detach(occurrenceId, 'movedExternally');
            const moved = verified.event;
            occurrences.update(occurrenceId, {
              startDate: moved.startDate, endDate: moved.endDate,
              location: moved.location, allDay: moved.allDay,
              timeZone: moved.timeZone || occurrence.timeZone
            });
            links.markSynced(occurrenceId, seen(moved));
            announce('calendar:occurrence-updated', { occurrenceId, source: 'external' });
            return { ok: true, changed: true };
          }
          /* Confirmed gone. Hearth and Apple Calendar are one shared time layer, so an
             event deleted there is a plan that no longer exists here. Memories are in
             their own store keyed by person and are untouched by this.

             Except a plan somebody already answered for. That is no longer a plan; it is
             an evening they told Hearth about, and tidying a calendar does not take it
             out of their life. The link goes; the record stays. */
          if (answered(occurrence)) return detach(occurrenceId, 'deletedExternally', { title: occurrence.title });
          links.unlink(occurrenceId);
          const removed = occurrences.remove(occurrenceId);
          announce('calendar:external-deleted', { occurrenceId, removed: removed.ok });
          return { ok: true, deleted: removed.ok, reason: 'deletedExternally', title: occurrence.title };
        }
        links.setStatus(occurrenceId, SYNC.FAILED, { lastError: found.reason });
        return { ok: false, reason: found.reason, occurrenceKept: true };
      }
      const event = found.event;
      const changed = occurrence.startDate !== event.startDate || occurrence.endDate !== event.endDate
        || occurrence.location !== (event.location || null) || occurrence.allDay !== event.allDay;
      /* An answered plan is history before it is a conflict: there is no Hearth version of its
         schedule left to keep in step, so a change on the calendar's side ends the link rather
         than asking the user to choose between two times for an evening already over. */
      if (answered(occurrence)) {
        if (changed) return detach(occurrenceId, 'movedExternally');
        links.markSynced(occurrenceId, seen(event));
        return { ok: true, changed: false };
      }
      const classified = links.classifyExternalChange(occurrenceId, event.lastModifiedDate);
      if (classified === SYNC.CONFLICT) {
        links.setStatus(occurrenceId, SYNC.CONFLICT);
        announce('calendar:conflict', { occurrenceId });
        return {
          ok: false, reason: 'conflict',
          hearth: { startDate: occurrence.startDate, endDate: occurrence.endDate, title: occurrence.title, location: occurrence.location, updatedAt: occurrence.updatedAt },
          calendar: { startDate: event.startDate, endDate: event.endDate, title: event.title, location: event.location, updatedAt: event.lastModifiedDate }
        };
      }
      if (!changed) {
        links.markSynced(occurrenceId, seen(event));
        return { ok: true, changed: false };
      }
      occurrences.update(occurrenceId, {
        startDate: event.startDate, endDate: event.endDate,
        location: event.location, allDay: event.allDay,
        timeZone: event.timeZone || occurrence.timeZone
      });
      links.markSynced(occurrenceId, seen(event));
      announce('calendar:occurrence-updated', { occurrenceId, source: 'external' });
      return { ok: true, changed: true };
    }

    // Refresh every linked occurrence whose time falls in a window. Used by the observer.
    async function pullAll({ fromMs, toMs } = {}) {
      const from = Number(fromMs) || (now() - 7 * 86400000);
      const to = Number(toMs) || (now() + 60 * 86400000);
      const results = { checked: 0, changed: 0, conflicts: 0, missing: 0, deleted: 0, detached: 0 };
      /* One permission check for the whole sweep. Without it a revoked permission would
         make every linked event look missing at once, and the deletion rule would take
         the user's entire week with it. */
      if (authorization && !(await authorization.canRead())) return results;
      for (const link of links.all()) {
        if (!link.externalEventIdentifier) continue;
        const occurrence = occurrences.find(link.occurrenceId);
        if (!occurrence || occurrence.startDate === null) continue;
        if (occurrence.startDate < from || occurrence.startDate > to) continue;
        results.checked++;
        const outcome = await pullOccurrence(link.occurrenceId);
        if (outcome.ok && outcome.deleted) results.deleted++;
        else if (outcome.ok && outcome.detached) results.detached++;
        else if (outcome.ok && outcome.changed) results.changed++;
        else if (outcome.reason === 'conflict') results.conflicts++;
        else if (outcome.reason === 'missingExternalEvent') results.missing++;
      }
      if (results.changed || results.conflicts || results.missing || results.deleted || results.detached) announce('calendar:pulled', results);
      return results;
    }

    async function resolveConflict(occurrenceId, resolution, { span = 'thisEvent' } = {}) {
      const link = links.forOccurrence(occurrenceId);
      const occurrence = occurrences.find(occurrenceId);
      if (!link || !occurrence) return { ok: false, reason: 'not_found' };
      if (resolution === RESOLUTION.UNLINK) {
        links.unlink(occurrenceId);
        return { ok: true, resolution };
      }
      if (resolution === RESOLUTION.KEEP_CALENDAR) {
        links.setStatus(occurrenceId, SYNC.EXTERNALLY_MODIFIED);
        const pulled = await pullOccurrence(occurrenceId);
        return pulled.ok ? { ok: true, resolution } : { ok: false, reason: pulled.reason };
      }
      if (resolution === RESOLUTION.KEEP_HEARTH) {
        links.setStatus(occurrenceId, SYNC.LOCALLY_MODIFIED);
        const pushed = await pushUpdate(occurrenceId, {
          title: occurrence.title, startDate: occurrence.startDate,
          endDate: occurrence.endDate, location: occurrence.location
        }, { span });
        return pushed.externalWritten ? { ok: true, resolution } : { ok: false, reason: pushed.reason };
      }
      return { ok: false, reason: 'unknown_resolution' };
    }

    /* Cancelling a plan never decides the fate of the calendar event by itself. The caller
       passes what the user chose, and "leave" is the only option that touches nothing.

       A plan the user has answered for is not cancelled by any of it. Letting go is a decision
       about an evening still ahead; one that happened, or that the user said didn't, has nothing
       left to let go of. What remains is its calendar event, which may still be unlinked or
       deleted — the answer stays exactly as it was given, and `answered` says so. With no event
       to act on, there is nothing to do at all, and that is a refusal rather than a success. */
    async function cancelOccurrence(occurrenceId, { externalAction = 'leave', span = 'thisEvent' } = {}) {
      const link = links.forOccurrence(occurrenceId);
      const isAnswered = answered(occurrences.find(occurrenceId));
      if (isAnswered) {
        if (!link || !link.externalEventIdentifier || externalAction === 'leave') return { ok: false, reason: 'answered' };
      } else {
        const cancelled = occurrences.cancel(occurrenceId);
        if (!cancelled.ok) return { ok: false, reason: cancelled.reason };
      }
      if (!link || !link.externalEventIdentifier || externalAction === 'leave') {
        return { ok: true, externalAction: 'leave' };
      }
      if (externalAction === 'unlink') {
        links.unlink(occurrenceId);
        return { ok: true, externalAction: 'unlink', answered: isAnswered };
      }
      if (externalAction === 'delete') {
        const removed = await events.remove(link.externalEventIdentifier, { span });
        if (!removed.ok) {
          links.setStatus(occurrenceId, SYNC.FAILED, { lastError: removed.reason });
          return { ok: true, externalAction: 'failed', reason: removed.reason, answered: isAnswered };
        }
        links.unlink(occurrenceId);
        return { ok: true, externalAction: 'delete', answered: isAnswered };
      }
      return { ok: false, reason: 'unknown_external_action' };
    }

    return Object.freeze({ linkAndCreate, pushUpdate, pullOccurrence, pullAll, resolveConflict, cancelOccurrence, RESOLUTION });
  }

  return Object.freeze({ RESOLUTION, createCalendarSyncCoordinator });
});
