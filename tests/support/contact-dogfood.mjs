/* The scripted stand-in for a language model, shared by the Chrome dogfood
   (tests/browser-contacts.mjs) and the iOS simulator validation
   (tests/tools/ios-contacts-validation.mjs), so both exercise Hearth against the same reading of
   the same sentences. Source text, installed into the page before the app loads. Not a test file:
   it lives under tests/support/ so `node --test tests/*.mjs` does not collect it. */

/* ── Where the model would be ───────────────────────────────────────────────────────
   Answers only requests to the configured endpoint, from the request body alone: the sentence,
   the situation Hearth wrote, and the receipts. It understands the dogfood sentences the way a
   competent model would, finds the person before writing anything, brings a contact in when
   Hearth holds nobody — or adds them to My Folks when nobody in Contacts has the name, without
   asking, because the user brought them up — keeps the moment in one call, and answers from the
   receipts. On two Alexes it first tries to pick one itself, which Hearth must refuse.

   The conversation's `/speech` route is answered too, with the words themselves as the "audio",
   so a stand-in player can say exactly what Hearth's natural voice was asked to say. */
export const SCRIPTED_MODEL = `(() => {
  const realFetch = window.fetch.bind(window);
  window.__turns = [];
  let sequence = 0;
  const call = (name, args) => ({ id: 'fc_' + (++sequence), call_id: 'call_' + sequence, type: 'function_call', name, arguments: JSON.stringify(args) });
  const say = text => ({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
  const respond = output => ({ ok: true, status: 200, json: async () => ({ id: 'resp_' + sequence, status: 'completed', output, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } }) });
  const cap = text => text.charAt(0).toUpperCase() + text.slice(1);
  const pad = n => String(n).padStart(2, '0');
  const localIso = ms => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':00'; };
  const due = when => {
    const d = new Date();
    if (/next week/i.test(when)) d.setDate(d.getDate() + 7);
    else if (/tomorrow/i.test(when)) d.setDate(d.getDate() + 1);
    else if (/friday/i.test(when)) d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7));
    d.setHours(9, 0, 0, 0);
    return localIso(d.getTime());
  };

  function thisTurn(input) {
    let last = -1;
    input.forEach((item, index) => { if (item.role === 'user') last = index; });
    return { said: last >= 0 ? String(input[last].content || '') : '', after: input.slice(last + 1) };
  }
  const receipts = items => items.filter(item => item.type === 'function_call_output').map(item => JSON.parse(item.output));
  const made = items => items.filter(item => item.type === 'function_call').map(item => ({ name: item.name, args: JSON.parse(item.arguments || '{}') }));
  const situation = input => input.filter(item => item.role === 'system' || item.role === 'developer').map(item => String(item.content || '')).join('\\n');

  /* What a sentence asks for: who, and every part of what to do about them. */
  function understand(text) {
    const plan = { person: null, where: null, met: false, groups: [], notes: [], promise: null, clues: {} };
    let m;
    if ((m = text.match(/I met ([A-Z]\\w*(?: [A-Z]\\w*)?)(?: (?:tonight|today))?(?: at (?:a|the) ([^.]+))?\\./))) { plan.person = m[1]; plan.met = true; plan.where = m[2] || null; }
    if ((m = text.match(/^(?:Add|Put) ([A-Z]\\w*(?: [A-Z]\\w*)?) (?:to|in) (?:my )?([^.]+)\\./))) { plan.person = m[1]; plan.groups = m[2].split(/ and /); }
    if ((m = text.match(/(?:Add|Put) (?:him|her|them) (?:to|in) ([^.]+)\\./))) plan.groups = m[1].split(/ and /);
    if ((m = text.match(/^([A-Z]\\w*) is an? ([^.]+?) and works at ([^.]+)\\./))) {
      plan.person = m[1];
      plan.notes.push(['fact', cap(m[2])], ['fact', 'Works at ' + m[3]]);
      plan.clues.organization = m[3];
    }
    if ((m = text.match(/(?:He|She)(?:'s| is) ([^.]+)\\./))) {
      m[1].split(/ and (?:really )?/).forEach((part, index) => plan.notes.push([index === 0 ? 'fact' : 'preference', cap(part.trim())]));
    }
    if ((m = text.match(/I told (him|her|[A-Z]\\w*) I'd send (?:him|her) the ([^.]+?) (next week|Friday|tomorrow)\\./))) {
      if (!/^(him|her)$/.test(m[1])) plan.person = plan.person || m[1];
      plan.promise = { what: m[2], when: m[3] };
    }
    return plan;
  }

  function writes(personId, name, plan) {
    const out = [];
    if (plan.groups.length) out.push(call('add_person_to_group', { person_id: String(personId), groups: plan.groups }));
    const moment = { mutation_id: 'moment-' + (++sequence) };
    if (plan.met) moment.interactions = [{ person_refs: [name], occurred_at: localIso(Date.now() - 60000), channel: 'in_person', title: plan.where ? 'Met at ' + plan.where : 'Met tonight' }];
    if (plan.notes.length) moment.notes = plan.notes.map(([kind, text]) => ({ person_ref: name, kind, text }));
    if (plan.promise) moment.intentions = [{ person_ref: name, owed_to_ref: name, kind: 'promise', text: 'send him the ' + plan.promise.what, due_at: due(plan.promise.when), completion_effect: 'non_interaction' }];
    if (moment.interactions || moment.notes || moment.intentions) out.push(call('remember_life_context', moment));
    return out;
  }

  /* Said from the receipts, and only the receipts. */
  function answer(got) {
    const parts = [];
    for (const receipt of got) {
      const value = receipt.value || {};
      if (!receipt.ok || value.ok === false) { parts.push("Something didn't go through."); continue; }
      if (value.created && value.name) parts.push(value.name + ' is in My Folks now.');
      if (value.added && value.added.length) parts.push(value.person.name + ' is in ' + value.added.map(g => g.name).join(' and ') + '.');
      if (value.written) parts.push("I've kept what you told me.");
    }
    return parts.join(' ') || 'Okay.';
  }

  function decide(body) {
    const input = body.input || [];
    const { said, after } = thisTurn(input);
    const calls = made(after);
    const got = receipts(after);
    const last = got[got.length - 1];
    const held = situation(input);
    const heldWords = (held.match(/The user's words were: "([^"]+)"/) || [])[1] || '';

    /* An answer to a question Hearth is holding: which contact. */
    const choice = held.match(/which "([^"]+)" in their contacts they meant — (.+?)\\. Neither is in Hearth yet/);
    /* After the first write of an answer turn the question is settled, and Hearth carries the
       request as the one being finished — so the rest of it is still readable. */
    const finishing = /Settled this turn:/.test(held);
    const plan = understand((choice || finishing) && heldWords ? heldWords : said);

    if (!calls.length) {
      if (choice) {
        const options = [...choice[2].matchAll(/\\(([^,]+), identity_key ([^)]+)\\)/g)].map(m => ({ organization: m[1], key: m[2] }));
        const picked = options.find(option => said.toLowerCase().includes(option.organization.toLowerCase()));
        if (picked) return [call('promote_identity_to_person', { identity_key: picked.key, reason: 'The user met him and wants him in their groups' })];
      }
      if (!plan.person) return [say('I heard you.')];
      return [call('resolve_person', { reference: plan.person, ...(Object.keys(plan.clues).length ? { clues: plan.clues } : {}) })];
    }

    const lastCall = calls[calls.length - 1];
    const value = (last && last.value) || {};
    if (lastCall.name === 'resolve_person') {
      if (value.status === 'resolved') return writes(value.personId, value.name, plan);
      const identities = value.identities || {};
      if (identities.status === 'resolved') return [call('promote_identity_to_person', { identity_key: identities.candidates[0].identity_key, reason: 'The user told Hearth about them and wants to keep them close' })];
      if (identities.status === 'ambiguous') return [call('promote_identity_to_person', { identity_key: identities.candidates[0].identity_key, reason: 'The user met him tonight' })];
      /* Nobody by that name in Contacts, or no Contacts to look in: brought up, so into My Folks. */
      return [call('add_hearth_person', { name: plan.person, reason: 'The user brought them up and told Hearth about them' })];
    }
    if (lastCall.name === 'promote_identity_to_person' || lastCall.name === 'add_hearth_person') {
      if (value.ok === false && value.status === 'needs_user_choice') {
        return [say('I found ' + value.candidates.length + ' ' + value.reference + 's in your contacts — ' + value.candidates.map(c => 'one at ' + c.organization).join(' and ') + '. Which one?')];
      }
      if (value.ok) {
        const next = writes(value.personId, value.name, plan);
        return next.length ? next : [say(answer(got))];
      }
      return [say("That didn't go through.")];
    }
    return [say(answer(got))];
  }

  window.__voiced = [];
  window.fetch = async (url, options) => {
    if (!String(url).startsWith('https://hearth.test/')) return realFetch(url, options);
    const body = JSON.parse(options.body);
    if (/\\/speech$/.test(String(url))) {
      window.__voiced.push(body.input);
      return new Response(new TextEncoder().encode('hearth-voice:' + body.input), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
    }
    window.__turns.push(body);
    return respond(decide(body));
  };
})();`;
