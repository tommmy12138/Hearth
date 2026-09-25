/* What a turn actually did, said from its receipts and nothing else.

   The runtime records every tool call with the status the kernel decided. That record is the
   truth about a turn; the model's reply is an account of it, and an account can be wrong. This
   file turns the record into Hearth's own sentences, for two uses:

   - **Beneath a reply**, as the short list of what was kept, what is waiting for the user, and
     what did not save. The user can see the truth without opening anything, and a reply that
     says more than this list is visibly saying more than happened.
   - **In place of a reply**, when the runtime will not show the model's words — they claimed a
     write that did not land — or when a turn ended before the model could answer at all.

   Pure: plain action records in, sentences out. It reads the arguments a call was made with
   only to name what the receipt already proves happened — which promise, which meeting — and
   never to decide that anything did. A write that is not in a receipt is not in here.

   Copy follows docs/COPY.md: what happened, whether it was saved, and nothing that reads as a
   verdict on the user. "Didn't go through" rather than "failed". */
(function installTurnReceipt(root, factory) {
  const api = factory();
  if (root) root.HearthTurnReceipt = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function turnReceiptFactory() {
  'use strict';

  const TONE = Object.freeze({
    KEPT: 'kept',           // it is in Hearth now
    WAITING: 'waiting',     // it will happen when the user approves it in Hearth
    NOT_SAVED: 'not_saved', // it was asked for and is not in Hearth
    ASKED: 'asked'          // Hearth needs the user to say something before it can
  });

  const clean = (value, max = 160) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const firstName = name => clean(name).split(' ')[0] || clean(name);
  const sentence = text => {
    const value = clean(text, 400);
    if (!value) return '';
    return /[.?!…]$/.test(value) ? value : `${value}.`;
  };
  const quoted = text => `“${clean(text, 120).replace(/[.]+$/, '')}”`;
  /* A commitment is kept as what the user will do — "send him the demo" — so it reads inside a
     sentence. A first word that is a name keeps its capital; a verb loses it. */
  const verbPhrase = text => {
    const value = clean(text, 120).replace(/[.]+$/, '');
    return /^[A-Z][a-z]+\b/.test(value) && !/^(?:I|I'm|I've)\b/.test(value) && /^(?:Send|Call|Text|Email|Ask|Tell|Book|Buy|Get|Make|Plan|See|Visit|Check|Follow|Introduce|Share|Bring|Take|Invite|Pick|Drop|Meet|Help|Write|Find|Set|Show|Give|Grab)\b/.test(value)
      ? value.charAt(0).toLowerCase() + value.slice(1) : value;
  };

  function list(names) {
    const items = (names || []).map(name => clean(name)).filter(Boolean);
    if (items.length <= 1) return items[0] || '';
    if (items.length === 2) return `${items[0]} and ${items[1]}`;
    return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
  }
  function either(names) {
    const items = (names || []).map(name => clean(name)).filter(Boolean);
    if (items.length <= 1) return items[0] || '';
    return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
  }

  /* A date as a person would say it relative to today: "today", "yesterday", "tomorrow", or
     the day itself. Never a count of days — elapsed time is an input in Hearth, not an output. */
  function dayPhrase(value, now) {
    const at = typeof value === 'number' ? value : Date.parse(String(value ?? ''));
    if (!Number.isFinite(at) || at <= 0) return '';
    const day = new Date(at);
    const today = new Date(now);
    const start = date => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const difference = Math.round((start(day) - start(today)) / 86400000);
    if (difference === 0) return 'today';
    if (difference === -1) return 'yesterday';
    if (difference === 1) return 'tomorrow';
    return day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  /* Someone's name, from the record Hearth holds when it can, from the receipt when it cannot. */
  const namer = nameFor => personId => {
    if (personId === null || personId === undefined) return '';
    try { return clean(nameFor(String(personId)) || ''); } catch (e) { return ''; }
  };

  /* How two people with one name were told apart when Hearth asked. */
  const candidateLabel = candidate => {
    const name = clean(candidate?.name || candidate?.displayName);
    const clue = clean(candidate?.organization || (candidate?.groups || [])[0] || '');
    return clue ? `${name} (${clue})` : name;
  };

  /* Asking which of several people was meant. Two contacts who share every word of a name and
     nothing else give the user nothing to choose between, so Hearth asks for what would. */
  function whichOne(reference, candidates) {
    const labels = (candidates || []).map(candidateLabel).filter(Boolean);
    const subject = clean(reference) || clean(candidates?.[0]?.name) || 'them';
    if (labels.length > 1 && new Set(labels).size === 1) {
      return `I found ${labels.length} people named ${subject}. Where does the one you mean work?`;
    }
    return `Which ${subject} did you mean — ${either(labels)}?`;
  }

  /* A question Hearth is holding, said to the user. The same questions the receipts ask, from the
     shape the conversation holds them in — so a reply Hearth composes itself can still ask what
     the turn needed to ask. */
  function describeQuestion(question = {}) {
    const reference = clean(question.reference);
    switch (question.kind) {
      case 'person':
      case 'identity':
        return whichOne(reference, question.candidates || []);
      case 'not_in_contacts':
        return `I couldn’t find ${reference} in your contacts. Do you want me to add them to My Folks anyway?`;
      case 'in_contacts':
        return `Your contacts have ${either((question.candidates || []).map(candidateLabel))}. Is that who you mean?`;
      case 'possible_duplicate':
        return `Is this the ${either((question.candidates || []).map(candidate => candidate.name)) || reference} already in My Folks, or someone new?`;
      case 'unknown_person':
        return `${reference} isn’t in My Folks yet. Want me to add them?`;
      case 'similar_group':
        return `Did you mean ${either((question.candidates || []).map(group => group.name))}, or a new group called ${quoted(question.requested)}?`;
      case 'ambiguous_group':
        return `Which ${quoted(question.requested)} group did you mean?`;
      default:
        return '';
    }
  }

  /* Statuses that are Hearth asking rather than Hearth failing. The call ran, nothing was
     written, and the right next sentence is a question — so they are never "not saved". */
  const QUESTION_STATUSES = new Set([
    'ambiguous_person', 'ambiguous_group', 'similar_group', 'unknown_person',
    'needs_user_choice', 'possible_duplicate', 'in_contacts'
  ]);

  function questionLine(tool, value, args) {
    const reference = clean(value?.reference || args?.person_ref || args?.name || '');
    switch (value?.status) {
      case 'ambiguous_person':
      case 'needs_user_choice':
        return whichOne(reference, value.candidates || []);
      case 'similar_group':
        return `Did you mean ${either((value.similar || []).map(group => group.name))}, or a new group called ${quoted(value.requested)}?`;
      case 'ambiguous_group':
        return `Which ${quoted(value.requested)} group did you mean?`;
      case 'unknown_person':
        return reference ? `${reference} isn’t in My Folks yet. Want me to add them?` : 'They’re not in My Folks yet. Want me to add them?';
      case 'possible_duplicate': {
        const names = (value.candidates || []).map(candidate => candidate.name);
        return `Is this the ${either(names) || reference} already in My Folks, or someone new?`;
      }
      case 'in_contacts': {
        const names = (value.candidates || []).map(candidateLabel);
        return `Your contacts have ${either(names)}. Is that who you mean?`;
      }
      default:
        return '';
    }
  }

  /* What one moment kept, from the coordinator's receipt. The arguments are read only to name
     the items the receipt says were written: an index the receipt rejected is skipped, and
     nothing is named that the receipt does not count. */
  function momentLines(action, context) {
    const value = action.value || {};
    const args = action.arguments || {};
    const lines = [];
    const written = value.written || {};
    const rejected = Array.isArray(value.rejected) ? value.rejected : [];
    const rejectedIndex = what => new Set(rejected.filter(item => item.what === what && Number.isInteger(item.index)).map(item => item.index));
    const who = list((value.people || []).map(context.name).filter(Boolean));

    const interactionArgs = action.tool === 'record_interaction'
      ? [args]
      : (Array.isArray(args.interactions) ? args.interactions : []);
    const keptInteractions = interactionArgs.filter((item, index) => !rejectedIndex('interaction').has(index))
      .slice(0, (written.interactions || []).length);
    for (const item of keptInteractions) {
      const title = clean(item.title) || (who ? `Time with ${who}` : 'Time together');
      const when = dayPhrase(item.occurred_at ?? context.now, context.now);
      lines.push({ tone: TONE.KEPT, text: sentence(`${title}${when ? ` — ${when}` : ''}`) });
    }

    /* Named, not counted: "2 things about Brian" could not be checked, and whether "seemed
       interested" became a fact is exactly what the user should be able to see. */
    const noteArgs = Array.isArray(args.notes) ? args.notes : [];
    const keptNotes = noteArgs.filter((item, index) => !rejectedIndex('note').has(index)).slice(0, (written.notes || []).length);
    if (keptNotes.length) {
      const shown = keptNotes.slice(0, 3).map(item => clean(item.text, 90).replace(/[.]+$/, ''));
      const more = keptNotes.length - shown.length;
      lines.push({ tone: TONE.KEPT, text: sentence(`About ${firstName(who) || 'them'}: ${shown.join(' · ')}${more ? ` · and ${more} more` : ''}`) });
    }

    const intentionArgs = action.tool === 'create_commitment'
      ? [args]
      : (Array.isArray(args.intentions) ? args.intentions : []);
    const keptIntentions = intentionArgs.filter((item, index) => !rejectedIndex('intention').has(index))
      .slice(0, (written.intentions || []).length);
    for (const item of keptIntentions) {
      /* The day it was set for, never "by" it: a date the user gave is not a deadline Hearth
         holds them to. Only a promise is said as something told to someone. */
      const due = dayPhrase(item.due_at, context.now);
      const text = verbPhrase(item.text);
      const owed = firstName(clean(item.owed_to_ref) || who);
      const label = item.kind === 'promise' ? `You told ${owed || 'them'} you’d ${text}`
        : item.kind === 'reminder' ? `You asked me to remind you: ${text}`
          : item.kind === 'follow_up' ? `Follow up: ${text}`
            : `You wanted to ${text}`;
      lines.push({ tone: TONE.KEPT, text: sentence(`${label}${due ? ` — ${due}` : ''}`) });
    }

    const memories = (written.memories || []).length;
    if (memories) lines.push({ tone: TONE.KEPT, text: sentence(`${memories === 1 ? 'A memory' : `${memories} memories`} with ${who || 'them'}`) });

    for (const alias of written.aliases || []) {
      lines.push({ tone: TONE.KEPT, text: sentence(`${context.name(alias.personId) || 'They'} can also be ${quoted(alias.alias)}`) });
    }
    if ((value.closed || []).length) lines.push({ tone: TONE.KEPT, text: 'That settles what you’d said you’d do.' });

    /* Only the refusals the user can do something about. Something too vague to keep, or an
       acknowledgment, was the model's proposal being turned down — not the user's words lost. */
    for (const item of rejected) {
      if (item.reason === 'unresolved_person') {
        const source = item.what === 'note' ? args.notes?.[item.index]
          : item.what === 'intention' ? (action.tool === 'create_commitment' ? args : args.intentions?.[item.index])
            : item.what === 'interaction' ? (action.tool === 'record_interaction' ? args : args.interactions?.[item.index])
              : item.what === 'memory' ? args.memories?.[item.index] : null;
        const reference = clean(source?.person_ref || (source?.person_refs || [])[0] || '');
        lines.push({ tone: TONE.NOT_SAVED, text: sentence(`Not saved: ${reference ? `what you said about ${reference}` : 'part of that'} — I couldn’t tell who that is`) });
      } else if (item.reason === 'unreadable_time') {
        lines.push({ tone: TONE.NOT_SAVED, text: 'Not saved: part of that — the date didn’t make sense to me.' });
      }
    }
    for (const question of value.questions || []) {
      if (question.status === 'ambiguous') lines.push({ tone: TONE.ASKED, text: whichOne(clean(question.reference), question.candidates || []) });
    }
    return lines;
  }

  const FALLBACK_NOT_SAVED = Object.freeze({
    promote_identity_to_person: 'Not saved: bringing them into My Folks didn’t go through.',
    add_hearth_person: 'Not saved: adding them to My Folks didn’t go through.',
    add_person_to_group: 'Not saved: the group change didn’t go through.',
    remove_person_from_group: 'Not saved: the group change didn’t go through.',
    create_person_group: 'Not saved: the new group didn’t go through.',
    rename_person_group: 'Not saved: the rename didn’t go through.',
    remember_life_context: 'Not saved: what you told me just then.',
    record_interaction: 'Not saved: that you were together.',
    create_commitment: 'Not saved: I couldn’t keep what you said you’d do.',
    correct_life_context: 'Not saved: the correction didn’t go through.',
    complete_commitment: 'Not saved: Hearth is still holding that one.',
    cancel_commitment: 'Not saved: Hearth is still holding that one.',
    update_person_alias: 'Not saved: the name didn’t go through.',
    forget_moment: 'Not saved: I couldn’t take that back.',
    write_journal_entry: 'Not saved: your journal entry didn’t go through.'
  });

  function linesFor(action, context) {
    const value = action.value && typeof action.value === 'object' && !Array.isArray(action.value) ? action.value : null;
    const args = action.arguments || {};

    if (action.status === 'pending_confirmation' || action.awaitingApproval) {
      return [{ tone: TONE.WAITING, text: action.summary ? sentence(`Waiting for your OK: ${clean(action.summary, 200)}`) : 'Waiting for your OK.' }];
    }
    if (action.status === 'rejected') return [];
    if (action.status === 'failed' || action.status === 'refused') {
      if (value && QUESTION_STATUSES.has(value.status)) {
        const line = questionLine(action.tool, value, args);
        return line ? [{ tone: TONE.ASKED, text: line }] : [];
      }
      /* A moment that wrote nothing still says which parts could not be placed. */
      if (value && value.written && !value.failure) {
        const lines = momentLines(action, context);
        return lines.length ? lines : [];
      }
      if (context.isRead(action.tool)) return [];
      return [{ tone: TONE.NOT_SAVED, text: FALLBACK_NOT_SAVED[action.tool] || 'Not saved: something I tried didn’t go through.' }];
    }
    if (action.status !== 'executed' && action.status !== 'confirmed') return [];
    if (!value) return [];

    switch (action.tool) {
      case 'promote_identity_to_person':
        return [{ tone: TONE.KEPT, text: value.created ? `${clean(value.name)} is in My Folks now.` : `${clean(value.name)} was already in My Folks.` }];
      case 'add_hearth_person':
        return [{ tone: TONE.KEPT, text: `${clean(value.name)} is in My Folks now.` }];
      case 'add_person_to_group': {
        const name = clean(value.person?.name);
        const added = (value.added || []).map(group => group.name);
        const already = (value.alreadyMember || []).map(group => group.name);
        if (added.length) return [{ tone: TONE.KEPT, text: `${name ? `${name} is` : 'They’re'} in ${list(added)} now.` }];
        if (already.length) return [{ tone: TONE.KEPT, text: `${name ? `${name} was` : 'They were'} already in ${list(already)}.` }];
        return [];
      }
      case 'remove_person_from_group': {
        const name = clean(value.person?.name);
        const removed = (value.removed || []).map(group => group.name);
        const absent = (value.notMember || []).map(group => group.name);
        if (removed.length) return [{ tone: TONE.KEPT, text: `${name ? `${name} is` : 'They’re'} out of ${list(removed)}.` }];
        if (absent.length) return [{ tone: TONE.KEPT, text: `${name ? `${name} wasn’t` : 'They weren’t'} in ${list(absent)}.` }];
        return [];
      }
      case 'create_person_group':
        return [{ tone: TONE.KEPT, text: value.created ? `Started ${clean(value.group?.name)}.` : `You already have ${clean(value.group?.name)}.` }];
      case 'rename_person_group':
        return value.changed ? [{ tone: TONE.KEPT, text: `${clean(value.previousName)} is now ${clean(value.group?.name)}.` }] : [];
      case 'delete_person_group':
        return [{ tone: TONE.KEPT, text: 'That group is gone. Its people are still in your Hearth.' }];
      case 'remember_life_context':
      case 'record_interaction':
      case 'create_commitment':
        return momentLines(action, context);
      case 'correct_life_context':
        return [{ tone: TONE.KEPT, text: args.replacement?.text ? sentence(`Corrected: ${clean(args.replacement.text, 120)}`) : 'Corrected.' }];
      case 'complete_commitment':
        return [{ tone: TONE.KEPT, text: 'That’s done. Hearth can let it rest.' }];
      case 'cancel_commitment':
        return [{ tone: TONE.KEPT, text: 'Hearth let that one go.' }];
      case 'update_person_alias': {
        if (value.ok === false) return [];
        const name = context.name(value.personId);
        return [{ tone: TONE.KEPT, text: sentence(value.action === 'remove'
          ? `${name ? `${name} isn’t` : 'They aren’t'} called ${quoted(value.alias)} any more`
          : `${name || 'They'} can also be ${quoted(value.alias)}`) }];
      }
      case 'forget_moment':
        return [{ tone: TONE.KEPT, text: 'Forgot what you told me just then.' }];
      case 'write_journal_entry':
        return [{ tone: TONE.KEPT, text: 'It’s in your journal.' }];
      default:
        return [];
    }
  }

  /* Asked for with the same question on the same call more than once, a turn says it once. */
  function dedupe(lines) {
    const seen = new Set();
    return lines.filter(line => {
      const key = `${line.tone}|${line.text}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function describeTurnOutcome(actions, { nameFor = () => '', isRead = () => false, now = Date.now() } = {}) {
    const context = { name: namer(nameFor), isRead: tool => { try { return !!isRead(tool); } catch (e) { return false; } }, now: typeof now === 'function' ? now() : now };
    const records = Array.isArray(actions) ? actions.filter(Boolean) : [];
    const lines = dedupe(records.flatMap(action => {
      try { return linesFor(action, context); } catch (error) { return []; }
    }));
    const byTone = tone => lines.filter(line => line.tone === tone);
    const kept = byTone(TONE.KEPT);
    const waiting = byTone(TONE.WAITING);
    const notSaved = byTone(TONE.NOT_SAVED);
    const asked = byTone(TONE.ASKED);
    const text = [...kept, ...waiting, ...notSaved, ...asked].map(line => line.text).join(' ')
      || 'Nothing was saved just now.';
    return Object.freeze({
      lines: Object.freeze(lines.map(line => Object.freeze({ ...line }))),
      text,
      keptSomething: kept.length > 0 || waiting.length > 0,
      notSaved: notSaved.length > 0,
      asked: asked.length > 0
    });
  }

  return Object.freeze({ TONE, describeTurnOutcome, describeQuestion, dayPhrase });
});
