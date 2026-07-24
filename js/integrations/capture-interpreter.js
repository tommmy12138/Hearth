const GROUP_WORDS = new Map([
  ['family', 'family'],
  ['friend', 'friends'],
  ['mentor', 'mentors'],
  ['work', 'professional'],
  ['coworker', 'professional'],
  ['colleague', 'professional']
]);

const MONTHS = new Map([
  ['january', 1], ['february', 2], ['march', 3], ['april', 4], ['may', 5], ['june', 6],
  ['july', 7], ['august', 8], ['september', 9], ['october', 10], ['november', 11], ['december', 12]
]);

function annualDate(spokenDate) {
  const match = String(spokenDate || '').match(/^(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?$/i);
  if (!match) return null;
  const month = MONTHS.get(match[1].toLowerCase());
  const day = Number(match[2]);
  const candidate = new Date(new Date().getFullYear(), month - 1, day);
  if (candidate.getMonth() !== month - 1 || candidate.getDate() !== day) return null;
  return `${candidate.getFullYear()}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function clean(value, max = 240) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function localInterpret(transcript) {
  const text = clean(transcript, 2_000);
  const addMatch = text.match(/\b(?:add|remember|met)\s+([\p{L}][\p{L}'’-]*(?:\s+[\p{L}][\p{L}'’-]*)?)/iu);
  const lovesMatch = text.match(/\b(?:loves?|likes?|enjoys?)\s+([^.!?]+)/iu);
  const groupMatch = [...GROUP_WORDS.keys()].find(word => new RegExp(`\\b${word}\\b`, 'i').test(text));
  const birthdayMatch = text.match(/\bbirthday(?:\s+is)?(?:\s+on)?\s+([^,.!?]+)/iu);
  const birthdaySpoken = birthdayMatch ? clean(birthdayMatch[1], 80) : '';
  const birthdayWhen = annualDate(birthdaySpoken);
  const person = addMatch ? clean(addMatch[1], 80).replace(/\b(?:who|she|he|they|is)$/iu, '').trim() : '';

  const proposals = [];
  if (person) {
    proposals.push({
      type: 'person',
      name: person,
      groupKey: groupMatch ? GROUP_WORDS.get(groupMatch) : null,
      details: lovesMatch ? [clean(lovesMatch[1], 160)] : [],
      dates: birthdayMatch ? [{ occasion: 'Birthday', spokenDate: birthdaySpoken, when: birthdayWhen }] : []
    });
  }

  return {
    schemaVersion: 1,
    processor: 'local_rules_v1',
    mode: 'local',
    transcript: text,
    proposals,
    warnings: text ? [] : ['empty_transcript']
  };
}

function createCaptureInterpreter({ interpretLocally = localInterpret } = {}) {
  return {
    schemaVersion: 1,
    processor: 'local_rules_v1',
    interpret(transcript, context = {}) {
      return interpretLocally(String(transcript || ''), context);
    },
    interpretLocally
  };
}

if (typeof window !== 'undefined') {
  const canonicalLocalInterpreter = typeof window.hearthInterpretMemory === 'function'
    ? window.hearthInterpretMemory.bind(window)
    : localInterpret;
  window.HearthCaptureInterpreter = createCaptureInterpreter({ interpretLocally: canonicalLocalInterpreter });
  window.hearthInterpretMemory = (transcript, context = {}) => window.HearthCaptureInterpreter.interpret(transcript, context);
}

const HearthCaptureInterpreterFactory = { createCaptureInterpreter };
if (typeof globalThis !== 'undefined') globalThis.HearthCaptureInterpreterFactory = HearthCaptureInterpreterFactory;
if (typeof module !== 'undefined' && module.exports) module.exports = HearthCaptureInterpreterFactory;
