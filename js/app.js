// Hearth application JavaScript
// Extracted verbatim from index.html; original 21 <script> blocks concatenated
// in document order. Do not reorder, split into modules, or refactor — later
// blocks depend on shared top-level scope (PEOPLE, CATEGORIES, window.* exports,
// and an eval-based state bridge) and on DOMContentLoaded-gated init timing.

/* ===== source: <script unnamed block, originally at line 566> (originally line 566) ===== */

/* Why someone is here, as far as Hearth is concerned. Two values, both of which a
   creation path actually writes: `maintain` for someone deliberately kept close, `spark`
   for someone just met.

   A third, `deepen`, was retired on 2026-08-19. Nothing ever wrote it; it shared the label
   "Keep close" with `maintain`, so it was invisible even if something had; and it silently
   shortened the cadence by 40% through a branch that could not fire. `hearthNormalizePerson`
   coerces any unrecognised value to `maintain`, so an old install carrying `deepen` migrates
   itself on first load.

   Two fields that lived beside it are gone too. `why` was canned text at every creation
   site with no screen that could change it — the promotion reason people actually state is
   `promotionReason`, written by js/domain/person-lifecycle.js and separate from this.
   `warmth` was set to 1 and read by nothing, which is the only reason a field named after
   a relationship-warmth score survived this long in a product that forbids them. */
const INTENTS = {
  maintain:{name:"Keep close", desc:"keep it warm", color:"#5aa9a0"},  // calm teal — steady
  spark:   {name:"Spark",      desc:"just met",     color:"var(--rekindle)"},
};
/* Three screens used to answer "why is this person here" and "what is my goal with them"
   by printing `p.why` — which is canned text written by Hearth at the four places a
   person can be created, with no screen anywhere that lets the user change it. So a
   mentor's page answered "What Hearth remembers about Ruth" with the words "Imported
   from Contacts." The intent is the real field behind both questions: the user picks it,
   and it already drives cadence and the suggested activity. */
/* `intentGoalLine` stood here. It supplied "Your goal with X" to a hidden panel on the
   person sheet — objective language about a person, written on every open and shown never.
   The panel and its styling are gone; so is this. */
function intentPresenceLine(p){
  if(p && p.intent==='spark') return 'Someone you met recently and chose to keep close.';
  return 'Someone you chose to keep close.';
}

// Warm color per category — drives flame + accent. {solid, soft, light} = base, flame-mid, flame-top.
let CAT_COLORS = {
  family:      {solid:"#e85d42", soft:"#f08368", light:"#f7cdbd"}, // soft warm coral/ember (tender)
  friends:     {solid:"#e0a52e", soft:"#edc05a", light:"#f7e6b0"}, // golden amber
  mentors:     {solid:"#a8492f", soft:"#c46a47", light:"#e8b598"}, // deep terracotta / rust
  professional:{solid:"#ed8326", soft:"#f4a657", light:"#f9d6a8"}, // warm orange
  special:     {solid:"#d6608f", soft:"#e589ad", light:"#f6cdda"}, // warm rose
  _default:    {solid:"#e0b252", soft:"#edc878", light:"#f7e6b8"}, // spark gold (uncategorized)
};
const HEARTH_MAX_IMAGE_DATA_URL=8*1024*1024;
const HEARTH_MAX_VIDEO_DATA_URL=24*1024*1024;
/* Declared here rather than beside hearthSafeSet: that function is hoisted and runs
   during boot (loadState -> save), which is before a `let` further down the file has
   left its temporal dead zone. */
let hearthQuotaWarned=false;
function hearthSafeMediaURL(value,{allowVideo=false}={}){
  const source=typeof value==='string'?value.trim():'';
  if(!source)return '';
  const image=/^data:image\/(?:png|jpe?g|gif|webp|heic|heif);base64,[a-z0-9+/=\r\n]+$/i;
  const video=/^data:video\/(?:mp4|webm|quicktime);base64,[a-z0-9+/=\r\n]+$/i;
  if(image.test(source)&&source.length<=HEARTH_MAX_IMAGE_DATA_URL)return source;
  if(allowVideo&&video.test(source)&&source.length<=HEARTH_MAX_VIDEO_DATA_URL)return source;
  return '';
}
function hearthNormalizePerson(raw,index=0){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const name=String(raw.name??'').trim();
  if(!name)return null;
  const numericId=Number(raw.id);
  const p={...raw,id:Number.isSafeInteger(numericId)&&numericId>=0?numericId:Date.now()+index,name};
  ['meta','why','cat','intent','phone','email'].forEach(key=>{if(p[key]!=null)p[key]=String(p[key]);});
  p.details=Array.isArray(raw.details)?raw.details.map(value=>String(value??'')):[];
  p.dates=Array.isArray(raw.dates)?raw.dates.filter(value=>value&&typeof value==='object'&&!Array.isArray(value)).map(value=>({...value,occ:String(value.occ??value.occasion??''),when:String(value.when??'')})):[];
  p.photo=hearthSafeMediaURL(raw.photo)||null;
  if(!Object.prototype.hasOwnProperty.call(INTENTS,p.intent))p.intent='maintain';
  if(Array.isArray(raw.memories))p.memories=raw.memories.filter(value=>value&&typeof value==='object').map(value=>({...value,text:String(value.text??''),photo:hearthSafeMediaURL(value.photo,{allowVideo:true})||null}));
  return p;
}
function hearthNormalizePeople(value){
  if(!Array.isArray(value))return null;
  const normalized=value.map(hearthNormalizePerson);
  return normalized.every(Boolean)?normalized:null;
}
/* ── Likely-duplicate detection: same normalized name, or same phone digits (7+ digits).
   Shared by My Folks' add-person save and onboarding's add step. ── */
function hearthPhoneDigits(value){
  const digits=String(value||'').replace(/\D/g,'');
  return digits.length>=7?digits:'';
}
/* Is this person already in Hearth?

   One question, and after this it has one answer. `js/domain/person-lifecycle.js` owns it —
   `findExisting` checks an identity link first, then a normalized phone, then an email, then
   a name, and reports a name-only match as a *possible* duplicate rather than proof. The
   rules below were a second, weaker implementation of the same question, and the two
   disagreed in ways the user would meet as a second copy of someone they already had:

     · email was never checked here at all;
     · the phone check read the bare `phone` field, so somebody whose number arrived from
       Contacts and lives in `contactPhones[]` was invisible to it.

   Either one puts a fresh, empty record beside a person who already has every memory, plan
   and detail attached to them — and nothing tells the user the two are the same person.

   So this delegates. The old rules stay underneath as the answer for a build where the
   identity stack did not load, because a weaker duplicate check is better than none. */
function hearthFindLikelyDuplicate(candidate, list){
  const lifecycle=(typeof window!=='undefined'&&window.HearthIdentity)?window.HearthIdentity.people:null;
  if(lifecycle&&typeof lifecycle.findExisting==='function'){
    const contactRecord=candidate&&candidate.contactRecord;
    const found=lifecycle.findExisting({
      provider:'apple_contacts',
      providerId:String((candidate&&candidate.contactId)||contactRecord?.contactId||''),
      displayName:candidate&&candidate.name,
      phone:candidate&&candidate.phone,
      email:candidate&&candidate.email,
      phones:(contactRecord?.contactPhones||[]).map(item=>item&&item.number).filter(Boolean),
      emails:(contactRecord?.contactEmails||[]).map(item=>item&&item.address).filter(Boolean)
    });
    return found?found.person:null;
  }
  const norm=(typeof window!=='undefined'&&typeof window.hearthNormalizeWords==='function')
    ? window.hearthNormalizeWords
    : (v=>String(v||'').toLocaleLowerCase().trim());
  const nameKey=norm(candidate&&candidate.name);
  const phoneKey=hearthPhoneDigits(candidate&&candidate.phone);
  /* The strongest evidence there is, and it was missing. Picking the same person out of
     Contacts twice matched on nothing when their Hearth name had been edited since — Daniel
     saved as "Danny" is the same Apple contact and was becoming a second Hearth Person with
     none of the first one's history. A system identifier beats a name, so it is checked
     first and an archived match still counts: two records pointing at one contact is the
     duplicate, whether or not one of them is currently on the shelf. */
  const contactKey=String((candidate&&(candidate.contactId||candidate.contactRecord?.contactId))||'').trim();
  const list0=Array.isArray(list)?list:[];
  if(contactKey){
    const linked=list0.find(p=>p&&String(p.contactId||'')===contactKey);
    if(linked) return linked;
  }
  return list0.find(p=>{
    if(!p||p.archived) return false;
    if(nameKey&&norm(p.name)===nameKey) return true;
    if(phoneKey&&hearthPhoneDigits(p.phone)===phoneKey) return true;
    return false;
  })||null;
}
/* ── Deterministic date detection: birthdays and anniversaries written in plain words
   ("her birthday is May 3rd"). Local rules only — shared by the person capture form
   and the memory interpreter. Returns [{occ,when}] with when as YYYY-MM-DD. ── */
const HEARTH_MONTH_NUMBERS={january:1,february:2,march:3,april:4,may:5,june:6,july:7,august:8,september:9,october:10,november:11,december:12};
function hearthDetectDatesInText(text){
  const found=[];
  const re=/\b(birthday|anniversary)(?:\s+is)?(?:\s+on)?\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?\b/gi;
  let m;
  while((m=re.exec(String(text||'')))!==null){
    const month=HEARTH_MONTH_NUMBERS[m[2].toLowerCase()];
    const day=Number(m[3]);
    if(!month) continue;
    const probe=new Date(new Date().getFullYear(), month-1, day);
    if(probe.getMonth()!==month-1||probe.getDate()!==day) continue;
    const occ=m[1].toLowerCase()==='anniversary'?'Anniversary':'Birthday';
    const when=`${probe.getFullYear()}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
    if(!found.some(d=>d.occ===occ&&d.when===when)) found.push({occ,when});
  }
  return found;
}
function catColors(p){ return (p && p.cat && CAT_COLORS[p.cat]) ? CAT_COLORS[p.cat] : CAT_COLORS._default; }
// Stable hash from a name -> 0..1, used to vary the avatar within its category palette
function nameHash(n){
  let h=0; const s=(n||"").trim();
  for(let i=0;i<s.length;i++){ h=(h*31 + s.charCodeAt(i))>>>0; }
  return (h%1000)/1000;
}
// Returns inline style + inner HTML for a person's avatar (photo if present, else colored initials)
/* Avatar initials were always white, which vanished on the lighter accents — the golds
   measured near 2:1. Two steps keep the per-person colour and the initials legible:
   pick whichever ink the swatch suits, then, only where a stop still falls short, ease
   that stop toward the ink's opposite until it clears 4.5:1. The hue is untouched; only
   its lightness moves, and only as far as it has to. Photos keep white — they are
   already scrimmed — and this never runs for them. */
const AVATAR_INK_DARK='#2a1c12', AVATAR_INK_LIGHT='#ffffff', AVATAR_MIN_CONTRAST=4.5;
function hexToRGB(hex){
  const m=String(hex||'').trim().match(/^#?([0-9a-f]{6})$/i);
  if(!m) return [0,0,0];
  const n=parseInt(m[1],16);
  return [(n>>16)&255,(n>>8)&255,n&255];
}
function rgbToHex(rgb){ return '#'+rgb.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join(''); }
function relLuminance(rgb){
  const ch=rgb.map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);});
  return 0.2126*ch[0]+0.7152*ch[1]+0.0722*ch[2];
}
function contrastOf(a,b){
  const L1=relLuminance(a), L2=relLuminance(b);
  return (Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
}
// Whichever ink reads better against the worst stop this avatar actually paints.
function avatarInkFor(stops){
  const worst=ink=>Math.min(...stops.map(s=>contrastOf(hexToRGB(ink), hexToRGB(s))));
  return worst(AVATAR_INK_DARK) >= worst(AVATAR_INK_LIGHT) ? AVATAR_INK_DARK : AVATAR_INK_LIGHT;
}
function avatarStopFor(stop, ink){
  const inkRGB=hexToRGB(ink), stopRGB=hexToRGB(stop);
  if(contrastOf(inkRGB, stopRGB)>=AVATAR_MIN_CONTRAST) return stop;
  // Move away from the ink: toward black under white initials, toward white under dark.
  const toward = ink===AVATAR_INK_LIGHT ? [0,0,0] : [255,255,255];
  for(let amount=0.05; amount<=0.6; amount+=0.05){
    const mixed=stopRGB.map((v,i)=>v+(toward[i]-v)*amount);
    if(contrastOf(inkRGB, mixed)>=AVATAR_MIN_CONTRAST) return rgbToHex(mixed);
  }
  return rgbToHex(stopRGB.map((v,i)=>v+(toward[i]-v)*0.6));
}
function avatarBG(p, cc){
  const safePhoto=hearthSafeMediaURL(p&&p.photo);
  if(safePhoto) return `background-image:url('${safePhoto}');background-size:cover;background-position:center;`;
  const t = nameHash(p && p.name);
  const angle = Math.round(105 + t*70);                 // 105deg..175deg — light direction varies per person
  const mid = t < .5 ? cc.soft : cc.light;              // some lean lighter, some deeper
  const stop = Math.round(58 + t*22);                   // where the two tones meet
  const ink = avatarInkFor([cc.solid, mid, cc.soft]);
  const [c0,c1,c2] = [cc.solid, mid, cc.soft].map(s=>avatarStopFor(s, ink));
  return `--avatar-ink:${ink};background:linear-gradient(${angle}deg, ${c0} 0%, ${c1} ${stop}%, ${c2} 100%);`;
}
function avatarInner(p){ return hearthSafeMediaURL(p&&p.photo) ? '' : escapeHtml(initials(String(p?.name||''))); }

// Idea libraries by intent. {lead, rest} — lead is the warm hook, rest is the "why it matters".
const IDEAS = {
  maintain: [
    {action:"send a two-line check-in, no ask", note:"Just “thinking of you, hope things are good.” The rare message that arrives when you don't need anything is the one people remember."},
    {action:"send something that reminded me of them", note:"An article, a song, a photo — “saw this and thought of you” says you carry them with you even when they're not around."},
    {action:"share a small win or moment from my week", note:"Letting someone into the ordinary middle of your life — not just the headlines — is how warmth stays alive across distance."},
  ],
  spark: [
    {action:"reach out while it's still warm", note:"“Really enjoyed meeting you” lands best before the moment cools. A quick, low-pressure note keeps a new spark from quietly fading."},
    {action:"reference one thing we talked about", note:"“Still thinking about what you said about X.” Specific beats generic — it shows you were actually present, not just being polite."},
    {action:"suggest one small, easy next thing", note:"Lunch, a link, an intro. New connections grow from a light, concrete next step — not a big commitment neither of you is ready for."},
  ],
};

// Empty by default. Real people come from onboarding or the user's own entries.
const DEFAULT_PEOPLE = [];

let PEOPLE, nextId;
function loadState(){
  try{
    const raw = localStorage.getItem('fireside_people');
    if(raw){
      const normalized=hearthNormalizePeople(JSON.parse(raw));
      if(normalized){PEOPLE=normalized;nextId=PEOPLE.reduce((m,p)=>Math.max(m,Number(p.id)||0),0)+1;return;}
    }
  }catch(e){}
  PEOPLE = JSON.parse(JSON.stringify(DEFAULT_PEOPLE));
  nextId = (PEOPLE||[]).reduce((m,p)=>Math.max(m,Number(p.id)||0),0) + 1;
}
/* Returns whether the write actually landed. It used to swallow the result, so a
   storage failure left the new person on screen and in memory while nothing reached
   disk — they simply vanished at next launch, with one transient toast as the only
   warning. Callers can now tell, and hearthSafeSet warns again on a later failure
   rather than staying quiet forever after the first one. */
function save(){
  return hearthSafeSet('fireside_people', JSON.stringify(PEOPLE));
}
/* ═══════════ Every store Hearth writes, and what happens to each ═══════════

   One declared inventory, because there used to be three lists that drifted. `resetState`
   was kept meticulously current; `HEARTH_KEYS` — which drives backup, restore and the
   native mirror — was not updated when the domain modules landed. The result was that
   everything Hearth had been told, every interaction it had recorded, every calendar link,
   the user's own record and their Hearth's name were all absent from the backup file, from
   the crash mirror, and from the clear-before-restore. A user who exported their Hearth
   got their people and none of what Hearth knew about them.

   A key with no entry here is a bug, and `tests/storage-inventory.mjs` fails until someone
   adds one. That is the point: the cost of adding a store should include deciding, once and
   in writing, whether it belongs in a backup.

   The dispositions:

     canonical    the user's own life. Backed up, mirrored, cleared by reset.
     preference   a setting they chose. Same treatment — losing it on restore would be a
                  small betrayal of a choice they made.
     consent      an answer about what Hearth may do. Cleared by reset, never backed up:
                  a restored file must not silently re-grant permission on a new device.
     credential   an address Hearth talks to. Cleared by reset, never backed up, so a
                  restore never quietly reconnects anyone to a remote service.
     cache        rebuildable from its source. Never backed up — the Contacts index in
                  particular must never travel inside a file the user might send on.
     device       true of this install only: a free allowance, a zoom level, a build flag.
     diagnostic   development only, never in a shipped build.
     dead         written by nothing. Listed so its absence is a decision, not an oversight.

   `personScoped` marks a store keyed by person id. Those need clearing on restore even
   when they are being replaced, because person ids are sequential integers and a restored
   person #3 would otherwise inherit the previous occupant's interactions. See
   `replaceStoredSnapshot`. */
const HEARTH_STORAGE_INVENTORY = Object.freeze([
  // ── The user's life ──
  {key:'fireside_people',                    disposition:'canonical'},
  {key:'fireside_stories',                   disposition:'canonical'},
  {key:'fireside_events',                    disposition:'canonical'},
  {key:'fireside_commitments',               disposition:'canonical', personScoped:true},
  {key:'fireside_plans',                     disposition:'canonical', personScoped:true},
  {key:'fireside_memories_v1',               disposition:'canonical', personScoped:true},
  {key:'fireside_memories_v1_recovery_backup', disposition:'canonical', personScoped:true},
  {key:'hearth_groups_v1',                   disposition:'canonical', personScoped:true},
  {key:'hearth_custom_cats',                 disposition:'canonical'},
  // Everything Hearth has been told. The most personal store on the device, and the one
  // whose absence from backup was least defensible.
  {key:'hearth_life_context_v1',             disposition:'canonical', personScoped:true},
  // Plans and interactions — the canonical answer to "when did I last see Ryan".
  {key:'hearth_occurrences_v1',              disposition:'canonical', personScoped:true},
  /* What the user wrote or said about a day. Their own words, so it is canonical and it
     travels; not personScoped, because an entry belongs to a date rather than to anyone. */
  {key:'hearth_journal_v1',                  disposition:'canonical'},
  /* What Hearth read somewhere else and has not been allowed to believe yet: the proposals
     from an external source, and the ledger of which items have been ingested. Canonical
     because a dismissal is the user's own answer — losing it means the same rejected proposal
     comes back and saying no stops working — and personScoped because a pending proposal names
     a person by integer id. */
  {key:'hearth_external_context_v1',         disposition:'canonical', personScoped:true},
  /* What the user has already answered about what Hearth raised: dismissals, what has
     already been said out loud, and what they have already had in front of them. Nothing
     about their life is in here — every attention item is recomputed from the stores above
     on every read — but a dismissal is the user's own answer, so losing it means Hearth
     asks again and "not now" quietly stops working. personScoped because an attention id
     can carry a person's integer id inside it, and a restored person #3 must not inherit
     the previous occupant's answers. */
  {key:'hearth_attention_v1',                disposition:'canonical', personScoped:true},
  {key:'hearth_calendar_links_v1',           disposition:'canonical'},
  // The user themselves, and the Hearth they named.
  {key:'hearth_self_v1',                     disposition:'canonical'},
  {key:'hearth_persona_v1',                  disposition:'canonical'},
  // Where the first meeting reached, so a restore does not re-introduce Hearth to someone
  // who has already met it.
  {key:'hearth_has_onboarded',               disposition:'canonical'},
  {key:'hearth_onboarding_v2',               disposition:'canonical'},
  // The Gathering: when it happens, where it got to, and this week's answers.
  {key:'hearth_evening',                     disposition:'canonical'},
  {key:'hearth_gathering_progress_v1',       disposition:'canonical'},
  {key:'hearth_swipe_kept_v1',               disposition:'canonical', personScoped:true},
  {key:'hearth_swipe_skipped_v1',            disposition:'canonical', personScoped:true},
  {key:'hearth_first_gathering_v1',          disposition:'canonical'},
  {key:'hearth_first_gathering_person_v1',   disposition:'canonical', personScoped:true},
  {key:'hearth_first_gathering_seeded_v1',   disposition:'canonical'},

  // ── Choices the user made ──
  {key:'fireside_theme',                     disposition:'preference'},
  {key:'hearth_gentle_reminders_v1',         disposition:'preference'},
  {key:'hearth_swipe_taught',                disposition:'preference'},
  {key:'hearth_gathering_swipe_taught_v1',   disposition:'preference'},
  {key:'hearth_calendar_context',            disposition:'preference'},
  {key:'hearth_calendar_scope',              disposition:'preference'},
  {key:'hearth_perm_contacts',               disposition:'preference'},
  // Delivery bookkeeping. Backed up so a restore does not re-announce a week of reminders
  // the user has already seen.
  {key:'hearth_gentle_delivered_v1',         disposition:'preference'},
  {key:'hearth_gentle_notification_queue_v1', disposition:'preference'},

  // ── Answers about what Hearth may do ──
  {key:'hearth_realtime_consent_v1',         disposition:'consent', why:'agreeing to be listened to is a permission, and a restore on a new device has not been given it'},
  {key:'hearth_conversation_consent_v1',     disposition:'consent', why:'so is agreeing that what you type or say may be reasoned about remotely, and its replies voiced there'},

  // ── Addresses Hearth talks to ──
  {key:'hearth_intelligence_endpoint_v1',    disposition:'credential', why:'a restored backup must never silently reconnect anyone to a remote service'},
  {key:'hearth_intelligence_model_v1',       disposition:'credential', why:'travels with the endpoint it configures'},
  {key:'hearth_intelligence_access_v1',      disposition:'credential', why:'the access code that unlocks that endpoint; a secret for one proxy, never put in a backup file'},
  {key:'hearth_speech_model_v1',             disposition:'credential', why:'which speech model reads replies aloud at that endpoint; travels with the endpoint it configures'},
  {key:'hearth_speech_voice_v1',             disposition:'credential', why:'a voice override for that endpoint, set only by whoever is testing one; travels with the endpoint'},
  {key:'hearth_ai_endpoint_v1',              disposition:'credential', why:'the optional written-reflections endpoint, same reasoning'},

  // ── Rebuildable ──
  {key:'hearth_contact_directory_v1',        disposition:'cache', why:'a Hearth backup must never carry a copy of someone’s address book into a file they might send somewhere'},
  {key:'hearth_contact_directory_migrated_v1', disposition:'cache', why:'the note that the index has been built once'},

  // ── True of this install only ──
  {key:'hearth_usage_allowance_v1',          disposition:'device', why:'a free allowance is granted to a device, not restored from a file'},
  {key:'hearth_calendar_hour_px',            disposition:'device', why:'how far this screen is zoomed'},
  /* Set by whoever verified EventKit on this hardware. Not the user's, so a reset does not
     clear it: resetting Hearth is somebody asking to be forgotten, not a statement about
     whether this phone's calendar integration was ever tested. `resetExempt` exists for
     this one case and should stay rare. */
  {key:'hearth_calendar_device_verified_v1', disposition:'device', resetExempt:true, why:'set by whoever verified EventKit on this hardware; never travels, and is not the user’s to clear'},
  {key:'hearth_feedback_v1',                 disposition:'device', why:'notes the user is writing to us, kept here until they choose to send them'},

  // ── Development only ──
  {key:'hearth_dev_trace_v1',                disposition:'diagnostic', why:'disabled by default and never enabled in a shipped build'},
  {key:'hearth_dev_trace_enabled_v1',        disposition:'diagnostic', why:'whether a developer switched the trace on, remembered so that diagnosing a bad turn does not require having predicted it'},
  {key:'hearth_model_pricing_v1',            disposition:'diagnostic', why:'per-token rates a developer read off the provider’s price list, so a turn trace can report cost; empty by default, and never anything about the user'},

  // ── Written by nothing ──
  {key:'hearth_onboarding_draft_v1',         disposition:'dead', why:'the draft store of an onboarding that no longer exists'},
  {key:'hearth_stage_seen',                  disposition:'dead', why:'the milestone tier the user had been shown, from a progression system Hearth does not have'}
]);

/* Backed up, mirrored, and restored: the user's life and the choices they made. Nothing
   else, and every exclusion above carries its reason inline. */
const HEARTH_BACKED_UP = Object.freeze(HEARTH_STORAGE_INVENTORY
  .filter(entry=>entry.disposition==='canonical'||entry.disposition==='preference')
  .map(entry=>entry.key));

/* Cleared by a reset: everything except what is written by nothing. A reset is the user
   asking to be forgotten by this device, so consent, credentials and caches all go too. */
const HEARTH_RESET_KEYS = Object.freeze(HEARTH_STORAGE_INVENTORY
  .filter(entry=>entry.disposition!=='dead' && !entry.resetExempt)
  .map(entry=>entry.key));

/* Keyed by person id, so a restore has to clear them even when it is not replacing them.
   Person ids are sequential integers (`nextId++`), which means a restored person #3 would
   otherwise inherit whatever the previous occupant of id 3 had said and done. */
const HEARTH_PERSON_SCOPED_KEYS = Object.freeze(HEARTH_STORAGE_INVENTORY
  .filter(entry=>entry.personScoped)
  .map(entry=>entry.key));

if(typeof window!=='undefined'){
  window.HEARTH_STORAGE_INVENTORY=HEARTH_STORAGE_INVENTORY;
  window.HEARTH_BACKED_UP=HEARTH_BACKED_UP;
  window.HEARTH_RESET_KEYS=HEARTH_RESET_KEYS;
  window.HEARTH_PERSON_SCOPED_KEYS=HEARTH_PERSON_SCOPED_KEYS;
}

function resetState(){
  if(!confirm('Reset Hearth?\n\nThis clears your people, plans, memories, reminders, settings, and first-run setup on this device.')) return;
  /* Every key Hearth writes is declared in HEARTH_STORAGE_INVENTORY above, with the
     reason for each exclusion sitting beside it. A reset clears everything that is not
     dead — the user's life, their choices, their consents, the addresses this device was
     pointed at, and the caches — because a reset is someone asking to be forgotten by
     this device, and any of those left behind would be a way for it to remember them. */
  const keys=HEARTH_RESET_KEYS.slice();
  const finish=()=>{
    keys.forEach(k=>{try{localStorage.removeItem(k);}catch(e){}});
    PEOPLE=[]; GROUPS=[]; STORIES=[]; COMMITMENTS=[]; EVENTS=[]; PLANS=[]; HEARTH_EVENING=null;
    saveExtras&&saveExtras();
    location.reload();
  };
  const nativeClear=window.hearthClearNativeMirrors?.(keys);
  if(nativeClear&&typeof nativeClear.then==='function')nativeClear.then(finish).catch(()=>{if(typeof showToast==='function')showToast('Hearth couldn’t finish resetting this device. Nothing was restored or reloaded.');});
  else finish();
}

loadState();

/* ── Private Groups: one versioned local source of truth, distinct from categories,
   gathering plans, and Group Memories. Membership removals remain in the record so
   an edit never rewrites the fact that someone once belonged.

   What a group is — one name per group, membership with history, delete as archive — lives in
   `js/domain/person-groups.js`, where it can be tested without a browser and reached by the
   conversation. index.html loads that file ahead of this one for this block alone, because the
   groups are read while this file is still being parsed. What stays here is the wiring: the
   live array every surface renders from, the one write to storage, and the store built over
   both. Without the rules file the app still opens, and the groups are carried exactly as they
   were stored: nothing can edit them, and a write that passes through — deleting a person closes
   their memberships — puts back what was there rather than an empty list. ── */
const HEARTH_GROUPS_KEY='hearth_groups_v1';
const HEARTH_GROUP_RULES=window.HearthPersonGroups||null;
let GROUPS=[];
function hearthNormalizeGroupName(value){ return HEARTH_GROUP_RULES?HEARTH_GROUP_RULES.normalizeName(value):String(value||'').trim().replace(/\s+/g,' ').slice(0,60); }
function hearthNormalizeGroupStore(value,strict=false){
  if(HEARTH_GROUP_RULES) return HEARTH_GROUP_RULES.normalizeStore(value,strict);
  if(strict) return null;
  return {version:1,groups:Array.isArray(value?.groups)?value.groups.filter(group=>group&&typeof group==='object'):[]};
}
function loadGroups(){
  try{ GROUPS=hearthNormalizeGroupStore(JSON.parse(localStorage.getItem(HEARTH_GROUPS_KEY)||'{"version":1,"groups":[]}')).groups; }
  catch(e){ GROUPS=[]; }
}
function hearthGroupStoreJSON(){ return JSON.stringify({version:1,groups:GROUPS}); }
function saveGroups(){
  const serialized=hearthGroupStoreJSON();
  return hearthSafeSet(HEARTH_GROUPS_KEY,serialized)!==false && localStorage.getItem(HEARTH_GROUPS_KEY)===serialized;
}
function hearthGroupActiveMemberIds(group){
  return (group?.memberships||[]).filter(membership=>membership.removedAt===null).map(membership=>membership.personId);
}
loadGroups();
/* One store over the one array. The agent bridge reaches groups through this object and
   never builds its own, because two stores over one key would each hold a copy and quietly
   overwrite the other's writes. */
window.HearthGroups=HEARTH_GROUP_RULES?HEARTH_GROUP_RULES.createPersonGroupStore({
  list:()=>GROUPS,
  persist:saveGroups,
  getPeople:()=>PEOPLE
}):null;


// Stories (hearth journal) + Events + Commitments (the action loop)
let STORIES, EVENTS, COMMITMENTS, PLANS;
let HEARTH_EVENING = null;
let TALES_RITUAL_OPEN = false;
let HEARTH_REWARD_OPEN = false;
const HE_DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const EVENT_WEIGHTS = [
  {words:['funeral','death','grief','passed away','hospital','surgery','illness','sick'], label:'very heavy', score:92},
  {words:['wedding','move','moved','moving','baby','graduation'], label:'heavy', score:78},
  {words:['promotion','new job','interview','exam','birthday','anniversary'], label:'meaningful', score:60},
];
// Soft time buckets for planned items, in chronological order.
const PLAN_BUCKETS = ['Today','Tonight','Tomorrow','This week','This weekend','Next week','Someday'];
function bucketRank(b){ const i=PLAN_BUCKETS.indexOf(b); return i<0?99:i; }
function loadExtras(){
  try{ STORIES = JSON.parse(localStorage.getItem('fireside_stories')||'[]'); }catch(e){ STORIES=[]; }
  try{ EVENTS = JSON.parse(localStorage.getItem('fireside_events')||'[]'); }catch(e){ EVENTS=[]; }
  try{ COMMITMENTS = JSON.parse(localStorage.getItem('fireside_commitments')||'[]'); }catch(e){ COMMITMENTS=[]; }
  // Older builds used "done" for a resolved follow-up while weekly reflection
  // expected "closed". Normalize that legacy state so completed care is not lost.
  COMMITMENTS.forEach(c=>{
    if(c.status==='done'){
      c.status='closed';
      c.closed=c.closed||c.completedAt||Date.now();
    }
  });
  try{ PLANS = JSON.parse(localStorage.getItem('fireside_plans')||'null'); }catch(e){ PLANS=null; }
  if(!PLANS){ PLANS = seedPlans(); savePlans(); }
  // Migrate legacy plans (boolean `done` only) onto the Show Up state model, once.
  let migrated=false;
  PLANS.forEach(pl=>{
    if(!pl.state){
      pl.state = pl.done ? 'reflected' : 'reach_out_later';
      pl.stateLog = [{state:pl.state, at:pl.planned||Date.now()}];
      migrated=true;
    }
  });
  if(migrated) savePlans();
}
// A plan's `state` drives Show Up flow behavior; `done` stays in sync for older code
// that only ever reads the boolean (activePlans, backup, etc.).
function setPlanState(pl, state){
  if(pl.state===state){
    pl.done = (state==='completed' || state==='reflected' || state==='released');
    return false;
  }
  pl.state = state;
  pl.stateLog = pl.stateLog || [];
  pl.stateLog.push({state, at:Date.now()});
  pl.done = (state==='completed' || state==='reflected' || state==='released');
  if(state==='confirmed'){
    pl.everConfirmed = true;
    pl.confirmedAt = Date.now();
  }
  return true;
}
// A confirmed (or still-unconfirmed) plan whose captured time has passed moves to
// elapsed_unconfirmed so Hearth can invite a reflection or a gentle reschedule —
// never silently claim the meeting happened. Loose bucket times (no whenTimestamp)
// never auto-transition; there is nothing reliable to compare against.
const PLAN_ELAPSED_GRACE_MS = 3*3600000;
function checkElapsedPlans(){
  const now=Date.now();
  let changed=false;
  (PLANS||[]).forEach(pl=>{
    if((pl.state==='confirmed' || pl.state==='awaiting_response') && typeof pl.whenTimestamp==='number' && now > pl.whenTimestamp + PLAN_ELAPSED_GRACE_MS){
      setPlanState(pl,'elapsed_unconfirmed');
      changed=true;
    }
  });
  if(changed) savePlans();
}
// Empty by default. Promises are created by onboarding, Gathering, or the user.
function seedPlans(){ return []; }
// A plan quietly fades after lingering ~2 weeks — so Tending never becomes a guilt pile.
// Exact-time plans age from their scheduled time, not their creation time, so a plan
// made well in advance cannot disappear before it happens.
const PLAN_FADE_DAYS = 14;
function activePlans(){
  const now=Date.now();
  return (PLANS||[]).filter(pl=>{
    if(pl.done) return false;
    const scheduled=typeof pl.whenTimestamp==='number' ? pl.whenTimestamp+PLAN_ELAPSED_GRACE_MS : 0;
    const ageAnchor=Math.max(pl.planned||now,scheduled);
    const age = (now-ageAnchor)/86400000;
    return age < PLAN_FADE_DAYS;   // older ones simply drift out of Tending
  });
}
// The Tending list specifically: activePlans() minus plans for an archived person.
// Group plans (no single personId owner) always pass through untouched. Every
// Tending-rendering call site must use this (not activePlans() directly) so an
// archived person's plan disappears from every one of them in lockstep.
function tendingOpenPlans(){
  return activePlans().filter(pl=>{
    if(pl.groupActivity) return true;
    const person=PEOPLE.find(p=>String(p.id)===String(pl.personId));
    return !(person && person.archived);
  });
}
function planDisplayWhen(pl){
  return pl&&pl.whenLabel ? pl.whenLabel : softWhen(pl&&pl.when);
}
function participantSnapshotFor(ids){
  return [...new Set((Array.isArray(ids)?ids:[]).map(String))].map(id=>(PEOPLE||[]).find(p=>String(p.id)===id)).filter(Boolean).map(p=>({id:String(p.id),name:p.name}));
}
function planSortValue(pl){
  if(pl&&typeof pl.whenTimestamp==='number') return pl.whenTimestamp;
  const today=new Date(); today.setHours(0,0,0,0);
  return today.getTime()+(bucketRank(pl&&pl.when)+1)*86400000;
}
function savePlans(){ hearthSafeSet('fireside_plans', JSON.stringify(PLANS)); }
function saveExtras(){
  hearthSafeSet('fireside_stories', JSON.stringify(STORIES));
  hearthSafeSet('fireside_events', JSON.stringify(EVENTS));
  hearthSafeSet('fireside_commitments', JSON.stringify(COMMITMENTS));
  savePlans();
}
loadExtras();
loadHearthEvening();

// Log an open commitment to reach out — the Hearth will later ask how it went.
function logCommitment(p, text, channel, origin=null){
  const now=Date.now();
  const commitment={ id:now+Math.random(), personId:p.id, personName:p.name,
    text:text||('reach out to '+p.name), channel:channel||null, made:now, createdAt:now,
    status:'open', outcome:null, origin:origin||null };
  COMMITMENTS.unshift(commitment);
  saveExtras();
  return commitment;
}

let CATEGORIES = {
  family:     "Family",
  friends:    "Friends",
  mentors:    "Mentors",
  professional:"Professional connections",
  special:    "Special someone",
};

// ── Cadence ──
// Each category has a default rhythm, in days: roughly how often it naturally wants
// tending. An input to what the Gathering brings forward, never shown to anyone.
let CADENCE = { family:21, friends:14, mentors:30, professional:45, special:10, _default:21 };

// ── Custom categories (added by the user — e.g. a church leader's "Youth group") ──
// Warm palette they can choose from; each entry drives the flame + avatar colors.
const CUSTOM_PALETTE = [
  {name:"Ember",  solid:"#e8743b", soft:"#f0a35e", light:"#f7d4b0"},
  {name:"Gold",   solid:"#e0a52e", soft:"#edc05a", light:"#f7e6b0"},
  {name:"Coral",  solid:"#e85d6f", soft:"#f0899a", light:"#f7ccd3"},
  {name:"Sage",   solid:"#6fa38c", soft:"#93c0ac", light:"#cfe4da"},
  {name:"Sky",    solid:"#5b8fb0", soft:"#83b0c9", light:"#cfe0ea"},
  {name:"Plum",   solid:"#9b6fb0", soft:"#b993c9", light:"#e0cfe9"},
  {name:"Rust",   solid:"#b06a3f", soft:"#c98d63", light:"#e9cbb0"},
  {name:"Rose",   solid:"#d6608f", soft:"#e589ad", light:"#f6cdda"},
];
let CUSTOM_CATS = {}; // key -> {label, colorIndex, cadence}
function loadCustomCats(){
  try{ CUSTOM_CATS = JSON.parse(localStorage.getItem('hearth_custom_cats')||'{}'); }catch(e){ CUSTOM_CATS={}; }
  applyCustomCats();
}
function saveCustomCats(){
  hearthSafeSet('hearth_custom_cats', JSON.stringify(CUSTOM_CATS));
}
// Merge stored custom categories into the live maps so everything downstream just works.
function applyCustomCats(){
  Object.entries(CUSTOM_CATS).forEach(([key,c])=>{
    CATEGORIES[key] = c.label;
    const pal = CUSTOM_PALETTE[c.colorIndex] || CUSTOM_PALETTE[0];
    CAT_COLORS[key] = {solid:pal.solid, soft:pal.soft, light:pal.light};
    CADENCE[key] = c.cadence || 21;
  });
}
// Create a new custom category from a label + chosen color; returns its key.
function addCustomCategory(label, colorIndex){
  label=(label||'').trim(); if(!label) return null;
  const base='cat_'+label.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
  let key=base, n=2; while(CATEGORIES[key]){ key=base+'_'+(n++); }
  CUSTOM_CATS[key]={label, colorIndex:(colorIndex??0), cadence:21};
  saveCustomCats(); applyCustomCats();
  return key;
}
function isCustomCat(key){ return !!CUSTOM_CATS[key]; }

/* The standalone category creator is gone with its sheet. Naming a relationship type on
   its own screen, before anybody is in it, asked the user to model their life in the
   abstract and sat confusingly beside "Create group", which is a different idea entirely.
   Categories are now made only in the place they mean something — the "+ New" pill while
   you are answering who this person is to you (see openCatCreator). `addCustomCategory`,
   `CUSTOM_CATS` and their persistence are untouched, so every category anyone already
   created still loads, still colours its people, and still keeps its cadence. */
function deleteCustomCategory(key){
  if(!CUSTOM_CATS[key]) return;
  // people in a deleted category fall back to uncategorized
  PEOPLE.forEach(p=>{ if(p.cat===key) p.cat=null; });
  delete CUSTOM_CATS[key]; delete CATEGORIES[key]; delete CAT_COLORS[key]; delete CADENCE[key];
  saveCustomCats(); save&&save();
}

function cadenceFor(p){
  /* The `deepen` branch that shortened this by 40% is gone with the value itself — it
     could not fire, because nothing ever wrote `deepen`. */
  return CADENCE[p?.cat] || CADENCE._default || 21;
}
/* How long since Hearth last helped the user reach toward this person.

   Read `lastTended` for exactly that and nothing more. It is set from eleven places that
   mean eleven slightly different things — tapping Call before any call happens, saying
   you are waiting to hear back, closing a follow-up, confirming a Gathering — and it keeps
   no history and no channel. As a cadence clock, which is all this function feeds, that
   conflation is harmless and even right: every one of those is a moment the user turned
   toward that person, and the cadence engine only wants to know when they last did.

   What it must never be read as is evidence that two people saw or spoke to each other.
   That question has its own record now — a completed Occurrence with an `occurredAt` and
   a `channel` — and `HearthCalendarStack.occurrences.lastInteraction(personId)` is the
   only honest answer to it. Reading `lastTended` there would have Hearth reporting an
   unanswered text as a meeting. */
function daysSinceContact(p){
  if(p.lastTended){ return Math.max(0,(Date.now()-p.lastTended)/86400000); }
  // Unknown history stays unknown. Hearth must never invent when two people last spoke.
  return null;
}
/* Recency as a feeling, never a number. A raw count ("47 days since last
   touch") reads as a measurement of the user's attention; see docs/COPY.md.
   Lowercase, for use inside a longer meta line. */
function softRecencyPhrase(days){
  if(!Number.isFinite(days)) return 'nothing here yet';
  if(days < 4) return 'you talked recently';
  if(days < 21) return 'it’s been a couple weeks';
  return 'it’s been a while';
}
/* Reset the outreach clock. Not a record that contact happened — see daysSinceContact. */
function tend(p){ p.lastTended = Date.now(); }
/* When Hearth last brought someone forward at a Gathering — which is a different fact
   from when the user last tended them. This one is about Hearth's attention, not the
   user's: a person who was asked about last week has been asked about, and putting the
   same name at the top of the same pile seven days later is the same question, not a
   new one. Nothing here is ever shown to the user; it only decides whose turn it is. */
function daysSinceConsidered(p){
  if(p && p.lastConsidered){ return Math.max(0,(Date.now()-p.lastConsidered)/86400000); }
  return null;
}
function considerNow(p){ if(p) p.lastConsidered = Date.now(); }
// Upcoming date within N days (birthday/anniversary), rolls to this year
function upcomingDateDays(p){
  if(!p.dates || !p.dates.length) return null;
  const now=new Date(); now.setHours(0,0,0,0);
  let best=null;
  p.dates.forEach(dt=>{
    if(!dt.when) return;
    const d=new Date(dt.when+'T00:00:00'); d.setFullYear(now.getFullYear());
    if(d<now) d.setFullYear(now.getFullYear()+1);
    const days=Math.round((d-now)/86400000);
    if(best===null || days<best.days) best={days, occ:dt.occ};
  });
  return best;
}

// No "warmth" or "cooling" — people don't lose love, they get busy. Closeness is a
// cadence, not a ranking of people: it decides how often a relationship naturally wants
// tending, and `hearthPriorityCandidates` is the one place that reads it.
const CLOSENESS = { family:3, special:3, mentors:2, friends:2, professional:1, _default:2 };
function closenessRank(p){ return CLOSENESS[p.cat] ?? CLOSENESS._default; }

/* `tendingReason` lived here — a second, complete prioritizer with its own four tiers
   and its own copy, written for a "Today" surface that was never built. Nothing rendered
   it; its only caller was `hearthStage`, which used it as a counter and needed one fact
   from it, now asked for directly below. Two ranking engines disagreeing quietly is
   worse than one, so it is gone. The event tier it reserved (`p.event.confident`) was
   never written by anything either; the live signal is `personEventSignal`, which reads
   the dates and events the user actually gave Hearth. */
/* `isThreadQuiet` stood here. Its only remaining caller was `hearthStage`, the tier
   system deleted below, so it went with it — a second "is this person overdue" predicate
   sitting beside `cadenceFor` in the ranking pass is exactly the kind of duplicate the
   comment above warns about. */

let openPersonId = null;

function initials(n){return n.trim().split(/\s+/).map(w=>w[0]).slice(0,2).join("").toUpperCase();}

/* "1 people" read as a bug in the one sentence meant to feel like a friend talking.
   Everywhere a count of people is shown, it comes from here. Archived people have
   been stepped back from, so they are not among the people being kept close. */
function peopleCountLabel(n){ return `${n} ${n===1?'person':'people'}`; }
function activePeopleCount(){ return (window.PEOPLE||[]).filter(p=>!p.archived).length; }
window.peopleCountLabel=peopleCountLabel;
window.activePeopleCount=activePeopleCount;

function renderPeople(){
  const c = document.getElementById('people');
  const restC = document.getElementById('peopleRest');
  if(c){
    c.innerHTML = '';
    if(restC) restC.innerHTML='';
    // The people you planned for at Hearth Gathering — held gently (never a list to clear).
    // Archived people quietly leave Tending; group plans with no single owner pass through untouched.
    const open = activePlans().filter(pl=>{
      const person = PEOPLE.find(x=>x.id===pl.personId);
      return !(person && person.archived);
    }).sort((a,b)=> planSortValue(a)-planSortValue(b));

    const sr=document.querySelector('#screen-home .section-row');
    if(!open.length){
      const hasPeople = PEOPLE.length > 0;
      c.innerHTML = `<div class="today-empty ui">
        <div class="today-empty-title">${hasPeople ? "Nothing is asking for your attention right now." : "Your Hearth begins with one person."}</div>
        <div class="today-empty-sub">${hasPeople ? "When you're ready, Hearth Gathering can help you choose one small way to show up this week." : "Add someone who matters, then Hearth can help you carry one thoughtful intention into the week."}</div>
        <button class="btn primary" style="margin-top:18px" onclick="${hasPeople ? "openHearthEvening('arrive')" : "openAddPerson()"}">${hasPeople ? "Start Hearth Gathering" : "Add someone"}</button>
      </div>`;
      if(sr) sr.style.display='none';
    } else {
      if(sr) sr.style.display = open.length>1?'flex':'none';
      // ── The one most on your mind — held warmly, not as a task ──
      const next = open[0];
      const p = PEOPLE.find(x=>x.id===next.personId);
      if(p){
        const cc=catColors(p);
        const first=p.name.split(' ')[0];
        const hero=document.createElement('article');
        hero.className='t-nudge-card';
        hero.dataset.id=p.id;
        hero.innerHTML=`
          <div class="t-next-row">
            <span class="t-next-label">Up next</span>
            <span class="t-when">you hoped ${escapeHtml(planDisplayWhen(next))}</span>
          </div>
          <div class="t-person-head" onclick="openPerson(${p.id})">
            <div class="avatar" style="${avatarBG(p,cc)}">${avatarInner(p)}</div>
            <div><div class="t-name">${escapeHtml(p.name)}</div><div class="t-meta">${escapeHtml(p.meta||'')}</div></div>
          </div>
          <div class="t-reason">${escapeHtml(next.what)}</div>
          <div class="t-actions">
            <button class="btn primary" onclick="event.stopPropagation();completePlan('${next.id}')">I reached out</button>
            <button class="btn secondary" onclick="event.stopPropagation();openPerson(${p.id})">Their story</button>
            <button class="btn secondary" onclick="event.stopPropagation();hearthOpenCalendarExport('${next.id}')">Review calendar</button>
          </div>`;
        c.appendChild(hero);
      }
      // ── Also on your mind — soft rows, no checkboxes ──
      if(restC){
        open.slice(1).forEach(pl=>{
          const p=PEOPLE.find(x=>x.id===pl.personId); if(!p) return;
          const cc=catColors(p);
          const row=document.createElement('div');
          row.className='t-plan-row';
          row.onclick=()=>openPerson(p.id);
          row.innerHTML=`
            <div class="avatar sm" style="${avatarBG(p,cc)}">${avatarInner(p)}</div>
            <div class="t-row-main">
              <div class="t-row-name">${escapeHtml(p.name)}</div>
              <div class="t-row-note">${escapeHtml(pl.what)}</div>
            </div>
            <span class="t-when sm">${escapeHtml(planDisplayWhen(pl))}</span>
            <button type="button" class="folk-reach t-row-calendar" aria-label="Review calendar event for ${escapeHtml(p.name)}" onclick="event.stopPropagation();hearthOpenCalendarExport('${pl.id}')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18"/><path d="M8 3v4M16 3v4"/></svg></button>`;
          restC.appendChild(row);
        });
      }
    }
  }
  renderCircle();
  renderHearth();
  const activeCount = PEOPLE.filter(p=>!p.archived).length;
  const pc=document.getElementById('profCount'); if(pc) pc.textContent=peopleCountLabel(activeCount);
  const ht=document.getElementById('hearthText');
  if(ht){ ht.innerHTML=`<b>${peopleCountLabel(activeCount)}</b> live here. Hearth is holding what you told it.`; }
}
// Soften the time so it reads as an intention, not a deadline.
/* The guard is not decoration. Every plan Hearth writes carries a string `when`, but a
   plan can also arrive from a restored backup file or an older schema, and one without
   it threw straight out of renderPeople — which meant a single malformed plan rendered
   the entire home screen blank, with no way back except a reset. A plan whose time
   Hearth cannot read is still a plan worth showing. */
function softWhen(b){
  if(typeof b!=='string' || !b.trim()) return 'sometime soon';
  return { 'Today':'today','Tonight':'tonight','Tomorrow':'tomorrow','This week':'this week','This weekend':'this weekend','Next week':'next week','Someday':'sometime soon' }[b] || b.toLowerCase();
}

/* My Folks screen */
/* ── Looking someone up ──
   One field instead of a row of sort modes. It reads name, group, and the small details
   Hearth already holds, so "climbing" or "family" both find people without anything
   having been tagged first. Empty query = the ordinary grouped list. */
let folksQuery='';
function folksMatches(p, query){
  if(!query) return true;
  const haystack=[
    p.name,
    CATEGORIES[p.cat]||'',
    p.cat||'',
    ...(Array.isArray(p.details)?p.details:[]),
    ...(Array.isArray(p.dates)?p.dates.map(d=>`${d.occ||''} ${d.when||''}`):[])
  ].join(' ').toLowerCase();
  // Every word must appear somewhere, so "sara lunch" narrows rather than widens.
  return query.split(/\s+/).filter(Boolean).every(word=>haystack.includes(word));
}
function filterFolks(value){
  folksQuery=String(value||'').trim().toLowerCase();
  renderCircle();
}
window.filterFolks=filterFolks;

/* The people in a group, as anyone looking at it sees them: those Hearth still holds, by name. */
function hearthGroupMemberPeople(group){
  const activeIds=new Set(hearthGroupActiveMemberIds(group).map(String));
  return (PEOPLE||[]).filter(person=>!person.archived&&activeIds.has(String(person.id)))
    .sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),undefined,{sensitivity:'base'}));
}
/* Three names and how many more. A group of fourteen is a list to open, not a sentence to read
   on the shelf. */
function hearthGroupMemberNames(group){
  const names=hearthGroupMemberPeople(group).map(person=>person.name);
  if(!names.length) return 'No one in it yet';
  if(names.length===1) return names[0];
  if(names.length===2) return `${names[0]} and ${names[1]}`;
  if(names.length===3) return `${names[0]}, ${names[1]}, and ${names[2]}`;
  const rest=names.length-3;
  return `${names.slice(0,3).join(', ')}, and ${rest} ${rest===1?'other':'others'}`;
}
function hearthPeopleCount(count){ return `${count} ${count===1?'person':'people'}`; }
function hearthAppendGroupShelf(container,query=''){
  const normalized=String(query||'').trim().toLocaleLowerCase();
  const groups=(GROUPS||[]).filter(group=>group.state==='active').filter(group=>{
    if(!normalized) return true;
    const people=hearthGroupMemberPeople(group).map(person=>person.name).join(' ');
    return `${group.name} ${people}`.toLocaleLowerCase().includes(normalized);
  }).sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),undefined,{sensitivity:'base'}));
  if(!groups.length) return 0;
  const section=document.createElement('section');
  section.className='hearth-groups-shelf ui';
  const heading=document.createElement('div');
  heading.className='hearth-groups-heading';
  heading.innerHTML='<span>Your groups</span><small>Private to your Hearth</small>';
  section.appendChild(heading);
  groups.forEach(group=>{
    const memberCount=hearthGroupMemberPeople(group).length;
    const button=document.createElement('button');
    button.type='button'; button.className='hearth-group-card';
    button.dataset.hearthGroupId=String(group.id);
    button.setAttribute('aria-label',`${group.name}, ${hearthPeopleCount(memberCount)}${memberCount?`: ${hearthGroupMemberNames(group)}`:''}`);
    const top=document.createElement('span'); top.className='hearth-group-card-top';
    const title=document.createElement('span'); title.className='hearth-group-card-name'; title.textContent=group.name;
    top.append(title);
    /* No pill beside "No one in it yet": a zero says the same thing twice. */
    if(memberCount){
      const count=document.createElement('span'); count.className='hearth-group-card-count'; count.textContent=String(memberCount); count.setAttribute('aria-hidden','true');
      top.append(count);
    }
    const members=document.createElement('span'); members.className='hearth-group-card-members'; members.textContent=hearthGroupMemberNames(group);
    button.append(top,members);
    button.addEventListener('click',()=>window.openHearthGroup?.(group.id));
    section.appendChild(button);
  });
  container.appendChild(section);
  return groups.length;
}

function renderCircle(){
  const allActive = PEOPLE.filter(p=>!p.archived);
  const activePeople = allActive.filter(p=>folksMatches(p,folksQuery));
  const cc0=document.getElementById('circleCount'); if(cc0) cc0.textContent = allActive.length + (allActive.length===1?' person':' people');
  const c = document.getElementById('circleList');
  c.innerHTML='';

  // group by category, in defined order; skip empty groups
  Object.keys(CATEGORIES).forEach(catKey=>{
    const group = activePeople.filter(p=>p.cat===catKey);
    if(!group.length) return;
    c.appendChild(catHeader(CATEGORIES[catKey], (CAT_COLORS[catKey]||CAT_COLORS._default).solid, group.length));
    group.forEach(p=> c.appendChild(circleItem(p)) );
  });
  const uncat = activePeople.filter(p=>!p.cat || !CATEGORIES[p.cat]);
  if(uncat.length){
    c.appendChild(catHeader('New connections', CAT_COLORS._default.solid, uncat.length));
    uncat.forEach(p=> c.appendChild(circleItem(p)) );
  }
  /* Groups, after the people in them.

     The shelf used to open this screen, so "the people in your life" began with two group
     cards and the first face was below the fold. A group is a way of looking at people the
     user has already put here; it belongs under them, not in front of them. */
  const visibleGroupCount=hearthAppendGroupShelf(c,folksQuery);
  // A search that finds no one says so plainly, and leaves the way back obvious.
  if(folksQuery && !activePeople.length && !visibleGroupCount && allActive.length){
    c.innerHTML=`<div class="folks-empty ui">No one here matches “${escapeHtml(folksQuery)}” yet.<br>Hearth searches names, groups, and the details you've saved.</div>`;
    return;
  }
  if(!allActive.length){
    c.insertAdjacentHTML('beforeend', `<div class="today-empty ui" style="padding-top:32px">
      <div class="today-empty-title">Who belongs close to your Hearth?</div>
      <div class="today-empty-sub">This is where Hearth keeps what it knows about the people you choose — the details, the dates, the small things — so you don’t have to hold them. Start with one.</div>
      <button class="btn primary" style="margin-top:18px" onclick="openAddPerson()">Add someone</button>
    </div>`);
  }
  // A small, collapsed shelf for people kept at a distance — never deleted outright,
  // always one tap from coming back.
  const archived = PEOPLE.filter(p=>p.archived && folksMatches(p,folksQuery));
  if(archived.length){
    c.appendChild(catHeader('Archived', CAT_COLORS._default.solid, archived.length));
    archived.forEach(p=> c.appendChild(archivedItem(p)) );
  }
}
// A restore-only row for someone kept at a distance — same folk-card shape as circleItem,
// but the reach button becomes a Restore text-button and the row does not open their profile.
function archivedItem(p){
  const el=document.createElement('article');
  el.className='folk-card';
  el.innerHTML=`
    <div class="folk-head">
      <div style="flex:1;min-width:0">
        <div class="folk-name">${escapeHtml(p.name)}</div>
        <div class="folk-meta">${escapeHtml(p.meta||'')}</div>
      </div>
      <button type="button" class="mb-add" onclick="event.stopPropagation();restorePerson(${p.id})">Restore</button>
    </div>`;
  return el;
}
// Bring someone back from a distance — they simply return to My Folks, Tending, and Hearth
// Gathering. Through the domain, for the same reason archiving is: one operation, one place
// that knows what coming back involves.
function restorePerson(id){
  const p = PEOPLE.find(x=>x.id===id); if(!p) return;
  const outcome = window.hearthRestorePerson(id);
  if(!outcome || outcome.ok === false) return;
  renderCircle();
  showToast(`<b>${p.name.split(' ')[0]}</b> is close again.`);
}
// A colored, standout category heading
function catHeader(label, color, count){
  const header=document.createElement('div');
  header.className='cat-header ui';
  header.style.setProperty('--cat', color);
  header.innerHTML=`<span class="cat-dot"></span><span class="cat-name">${escapeHtml(label)}</span><span class="cat-count">${Number(count)||0}</span>`;
  return header;
}

// A folk card — keepsake style: head, one warm next step, memory count
function circleItem(p){
  const cc = catColors(p);
  const memCount = personMemories(p).length;
  const first = p.name.split(' ')[0];
  const el=document.createElement('article');
  el.className='folk-card';
  el.onclick=()=>openPerson(p.id);
  // soft recency — a feeling, never a number
  const days = daysSinceContact(p);
  /* With no contact recorded this said "nothing here yet", which then ran on into "· 1
     memory" — the row denying it held anything and listing what it held, in one line. */
  const recency = Number.isFinite(days) ? softRecencyPhrase(days) : '';
  const up = upcomingDateDays(p);
  const dateHint = (up && up.days<=14) ? `${recency?' · ':''}${up.occ} soon` : '';
  const memHint = memCount ? `${(recency||dateHint)?' · ':''}${memCount} memor${memCount>1?'ies':'y'}` : '';
  el.innerHTML=`
    <div class="folk-head">
      <div class="avatar" style="width:46px;height:46px;border-radius:16px;font-size:1rem;${avatarBG(p,cc)}">${avatarInner(p)}</div>
      <div style="flex:1;min-width:0">
        <div class="folk-name">${escapeHtml(p.name)}</div>
        <div class="folk-meta">${escapeHtml(p.meta||'')}</div>
        <div class="folk-recency">${escapeHtml(recency+dateHint+memHint)}</div>
      </div>
      <button type="button" class="folk-showup" onclick="event.stopPropagation();openShowUpSheet(${p.id})" aria-label="Show up for ${escapeHtml(first)}">Show up</button>
    </div>`;
  return el;
}
function doActionFor(id, channel){
  const p=PEOPLE.find(x=>x.id===id); if(!p) return;
  tend(p);
  const first = p.name.split(' ')[0];
  const verb = { 'Call':'call', 'Text':'text', 'In person':'see', 'Social':'message' }[channel] || 'reach out to';
  logCommitment(p, `${verb} ${first}`, channel);   // Hearth will ask how it went
  save();
  glowMoment(p);   // the numberless, un-ranked warm reward
  const chanWord = channel ? `${channel==='In person'?'saw':channel==='Call'?'called':channel==='Text'?'texted':'messaged'} ` : 'reached out to ';
  showToast(`You ${chanWord}<b>${first}</b>. Hearth will ask how it went when you next visit.`);
  renderPeople();
}
// A warm, numberless glow — the reward for the intention. No count, no rank.
function glowMoment(p){
  /* The affirmation's embers used to rise from Tending's own backdrop. That backdrop is
     now the shared ambient layer, which sleeps unless the hearth is listening — so these
     were still being created and were every one of them invisible. The affirmation is an
     established Hearth moment and owns its own light: wake the layer for exactly as long
     as the moment lasts, then let it settle back to sleep. If the hearth is already awake
     (someone completed a plan by voice) leave it alone — it is not ours to put out. */
  const ambient=document.getElementById('hearthAmbient');
  const ambientWasAwake=!!ambient?.classList.contains('awake');
  if(ambient && !ambientWasAwake) ambient.classList.add('awake');
  for(let i=0;i<22;i++) setTimeout(()=>{ try{spawnTendingEmber();}catch(e){} }, i*40);
  const first = p ? p.name.split(' ')[0] : '';
  const g=document.createElement('div');
  g.className='glow-moment';
  g.innerHTML=`
    <div class="glow-wash"></div>
    <div class="glow-burst"></div>
    <div class="glow-core">
      <div class="glow-word">warmth given</div>
      ${first?`<div class="glow-sub">you showed up for ${first}</div>`:''}
    </div>`;
  document.body.appendChild(g);
  requestAnimationFrame(()=>g.classList.add('show'));
  setTimeout(()=>{
    g.classList.remove('show');
    setTimeout(()=>g.remove(), 700);
    // Long enough for the last ember of the burst to finish its rise, and only if this
    // moment is what woke the layer.
    if(ambient && !ambientWasAwake && !window.HearthAgent?.isActive?.()) ambient.classList.remove('awake');
  }, 2200);
}
/* Navigation */

/* The four places, in the order the bar shows them.

   Settings is not among them. It stopped being a destination on 2026-09-09 and became a
   presentation over whichever place the user is already standing on — the one screen in
   Hearth that was about the app rather than about anybody's life, sitting permanently
   beside their people and their memories.

   The hearth is not among them either, and that is the reading of the bar this list exists
   to rule out. It is a control over all four, on a layer of its own, and it is never a
   place the user is sent to. */
const HEARTH_ROOTS = Object.freeze(['home','circle','tales','plan']);

/* Where each place was when the user left it, for this session and no further.

   This reverses a deliberate earlier choice — arriving used to put every screen back at its
   top — and the reversal is the owner's, recorded with the restructure. The reason the old
   rule existed is real: coming back half-way down a list you scrolled ten minutes ago is
   disorienting. The reason it stopped being right is that there are four places now rather
   than three-and-a-settings-screen, and moving between them is something a user does inside
   one train of thought. Losing your place in My Folks because you glanced at Plan is the
   worse of the two, and it is the one that happens every time.

   Nothing here is written down. A remembered destination that survived a relaunch would be
   Hearth deciding where somebody starts their day, and Hearth opens on Tending. */
const hearthRootScroll = new Map();
function hearthRootScroller(root){
  const screen=document.getElementById('screen-'+root);
  return screen ? screen.querySelector('.scroll') : null;
}
function hearthCurrentRoot(){
  const open=HEARTH_ROOTS.find(root=>{
    const el=document.getElementById('screen-'+root);
    return el && el.style.display!=='none';
  });
  return open || 'home';
}

/* What the header says, per destination.

   One heading and one line under it, written on arrival. The line is what this place is
   for in the plainest words that are still Hearth's — never a count, never a measure of
   how the user is doing, and never an instruction. */
const HEARTH_ROOT_TITLES={
  home:{title:'Tending', sub:'What\u2019s worth noticing today.'},
  circle:{title:'My Folks', sub:'The people in your life.'},
  tales:{title:'Tales', sub:'Everything you\u2019ve kept.'},
  plan:{title:'Plan', sub:'Your time, and what\u2019s in it.'}
};
function hearthWriteAppTitle(screen){
  const named=HEARTH_ROOT_TITLES[screen]||HEARTH_ROOT_TITLES.home;
  const title=document.getElementById('appTitle');
  const sub=document.getElementById('appSubtitle');
  if(title) title.textContent=named.title;
  if(sub) sub.textContent=named.sub;
}

function go(screen){
  /* The names Settings used to answer to. Anything written before the restructure — a
     stored notification payload, the agent's own route table, a caller in a file nobody
     revisited — opens the presentation rather than failing silently or quietly becoming a
     fifth destination. */
  if(screen==='profile'||screen==='you'||screen==='settings'){ openHearthSettings(); return; }
  if(!HEARTH_ROOTS.includes(screen)) screen='home';
  /* Arriving somewhere else closes Settings, the way choosing a tab already leaves the
     Gathering. A destination change is the user asking to be somewhere; a presentation left
     hanging over a screen they did not open it from is a trap, and this one holds the shell
     inert while it is up. Ordinarily nothing gets here while Settings is open — it covers
     the bar — but a notification can arrive from outside the app at any moment. */
  if(hearthSettingsIsOpen()) closeHearthSettings();
  /* A manual memory review is a modal decision, not a destination. Navigating away
     dismisses it through its own review boundary before the next tab is shown. */
  if(document.getElementById('hearthCapture')?.classList.contains('show') && typeof window.closeHearthReview==='function'){
    window.closeHearthReview();
  }
  const leaving=hearthCurrentRoot();
  if(leaving!==screen){
    const from=hearthRootScroller(leaving);
    if(from) hearthRootScroll.set(leaving, from.scrollTop);
    /* Plan gives the day back to the calendar surface on the way out, so nothing is left
       painting into a screen nobody is looking at, and returning finds the day the user
       left rather than this morning. */
    if(leaving==='plan' && window.HearthCalendarSurface && typeof window.HearthCalendarSurface.unmount==='function'){
      window.HearthCalendarSurface.unmount();
    }
  }
  HEARTH_ROOTS.forEach(s=>{
    const el=document.getElementById('screen-'+s);
    if(!el) return;
    if(s===screen){
      el.style.display='flex';
      el.classList.remove('entering');
      void el.offsetWidth;
      el.classList.add('entering');
    } else {
      el.style.display='none';
    }
  });
  const arrivedScroll=hearthRootScroller(screen);
  if(arrivedScroll) arrivedScroll.scrollTop=hearthRootScroll.get(screen)||0;
  document.querySelectorAll('.navitem').forEach(n=>{
    const on=n.dataset.screen===screen;
    n.classList.toggle('active', on);
    // The selected tab was colour-only, so assistive tech had no way to hear it.
    if(on) n.setAttribute('aria-current','page'); else n.removeAttribute('aria-current');
  });
  hearthWriteAppTitle(screen);
  /* Arriving at Tending used to raise the soonest commitment as a large question card above
     the day, once per session. With Today holding that same commitment in its own place, with
     its own answers, the card said it twice and put the least pressing thing first. Tending
     now asks only when an answer is being given, or when a reminder names someone. */
  if(screen==='home' && typeof renderPeople==='function') renderPeople();
  if(screen==='tales'){ renderHearth(); renderTalesLibrary(); renderHearthEvening(); renderHearthPlanner(); }
  /* Plan is the calendar surface, painted into a root instead of a sheet. Mounting reads
     the month it is showing; it writes nothing, and opening Plan has never created a
     record of any kind. */
  if(screen==='plan' && window.HearthCalendarSurface && typeof window.HearthCalendarSurface.mount==='function'){
    window.HearthCalendarSurface.mount();
  }
}

/* ── Settings ──────────────────────────────────────────────────────────────────
   One presentation, over whichever destination the user is on, returning them to it with
   its scroll, its search and its selected section exactly as they left them. Every row
   inside it is the row that was on the You screen; the move added, removed and reworded
   nothing.

   It covers the bottom bar deliberately. Changing destination behind an open presentation
   is what every other modal in Hearth already refuses, and this one holds switches that
   reach iOS — a half-open Settings behind a tab is not a state worth having. */
let hearthSettingsReturnFocus=null;
function hearthSettingsBehind(){
  return [document.getElementById('appHeader'), ...document.querySelectorAll('.screen'), document.querySelector('nav.navbar')];
}
function hearthSettingsIsOpen(){
  return !!document.getElementById('hearthSettingsLayer')?.classList.contains('show');
}
function openHearthSettings(){
  const layer=document.getElementById('hearthSettingsLayer');
  if(!layer) return false;
  // Repeated or rapid activation opens one Settings, not a stack of them.
  if(layer.classList.contains('show')) return true;
  hearthSettingsReturnFocus=document.activeElement && document.activeElement!==document.body
    ? document.activeElement
    : document.getElementById('appSettingsButton');
  layer.classList.add('show');
  layer.removeAttribute('aria-hidden');
  try{ layer.inert=false; }catch(e){}
  hearthSettingsBehind().forEach(el=>{
    if(!el) return;
    el.setAttribute('aria-hidden','true');
    try{ el.inert=true; }catch(e){}
  });
  const trigger=document.getElementById('appSettingsButton');
  if(trigger) trigger.setAttribute('aria-expanded','true');
  /* Every one of these can change outside Hearth — in iOS Settings, between one launch and
     the next — so the rows that report them are re-read on open rather than trusted from
     boot. Each refresh redraws its own row when the answer comes back. This is the same
     list the You screen ran on arrival; it now runs when the presentation opens, which is
     the same moment for the same reason. */
  if(window.hearthCalendar) window.hearthCalendar.refresh().then(()=>{ if(window.applyCalendarLine) window.applyCalendarLine(); });
  window.hearthNotificationChannel&&window.hearthNotificationChannel.refresh();
  window.renderGentleToggles&&window.renderGentleToggles();
  window.renderContactAccessRow&&window.renderContactAccessRow();
  if(typeof renderGatheringSetting==='function') renderGatheringSetting();
  if(typeof renderHearthIdentity==='function') renderHearthIdentity();
  requestAnimationFrame(()=>{
    try{ document.getElementById('hearthSettingsHeading')?.focus({preventScroll:true}); }catch(e){}
  });
  return true;
}
function closeHearthSettings(){
  const layer=document.getElementById('hearthSettingsLayer');
  if(!layer || !layer.classList.contains('show')) return false;
  layer.classList.remove('show');
  layer.setAttribute('aria-hidden','true');
  try{ layer.inert=true; }catch(e){}
  hearthSettingsBehind().forEach(el=>{
    if(!el) return;
    el.removeAttribute('aria-hidden');
    try{ el.inert=false; }catch(e){}
  });
  const trigger=document.getElementById('appSettingsButton');
  if(trigger) trigger.setAttribute('aria-expanded','false');
  // Back to the control it was opened from, which is the header button on every destination.
  const focus=hearthSettingsReturnFocus||trigger;
  hearthSettingsReturnFocus=null;
  if(focus && typeof focus.focus==='function'){ try{ focus.focus({preventScroll:true}); }catch(e){} }
  return true;
}
window.openHearthSettings=openHearthSettings;
window.closeHearthSettings=closeHearthSettings;
window.hearthSettingsIsOpen=hearthSettingsIsOpen;
window.hearthCurrentRoot=hearthCurrentRoot;
window.HEARTH_ROOTS=HEARTH_ROOTS;

/* The name on the You card. Hearth is called Hearth until someone calls it something else,
   and a Hearth that was named in the first meeting and then still says "Your Hearth" here
   reads as having forgotten. Renaming lives elsewhere; this only reports what is stored. */
function renderHearthIdentity(){
  const store=window.HearthPersona;
  const name=store&&store.isNamed&&store.isNamed()?store.getName():'';
  const label=document.getElementById('profHearthName');
  if(label) label.textContent=name||'Your Hearth';
  const avatar=document.getElementById('profAvatar');
  if(avatar) avatar.textContent=(name||'Hearth').trim().charAt(0).toUpperCase()||'H';
}
window.renderHearthIdentity=renderHearthIdentity;

// Existing completion feedback can still lift a few embers through Tending's moved
// firelight. The backdrop itself remains static and does not run an ambient timer.
function spawnTendingEmber(){
  if(window.HearthMotion?.reduced || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  const field=document.getElementById('tendingEmberField'); if(!field) return;
  const e=document.createElement('span'); e.className='tending-ember';
  const size=(2+Math.random()*3).toFixed(1);
  const startX=10+Math.random()*80;                 // % across
  const drift=(Math.random()*60-30).toFixed(0);     // px sideways
  const rise=(220+Math.random()*260).toFixed(0);    // px up
  const dur=(2600+Math.random()*2200);
  e.style.width=size+'px'; e.style.height=size+'px'; e.style.left=startX+'%';
  field.appendChild(e);
  e.animate([
    {transform:'translate(0,0) scale(1)', opacity:0},
    {opacity:.9, offset:.12},
    {opacity:.9, offset:.7},
    {transform:`translate(${drift}px,-${rise}px) scale(.3)`, opacity:0}
  ], {duration:dur, easing:'ease-out'});
  setTimeout(()=>e.remove(), dur+100);
}


/* ── The follow-up question ──
   Hearth asks about one thing the user already chose to do, on Tending, where they
   already are. It previously lived on the fire, which stopped being a place anyone
   could arrive at — so it was never asked. One question, never a backlog. */
const tendingFollowUpCard=()=>document.getElementById('tendingFollowUp');
// After six weeks unanswered, an intention is released rather than asked about again.
const FOLLOWUP_LET_GO_MS = 42*86400000;
let hhFollowedUp=false;

/* What sort of thing the user said they would do.

   `fireside_commitments` gained `kind` and `dueAt` when the domain module landed, and this
   surface — its only reader — was never taught either. So every commitment was asked about
   with "How did it go?", including ones that had not happened yet: a promise to call Dad
   tomorrow was asked about today, and three of the four answers wrote records claiming
   contact had occurred. Records written before `kind` existed are follow-ups, which is
   what they are. */
function commitmentKind(c){
  const kind=String(c&&c.kind||'').trim();
  return ['promise','intention','reminder','follow_up'].includes(kind) ? kind : 'follow_up';
}

/* Whether doing the thing was contact with that person.

   `kind` says where a commitment came from; it does not say what the action is. "I told Dad
   I'd call him" and "I told Mom I'd order her flowers" are both promises, and only one of
   them is a conversation once it is done. So the action carries its own field, written when
   the commitment is created, and the rule for reading it lives in js/domain/commitment.js —
   one implementation, so the answer here and the answer the agent gets cannot diverge.
   Absent means unknown, and unknown records nothing. */
function commitmentIsContact(c){
  const domain=window.HearthCommitments;
  return !!(domain && typeof domain.completionIsInteraction==='function' && domain.completionIsInteraction(c));
}
/* Write the interaction a confirmed commitment proves, into the one occurrence store.
   The domain owns the decision and the idempotency — at most one occurrence per commitment,
   whichever surface closes it — and this only hands it the canonical store. */
function recordCommitmentInteraction(c, options){
  const domain=window.HearthCommitments;
  const occurrences=window.HearthCalendarStack?.occurrences||window.HearthCalendarSurface?.stack?.()?.occurrences||null;
  if(!domain||typeof domain.recordCompletionInteraction!=='function'||!occurrences) return null;
  return domain.recordCompletionInteraction({commitment:c, occurrences, at:c.completedAt||Date.now(), ...(options||{})});
}

/* When it is owed. Falls back to when it was made, because a follow-up recorded before
   due dates existed still has to sort somewhere sensible. */
function commitmentDueAt(c){
  const due=Number(c&&c.dueAt);
  if(Number.isFinite(due) && due>0) return due;
  const made=Number(c&&c.made);
  return Number.isFinite(made) && made>0 ? made : 0;
}

/* A commitment is worth raising once it is due, or once it is close enough that acting on
   it today is what the user would want. A promise due tomorrow is not today's business;
   a promise due in four hours is. */
const COMMITMENT_LEAD_MS = 12*3600000;
function commitmentIsRipe(c, at=Date.now()){
  if(commitmentKind(c)==='follow_up') return true;   // it already happened; asking is the point
  return commitmentDueAt(c) <= at + COMMITMENT_LEAD_MS;
}

/* What Hearth may say about each kind, and what it may offer as answers.

   Only `promise` names another person, because only a promise was made to one. Saying
   "you told Grandma you'd call" about an intention the user formed privately manufactures
   an obligation they never made, which the product forbids outright. And only a follow-up
   asks how something went, because only a follow-up is about something that has already
   happened. */
function commitmentPrompt(c){
  /* `personName` is only present when whoever wrote the commitment denormalised one. Reading
     it alone had the card asking "You told them you'd…" directly under a brief saying "You
     told Mum you'd…", about the same promise. The person is the source of truth. */
  const owner = c.personName || (PEOPLE||[]).find(x=>String(x.id)===String(c.personId))?.name || '';
  const first = owner ? String(owner).split(' ')[0] : 'them';
  const what = String(c.text||c.action||'').trim();
  const kind = commitmentKind(c);
  if(kind==='promise'){
    return {
      question: what ? `You told ${first} you’d ${what}.` : `You made ${first} a promise.`,
      sub: 'Whenever it suits. Hearth will hold it either way.',
      answers: [
        {label:'I did', action:`answerCommitment('${escapeHtml(String(c.id))}','did')`, primary:true},
        {label:'Not yet', action:`answerCommitment('${escapeHtml(String(c.id))}','not_yet')`},
        {label:'Let it go', action:`answerCommitment('${escapeHtml(String(c.id))}','let_go')`}
      ]
    };
  }
  if(kind==='intention'){
    return {
      question: what ? `You wanted to ${what}.` : `You wanted to reach out to ${first}.`,
      sub: 'Nothing is owed. This is only here because you said it mattered.',
      answers: [
        {label:'I did', action:`answerCommitment('${escapeHtml(String(c.id))}','did')`, primary:true},
        {label:'Not yet', action:`answerCommitment('${escapeHtml(String(c.id))}','not_yet')`},
        {label:'Let it go', action:`answerCommitment('${escapeHtml(String(c.id))}','let_go')`}
      ]
    };
  }
  if(kind==='reminder'){
    return {
      question: what ? `You asked me to remind you: ${what}` : `You asked to be reminded about ${first}.`,
      sub: 'That’s all this was — a reminder, not a promise.',
      answers: [
        {label:'Done', action:`answerCommitment('${escapeHtml(String(c.id))}','did')`, primary:true},
        {label:'Remind me again', action:`answerCommitment('${escapeHtml(String(c.id))}','not_yet')`},
        {label:'Let it go', action:`answerCommitment('${escapeHtml(String(c.id))}','let_go')`}
      ]
    };
  }
  /* A follow-up. Hearth already knows the user reached out, so the outcome is the open
     question — and the fourth answer exists because the first two both assume it happened.
     Without it the only way past this card is to claim an outcome for something the user
     may never have got to, which is the exact shape of the guilt Hearth exists to remove. */
  return {
    question: `How did it go with ${first}?`,
    sub: 'Choose what happened. Hearth will hold only what you tell it.',
    answers: [
      {label:'We connected', action:"answerIntention('good')", primary:true},
      {label:'I’m waiting to hear back', action:"answerIntention('waiting')"},
      {label:'It felt hard', action:"answerIntention('hard')"},
      {label:'I didn’t reach out', action:`intentionNotYet('${escapeHtml(String(c.id))}')`}
    ]
  };
}

function maybeFollowUp(preferPersonId){
  const card=tendingFollowUpCard();
  if(!card) return;
  // Never raise a follow-up while the realtime conversation is active.
  if(window.HearthAgent?.isActive?.()) return;
  /* An intention that has sat unanswered for months is no longer a question worth
     asking — coming back after a long absence to "how did it go?" about something
     from another season is the one thing Hearth must never do. It quietly lets go. */
  const stale=(COMMITMENTS||[]).filter(c=>c.status==='open' && (Date.now()-(c.made||0))>FOLLOWUP_LET_GO_MS);
  if(stale.length){
    stale.forEach(c=>{ c.status='released'; c.outcome='released_by_fire'; c.releasedAt=Date.now(); });
    saveExtras();
  }
  /* Due first, then oldest. Creation order was the only sort before, so a promise due
     tomorrow lost to a follow-up recorded last month, and `dueAt` — the field added
     precisely so "tomorrow" would survive the sentence it arrived in — changed nothing
     the user ever saw. */
  const open = (COMMITMENTS||[]).filter(c=>c.status==='open' && commitmentIsRipe(c));
  if(!open.length){ card.innerHTML=''; return; }
  // A reminder tap names its person; otherwise the soonest-due intention is asked about.
  const named = preferPersonId!=null
    ? open.find(c=>String(c.personId)===String(preferPersonId))
    : null;
  if(!named && hhFollowedUp) return;      // once per session, unless a reminder asked for one
  open.sort((a,b)=>commitmentDueAt(a)-commitmentDueAt(b) || (a.made||0)-(b.made||0));
  const c = named || open[0];
  hhFollowedUp=true;
  hhActiveIntention = c;
  const prompt = commitmentPrompt(c);
  card.innerHTML=`
    <div class="tf-card">
      <p class="tf-q">${escapeHtml(prompt.question)}</p>
      <div class="tf-sub">${escapeHtml(prompt.sub)}</div>
      <div class="tf-opts reach-outcomes">
        ${prompt.answers.map(a=>`<button type="button" class="tf-btn${a.primary?'':' ghost'}" onclick="${a.action}">${escapeHtml(a.label)}</button>`).join('')}
      </div>
    </div>`;
}

/* Answering a promise, an intention, or a reminder — none of which is about something
   that already happened.

   What "I did" writes depends on what was done. Completion is not by itself evidence that
   two people spoke: "buy Mom a birthday present" is a promise kept with nobody spoken to,
   and recording a conversation from it would put a meeting in the record that never
   occurred. But "call Dad" is contact, and closing it while writing nothing left the
   outreach clock saying Dad was reached today and the interaction history saying he was
   not — so "when did I last talk to Dad" could contradict what the user had just confirmed.

   So both follow the one field the commitment already carries. When the action was contact,
   this closes it, records one canonical occurrence, and moves the outreach clock. When it
   was not — or when Hearth was never told, which is every record written before the field
   existed — it closes and changes nothing about the relationship, because a task done for
   someone is not a moment with them. */
function answerCommitment(id, outcome){
  const c=(COMMITMENTS||[]).find(x=>String(x.id)===String(id)); if(!c) return;
  const card=tendingFollowUpCard();
  const first = c.personName ? escapeHtml(String(c.personName).split(' ')[0]) : 'them';
  if(outcome==='did'){
    c.status='closed'; c.outcome='kept'; c.completedAt=Date.now(); c.closed=c.completedAt;
    if(commitmentIsContact(c)){
      recordCommitmentInteraction(c);
      const p=PEOPLE.find(x=>String(x.id)===String(c.personId));
      if(p){ tend(p); save&&save(); }
    }
    saveExtras();
    hhActiveIntention=null;
    /* The offer is a memory, never an assumption of one. Hearth states what it recorded
       and does not decide that a kept promise was a moment worth keeping. */
    if(card){
      card.innerHTML=`
        <div class="tf-card">
          <p class="tf-q">Good. That’s off your mind.</p>
          <div class="tf-sub">Want to keep anything about it?</div>
          <div class="tf-opts">
            <button type="button" class="tf-btn" onclick="captureFromFollowUp('${escapeHtml(String(c.personId))}')">Keep a memory</button>
            <button type="button" class="tf-btn ghost" onclick="closeFollowUp()">Not now</button>
          </div>
        </div>`;
    }
    if(typeof renderPeople==='function') renderPeople();
    return;
  }
  if(outcome==='let_go'){
    c.status='released'; c.outcome='let_go'; c.releasedAt=Date.now();
    saveExtras();
    hhActiveIntention=null;
    if(card){
      card.innerHTML=`<div class="tf-card"><p class="tf-q">Let go. Nothing is owed.</p>
        <div class="tf-opts"><button type="button" class="tf-btn ghost" onclick="closeFollowUp()">Done</button></div></div>`;
    }
    if(typeof renderPeople==='function') renderPeople();
    return;
  }
  /* Not yet. The commitment stays exactly as it is — no clock reset, no outcome, no count
     against the user. It simply steps back for the session so Tending does not ask twice
     in one sitting. */
  hhActiveIntention=null;
  if(card){
    card.innerHTML=`<div class="tf-card"><p class="tf-q">That’s okay. It can wait for ${first}.</p>
      <div class="tf-sub">Hearth will keep holding it.</div>
      <div class="tf-opts"><button type="button" class="tf-btn ghost" onclick="closeFollowUp()">Done</button></div></div>`;
  }
}
window.answerCommitment=answerCommitment;
/* Entering Tending, or tapping a reminder, is what asks the question. */
function renderFollowUp(personId){
  if(personId!=null) hhFollowedUp=false;
  maybeFollowUp(personId);
}
window.renderFollowUp=renderFollowUp;

/* Asking about one specific commitment, by its own id.

   Tending lists several now, and picking by person would answer the wrong one whenever
   somebody has two things outstanding. The row the user tapped names exactly which. */
function hearthAskCommitment(commitmentId){
  const c=(COMMITMENTS||[]).find(x=>String(x.id)===String(commitmentId));
  const card=tendingFollowUpCard();
  if(!c || !card) return false;
  hhFollowedUp=true;
  hhActiveIntention=c;
  const prompt=commitmentPrompt(c);
  card.innerHTML=`
    <div class="tf-card">
      <p class="tf-q">${escapeHtml(prompt.question)}</p>
      <div class="tf-sub">${escapeHtml(prompt.sub)}</div>
      <div class="tf-opts reach-outcomes">
        ${prompt.answers.map(a=>`<button type="button" class="tf-btn${a.primary?'':' ghost'}" onclick="${a.action}">${escapeHtml(a.label)}</button>`).join('')}
      </div>
    </div>`;
  return true;
}
window.hearthAskCommitment=hearthAskCommitment;
let hhActiveIntention=null;
let pendingMemoryKind='memory';

// One-tap answer records the follow-up outcome. A Memory is created only after
// the user chooses Add a memory and approves the visible review draft.
function answerIntention(outcome){
  const c=hhActiveIntention; if(!c) return;
  if(outcome==='waiting'){
    c.status='waiting'; c.outcome='waiting_for_reply'; c.closed=Date.now(); saveExtras();
    /* Waiting to hear back means the user did reach out. Leaving the clock alone here
       had Hearth bringing that person forward days later as someone it had been a while
       with — asking again about a message still sitting unanswered. */
    const waitingFor=PEOPLE.find(x=>String(x.id)===String(c.personId));
    if(waitingFor){ tend(waitingFor); save(); }
    const card=tendingFollowUpCard();
    if(card) card.innerHTML='<div class="tf-card"><p class="tf-q">Hearth can hold the waiting.</p><div class="tf-sub">Nothing else is needed right now.</div><div class="tf-opts"><button type="button" class="tf-btn ghost" onclick="finishIntention()">Done</button></div></div>';
    return;
  }
  c.status='closed'; c.outcome=outcome; c.completedAt=Date.now(); c.closed=c.completedAt; saveExtras();
  const p=PEOPLE.find(x=>String(x.id)===String(c.personId));
  const first = c.personName ? c.personName.split(' ')[0] : 'them';
  /* "We connected" is the user saying contact happened, which is the one answer here that
     is evidence rather than inference — so it is the one that writes an occurrence, through
     the same domain path a completed call uses, and therefore at most once. "It felt hard"
     and "waiting to hear back" say something about the reaching out, not about whether the
     two of them actually spoke, so neither claims contact. */
  if(outcome==='good') recordCommitmentInteraction(c,{confirmedInteraction:true});
  if(p){
    tend(p); save();
  }
  hhCaptureTone = outcome;   // so a hard memory added later is marked gently
  captureFromFollowUp(String(c.personId));
}
let hhCaptureTone='good';
function finishIntention(){
  hhActiveIntention=null;
  closeFollowUp();
}
function closeFollowUp(){ const c=tendingFollowUpCard(); if(c) c.innerHTML=''; }

function intentionDone(id){
  const c=(COMMITMENTS||[]).find(x=>String(x.id)===String(id)); if(!c) return;
  c.status='closed'; c.outcome='kept'; c.completedAt=Date.now(); c.closed=c.completedAt;
  const p=PEOPLE.find(x=>String(x.id)===String(c.personId));
  if(p){ tend(p); save&&save(); if(typeof renderPeople==='function') renderPeople(); }
  saveExtras(); if(typeof renderHearth==='function') renderHearth();
  const first = c.personName ? escapeHtml(c.personName.split(' ')[0]) : 'them';
  const card=tendingFollowUpCard();
  // celebrate, then invite the memory — the "save it to savor" moment
  if(card){
    const pid=escapeHtml(String(c.personId));
    card.innerHTML=`
      <div class="tf-card">
        <p class="tf-q">You showed up for <b>${first}</b>.</p>
        <div class="tf-sub">Want to tell me how it went, so I can save the memory for you to savor?</div>
        <div class="tf-opts">
          <button type="button" class="tf-btn" onclick="captureFromFollowUp('${pid}')">Save the memory</button>
          <button type="button" class="tf-btn ghost" onclick="closeFollowUp()">Not now</button>
        </div>
      </div>`;
  }
}
// Bridge: from the follow-up straight into memory capture for that person
function captureFromFollowUp(personId){
  closeFollowUp();
  // resolve the active intention if there is one
  if(hhActiveIntention){ hhActiveIntention.status='closed'; if(!hhActiveIntention.outcome) hhActiveIntention.outcome='detailed'; hhActiveIntention.completedAt=Date.now(); hhActiveIntention.closed=hhActiveIntention.completedAt; saveExtras(); }
  hhActiveIntention=null;
  const pid = isNaN(personId) ? personId : Number(personId);
  const p = PEOPLE.find(x=>String(x.id)===String(pid));
  if(!p){ return; }
  openPersonId = p.id;
  pendingMemoryKind = 'reached_out';
  if(typeof openHearthReview==='function') openHearthReview('followup',p.name);
  else openAddMemory();
}
function intentionNotYet(id){
  const c=(COMMITMENTS||[]).find(x=>String(x.id)===String(id)); if(!c) return;
  c.asks=(c.asks||0)+1;
  // after a few gentle asks, the fire lets it go on its own — never nags forever
  if(c.asks>=3){ c.status='released'; c.outcome='released_by_fire'; c.releasedAt=Date.now(); }
  saveExtras();
  const card=tendingFollowUpCard();
  // First name only, as everywhere else Hearth speaks about someone.
  const who=escapeHtml(String(c.personName||'').split(' ')[0]);
  const msg = c.status==='released'
    ? `Hearth will let this one rest.`
    : `That’s okay. The intention can stay here without pressure.`;
  if(card){
    card.innerHTML=`
      <div class="tf-card">
        <p class="tf-q">${msg}</p>
        <div class="tf-opts">
          <button type="button" class="tf-btn ghost" onclick="closeFollowUp()">Let it go</button>
        </div>
      </div>`;
  }
}
function intentionLetGo(id){
  const c=(COMMITMENTS||[]).find(x=>String(x.id)===String(id)); if(!c) return;
  c.status='released'; c.outcome='let_go'; c.releasedAt=Date.now(); saveExtras();
  closeFollowUp();
}

function closeHearthEvening(){
  TALES_RITUAL_OPEN = false;
  HEARTH_REWARD_OPEN = false;
  const def=document.getElementById('talesDefault');
  const eve=document.getElementById('talesEvening');
  if(eve) eve.style.display='none';
  if(def) def.style.display='block';
  renderTalesLibrary();
  renderHearthEvening();
  setTimeout(()=>document.getElementById('screen-tales')?.querySelector('.scroll')?.scrollTo({top:0,behavior:(window.hearthScrollBehavior?window.hearthScrollBehavior():'smooth')}),30);
}

// ── Hearth Gathering: a weekly ritual encoded inside Tales ──
function loadHearthEvening(){
  try{ HEARTH_EVENING = JSON.parse(localStorage.getItem('hearth_evening')||'null'); }catch(e){ HEARTH_EVENING=null; }
  if(!HEARTH_EVENING){ HEARTH_EVENING={ day:0, time:'20:00' }; saveHearthEvening(); }
}
function saveHearthEvening(){ hearthSafeSet('hearth_evening', JSON.stringify(HEARTH_EVENING)); }
function updateHearthEveningSetting(key, value){
  if(!HEARTH_EVENING) loadHearthEvening();
  HEARTH_EVENING[key] = key==='day' ? parseInt(value,10) : value;
  saveHearthEvening();
  renderHearthEvening();
}
// The weekly day and time were only findable by entering the Gathering. They live
// in Settings as well now, on the same setting — one implementation, two doors.
function renderGatheringSetting(){
  const daySel=document.getElementById('youGatheringDay');
  const timeInput=document.getElementById('youGatheringTime');
  const nextLine=document.getElementById('youGatheringNext');
  if(!daySel && !timeInput && !nextLine) return;
  if(!HEARTH_EVENING) loadHearthEvening();
  if(daySel){
    daySel.innerHTML = HE_DAYS.map((d,i)=>`<option value="${i}" ${HEARTH_EVENING.day===i?'selected':''}>${d}</option>`).join('');
  }
  if(timeInput) timeInput.value = HEARTH_EVENING.time || '20:00';
  if(nextLine){
    const next=nextHearthEveningDate();
    nextLine.textContent = `Next Hearth Gathering: ${heDateLabel(next)} at ${displayHearthTime(HEARTH_EVENING.time)}`;
  }
}
function hearthSetGatheringDay(value){ updateHearthEveningSetting('day', value); renderGatheringSetting(); }
function hearthSetGatheringTime(value){ updateHearthEveningSetting('time', value); renderGatheringSetting(); }
function displayHearthTime(t){
  const [h,m]=(t||'20:00').split(':').map(Number);
  const suffix=h>=12?'PM':'AM';
  const hr=((h+11)%12)+1;
  return `${hr}:${String(m||0).padStart(2,'0')} ${suffix}`;
}
function nextHearthEveningDate(){
  if(!HEARTH_EVENING) loadHearthEvening();
  const now=new Date();
  const [h,m]=(HEARTH_EVENING.time||'20:00').split(':').map(Number);
  const d=new Date(now); d.setHours(h||20,m||0,0,0);
  let delta=(HEARTH_EVENING.day - d.getDay() + 7)%7;
  if(delta===0 && d<=now) delta=7;
  d.setDate(d.getDate()+delta);
  return d;
}
function heDateLabel(d){ return d.toLocaleDateString(undefined,{weekday:'long', month:'short', day:'numeric'}); }
function eventWeightFor(text){
  const lower=(text||'').toLowerCase();
  for(const w of EVENT_WEIGHTS){ if(w.words.some(x=>lower.includes(x))) return w; }
  return {label:'light', score:30};
}
function personEventSignal(p){
  const up=upcomingDateDays(p);
  let best=null;
  if(up && up.days<=21){
    const w=eventWeightFor(up.occ);
    best={label:up.occ, days:up.days, weight:w.label, weightScore:w.score, text:`${up.occ} ${up.days===0?'is today':up.days===1?'is tomorrow':'is in '+up.days+' days'}`};
  }
  const today=new Date(); today.setHours(0,0,0,0);
  (EVENTS||[]).forEach(ev=>{
    if(!(ev.people||[]).includes(p.id) || !ev.when) return;
    const d=new Date(ev.when+'T00:00:00');
    const days=Math.round((d-today)/86400000);
    if(days>=-2 && days<=21){
      const w=eventWeightFor(ev.name);
      const candidate={label:ev.name, days, weight:w.label, weightScore:w.score, text:`${ev.name} ${days<0?'just happened':days===0?'is today':days===1?'is tomorrow':'is in '+days+' days'}`};
      if(!best || (candidate.weightScore + (21-Math.abs(days))) > (best.weightScore + (21-Math.abs(best.days)))) best=candidate;
    }
  });
  return best;
}
/* ── Recall ───────────────────────────────────────────────────────────────────────
   The card that asks the user to show up for someone knew almost nothing about them:
   a first name, a keyword from an occasion, and how many days had passed. Everything
   the user had actually typed — that Ruth is recovering from knee surgery, that Dev
   keeps sending papers — sat in `details` and in their memory book, read by the profile
   sheet and by nothing else. Five very different people produced three sentences
   between them, three of them identical.

   So the card now says back what the user already told it. Nothing here interprets,
   summarises or rephrases: it quotes, which is the only honest thing Hearth can do with
   someone's own words and, as it happens, the thing that actually lands. A model could
   later choose *which* fact to lead with and phrase it more naturally; it would be
   improving this, not replacing it. See docs/AI.md — "Hearth states what it recorded
   and does not interpret what it did not see." */
function cleanRecorded(value){
  const text=String(value==null?'':value).replace(/\s+/g,' ').trim();
  return text.length>=3 ? text : '';
}
function trimRecorded(text,max){
  if(text.length<=max) return text;
  return text.slice(0,max-1).replace(/\s+\S*$/,'')+'…';
}
// Memories first: they are newer and more specific than the line typed when the person
// was added. Details are searched newest-first, since editing a person appends.
function recordedDetail(p){
  const memory=(typeof personMemories==='function' ? (personMemories(p)||[])[0] : null);
  const fromMemory=cleanRecorded(memory&&memory.text);
  if(fromMemory) return {text:fromMemory, source:'memory'};
  const details=Array.isArray(p&&p.details)?p.details:[];
  for(let i=details.length-1;i>=0;i--){
    const fromDetail=cleanRecorded(details[i]);
    if(fromDetail) return {text:fromDetail, source:'detail'};
  }
  return null;
}
/* A fragment short enough to sit inside an action that the user will later read back as
   the title of their own plan. The last sentence, because details are appended over time
   and the newest line is the one most likely to still be true. Split without lookbehind
   — older iOS WebViews do not have it. */
/* Long prose — a saved memory especially — reads badly cut at a character count, which
   leaves the user staring at half of their own sentence. Prefer a natural break. */
function firstClause(text,max){
  if(text.length<=max) return text;
  let best='';
  [', ',' and ',' but ',' so ','; ',' — '].forEach(token=>{
    const at=text.indexOf(token);
    if(at>=20 && at<=max && at>best.length) best=text.slice(0,at);
  });
  return best || trimRecorded(text,max);
}
/* `record` is passed in by callers that already have it. `recordedDetail` scans the
   memory store, and the ranking pass runs over every person in the hearth, so looking it
   up once and handing it down keeps a Contacts-sized list cheap to render. */
function recordedTopic(p, record){
  if(record===undefined) record=recordedDetail(p);
  if(!record) return '';
  const sentences=record.text.split(/[.!?]+\s+/).filter(Boolean);
  const last=(sentences[sentences.length-1]||record.text).replace(/[.!?]+$/,'').trim();
  return firstClause(last,70).trim();
}
function recallClause(record){
  const lead = record.source==='memory' ? 'You kept this' : 'You wrote this down';
  return `${lead}: “${trimRecorded(record.text,110)}”`;
}
/* The suggested activity always carries the newest sentence of the record, so the "why
   now" line quotes only when the record holds more than that. Otherwise a person whose
   note is a single sentence would read their own words twice inside three lines. */
function recallAddsContext(record, topic){
  if(!record || !topic) return false;
  return record.text.replace(/[.!?]+$/,'').trim() !== topic;
}
/* The category shapes the verb, not the worth of the person: family gets a call, a
   partner gets time set aside, work gets a note, everyone else gets a question. */
const RECALL_OPENERS = {
  family:       (first,topic)=>`Call ${first} and ask about “${topic}”`,
  special:      (first,topic)=>`Make time with ${first} and ask about “${topic}”`,
  professional: (first,topic)=>`Send ${first} a note about “${topic}”`,
  _default:     (first,topic)=>`Ask ${first} about “${topic}”`,
};
/* Where the user has recorded nothing, the fallback was one of three flat strings, and
   `IDEAS` — a per-intent table of warm, specific actions, each with the reasoning behind
   it — has sat unreferenced since it was written. docs/DECISIONS.md (2026-08-11) left its
   use as an open question; this answers the action half of it. Rotated per person so two
   people with the same intent do not read the same line. The `note` half of each entry is
   still unused — see the decision entry for that. */
function intentIdeaAction(p){
  const list=IDEAS[p&&p.intent] || IDEAS.maintain;
  if(!Array.isArray(list) || !list.length) return '';
  const idea=heReasonVariant(list, p&&p.id);
  const action=String((idea&&idea.action)||'').trim();
  return action ? action.charAt(0).toUpperCase()+action.slice(1) : '';
}
function hearthCandidateAction(p,c){
  const first=p.name.split(' ')[0];
  const label=(c.event?.label||'').toLowerCase();
  if(label.includes('birthday')) return `Send ${first} a voice note for their birthday`;
  if(label.includes('wedding')) return `Send a warm note before the wedding`;
  if(label.includes('promotion') || label.includes('new job')) return `Congratulate ${first} and ask how it feels`;
  if(label.includes('funeral') || label.includes('grief') || label.includes('death')) return `Check in gently with no pressure to respond`;
  if(label.includes('move')) return `Call and ask how the new place feels`;
  // An occasion the user named themselves, which the keyword list above cannot know.
  if(c.event?.label) return `Reach out to ${first} about ${String(c.event.label).toLowerCase()}`;
  const topic=c && c.topic!==undefined ? c.topic : recordedTopic(p);
  if(topic){
    return (RECALL_OPENERS[p.cat]||RECALL_OPENERS._default)(first,topic);
  }
  // Nothing recorded yet, so Hearth has nothing of the user's to say back. A quiet
  // thread is the one state specific enough to name on its own; otherwise the intent
  // the user chose picks the action, and the flat line is only a last resort.
  if(c.days > cadenceFor(p)) return `Reach out and ask how ${first} has really been`;
  return intentIdeaAction(p) || `Send ${first} a small, warm check-in`;
}
function connectionRecencyPhrase(days){
  /* "Nothing written down yet" described contact, but sits on the same card as "You
     wrote this down: …" whenever the user has recorded something about a person they
     have not yet reached out to — so the card flatly contradicted itself. This line is
     about moments together; what is written down is the reason's business. */
  if(!Number.isFinite(days)) return 'No moment recorded yet';
  if(days<=2) return 'Recently tended';
  if(days<=6) return 'A few days since you connected';
  if(days<=13) return 'About a week since you connected';
  if(days<=29) return 'A few weeks since you connected';
  return 'A little while since you connected';
}
/* How long someone rests after Hearth has brought them forward, and how strongly. The
   weight matches the full spread of `closeness*18` (18 to 54) on purpose: a name asked
   about last week should give way to one that has not come up at all, whoever they are.
   It is nowhere near enough to bury a date or a life event, which score in the hundreds.
   Tuned by simulation — at 21/36 a twelve-person hearth still returned to the same four
   names three weeks in four; at 28/54 everyone gets a turn inside six weeks. */
const REST_DAYS = 28;
const REST_WEIGHT = 54;
/* Someone Hearth has nothing written down for is not someone with nothing to say. This
   is what unknown history is worth — roughly a seven-week measured gap, so a person the
   user has never reached out to competes with one they have, instead of losing to
   everybody by default. */
const UNKNOWN_HISTORY_SCORE = 30;
/* One sentence per situation, shared by everyone who scored alike, taught the user
   inside of three weeks that Hearth was not really looking at anyone. These say the same
   true thing in different words, chosen by person rather than at random so a name keeps
   its own sentence from one week to the next. */
const HE_BEGIN_REASONS = [
  first => `You chose to keep ${first} close. This is a good week to begin.`,
  // Careful here: this branch means no *contact history*, which is not the same as
  // nothing recorded. The user may well have written plenty about them, and a line
  // claiming otherwise is Hearth being wrong about its own contents.
  first => `You and ${first} haven't had a moment in Hearth yet. This week is a good place for the first one.`,
  first => `${first} is here because you put them here, and nothing has been asked of you since.`,
];
const HE_THREAD_REASONS = [
  first => `It's been a little while since you last connected. Nothing is wrong — this is simply a good week to keep the thread warm.`,
  first => `${first} has been on your mind. Life has been full; the thread is still there.`,
  first => `Some weeks fill up. This one has room in it, and ${first} is an easy place to put some.`,
];
const HE_STEADY_REASONS = [
  first => `${first} is close enough to keep intentionally warm, even when nothing dramatic is happening.`,
  first => `Nothing is pressing with ${first}. That is usually the easiest kind of week to show up in.`,
  first => `No occasion and nothing to worry about — just ${first}, and a week with some room in it.`,
];
function heReasonVariant(list, personId){
  const key=String(personId==null?'':personId);
  let hash=0;
  for(let i=0;i<key.length;i++) hash=(hash*31+key.charCodeAt(i))>>>0;
  return list[hash%list.length];
}
/* Where nothing is recorded the situation carries the whole sentence. Where something
   is, it steps aside to a short clause so the user's own words are what they read. */
function heSituationLine(p, {overdue, hasHistory, brief}){
  const first=p.name.split(' ')[0];
  if(overdue) return brief ? `Some weeks fill up.` : heReasonVariant(HE_THREAD_REASONS,p.id)(first);
  if(!hasHistory) return brief ? `You and ${first} haven't had a moment in Hearth yet.` : heReasonVariant(HE_BEGIN_REASONS,p.id)(first);
  return brief ? `Nothing is pressing with ${first}.` : heReasonVariant(HE_STEADY_REASONS,p.id)(first);
}
/* `limit` of 0 or less returns the whole ranked list. The default of five is what every
   caller outside the Gathering expects — one of them renders the count as "N small ways
   to tend the week ahead", and finite attention is the point. The Gathering asks for all
   of them so it can drop the people it has already handled *before* taking its five. */
function hearthPriorityCandidates(preferredPersonId=null, limit=5){
  const ranked=PEOPLE.filter(p=>!p.archived).map(p=>{
    const ev=personEventSignal(p);
    const rawDays=daysSinceContact(p);
    const days=Number.isFinite(rawDays)?Math.round(rawDays):null;
    const close=closenessRank(p);
    const overdue=Number.isFinite(days) && days>cadenceFor(p);
    const timelyScore = ev ? Math.max(0,120-Math.max(0,ev.days)*5) : 0;
    const eventScore = ev ? ev.weightScore : 0;
    const recencyScore=Number.isFinite(days)?Math.min(days,90)*0.55:UNKNOWN_HISTORY_SCORE;
    /* Rest, not decay. Nobody loses standing here — someone Hearth has just asked about
       simply steps back so the rest of the hearth can be seen, and returns to full
       weight over four weeks. Without it the same names arrived in the same order every
       single week, which teaches the user that Hearth is not really looking. */
    const consideredDays=daysSinceConsidered(p);
    const restScore=Number.isFinite(consideredDays)
      ? -REST_WEIGHT*Math.max(0,1-(consideredDays/REST_DAYS))
      : 0;
    const score = timelyScore + eventScore + close*18 + recencyScore + (overdue?22:0) + restScore;
    const first=p.name.split(' ')[0];
    let reason;
    /* The category used to be spliced into this sentence — "Because Sofia is Mentors,
       this is a good week to tend them intentionally." Four of the five built-in labels
       are plural or phrasal nouns, so the clause read as broken English on the one card
       the whole Gathering is built around, and any category the user writes themselves
       could break it again. The label was restating something the card already shows,
       so the sentence keeps the part that is actually a reason: the event, and the week. */
    /* `p.why` used to supply this line whenever someone had history and was not overdue.
       It is canned text at every one of its four assignment sites and no screen ever
       lets the user change it, so the answer to "why her, why this week" was frequently
       the literal string "Imported from Contacts." It is gone from here entirely. */
    const hasHistory=Number.isFinite(days);
    const record=recordedDetail(p);
    const topic=recordedTopic(p,record);
    const quoteHere=recallAddsContext(record,topic);
    if(ev) reason = `${ev.text} — a good week to make a little room for ${first}.`;
    else if(quoteHere) reason = `${heSituationLine(p,{overdue,hasHistory,brief:true})} ${recallClause(record)}`;
    else reason = heSituationLine(p,{overdue,hasHistory,brief:false});
    /* The same reason in one line, for surfaces that have one. Built from the topic
       rather than the whole record so it survives a row without being cut. */
    const shortReason = ev ? ev.text
      : record ? `${record.source==='memory'?'You kept this':'You wrote this down'}: “${topic}”`
      : reason;
    /* A `chips` array used to be built here — "Timely: birthday", "Weight: meaningful",
       "Closeness: Mentors" — and rendered by nothing. Internal ranking is allowed and this
       function is the ranking; what is not allowed is showing the user its components,
       because a closeness label beside a person's name is a score with a friendlier font.
       Hearth surfaces the reason (`reason`, `shortReason`) and never the arithmetic. */
    return {p, event:ev, days, score, reason, shortReason, consideredAt:p.lastConsidered||0, suggested:hearthCandidateAction(p,{event:ev,days,topic})};
  /* Ties used to fall back on the order people happened to be added in, which for a new
     hearth — where everyone scores on closeness alone — meant a fixed running order that
     never changed. Whoever has waited longest for a turn goes first, then by name so the
     result is the same on every render rather than depending on the sort's internals. */
  }).sort((a,b)=>
    (b.score-a.score)
    || (a.consideredAt-b.consideredAt)
    || String(a.p.name||'').localeCompare(String(b.p.name||''))
  );
  // The first guided Gathering delivers the person onboarding just promised,
  // even if a subsequent Contacts import created several stronger candidates.
  const preferredIndex=preferredPersonId===null||preferredPersonId===undefined
    ? -1
    : ranked.findIndex(candidate=>String(candidate.p.id)===String(preferredPersonId));
  if(preferredIndex>0) ranked.unshift(ranked.splice(preferredIndex,1)[0]);
  return limit>0 ? ranked.slice(0,limit) : ranked;
}
function lastWeekReflectionItems(){
  const weekAgo=Date.now()-7*86400000;
  let items=[];
  const canonical=window.HearthMemories?.all?.();
  if(canonical){
    canonical.forEach(m=>{
      if((m.ts||0)<weekAgo) return;
      const p=(m.personIds||[]).map(id=>PEOPLE.find(person=>String(person.id)===String(id))).find(Boolean);
      const title=m.scope==='group' ? 'A Group Memory was kept' : p ? `${p.name.split(' ')[0]}'s book grew` : 'Told to the Hearth';
      items.push({kind:'memory',ts:m.ts,title,body:m.text||'A memory was saved.'});
    });
  } else {
    PEOPLE.forEach(p=>{
      personMemories(p).forEach(m=>{ if((m.ts||0)>=weekAgo) items.push({kind:'memory', ts:m.ts, title:`${p.name.split(' ')[0]}'s book grew`, body:m.text||'A memory was saved.'}); });
    });
    (STORIES||[]).forEach(s=>{ const ts=s.ts || (s.date ? new Date(s.date+'T00:00:00').getTime() : Date.now()); if(ts>=weekAgo) items.push({kind:'story', ts, title:'Told to the Hearth', body:s.text||'A story was saved to the Hearth.'}); });
  }
  (COMMITMENTS||[]).forEach(c=>{ const ts=c.closed||c.made||0; if(ts>=weekAgo && c.status==='closed') items.push({kind:'tended', ts, title:`Followed up with ${c.personName}`, body:c.outcome==='not'?'This stayed open without shame.':`You set out to ${c.text || 'reach out'} — and came back to tell the Hearth.`}); });
  (EVENTS||[]).forEach(ev=>{ const ts=ev.ts||0; if(ts>=weekAgo) items.push({kind:'event', ts, title:ev.name||'A planned moment', body:`${(ev.people||[]).map(id=>PEOPLE.find(p=>p.id===id)?.name.split(' ')[0]).filter(Boolean).join(', ') || 'People you care about'} were part of this chapter.`}); });
  items.sort((a,b)=>b.ts-a.ts);
  return items.slice(0,4);
}
/* Counted in calendar days, not elapsed hours. Math.ceil on the raw difference called
   tomorrow evening "in 2 days" for the whole 24–48h window — so an 8pm Sunday gathering
   set on Saturday evening was announced as two days away when it was the next night. */
function daysUntilHearthEveningLabel(next){
  const diff=next-Date.now();
  const hours=Math.max(0,Math.round(diff/36e5));
  const midnight=d=>new Date(d).setHours(0,0,0,0);
  const days=Math.round((midnight(next)-midnight(Date.now()))/86400000);
  if(hours<=1) return 'Hearth Gathering is now';
  if(days<=0) return 'Hearth Gathering tonight';
  if(hours<12) return `Hearth Gathering in ${hours} hours`;
  if(days===1) return 'Hearth Gathering tomorrow';
  return `Hearth Gathering in ${days} days`;
}
/* Who the past week actually involved, by name. Names, not counts: "three memories
   saved" is a score, and a score invites the user to judge whether it was enough.
   "You wrote down what happened with Ali" is the same week, told as something they did. */
function lastWeekPeopleTouched(){
  const weekAgo=Date.now()-7*86400000;
  const names=[];
  const add=name=>{
    const first=String(name||'').trim().split(' ')[0];
    if(first && !names.includes(first)) names.push(first);
  };
  (PEOPLE||[]).forEach(p=>{
    try{
      if(typeof personMemories==='function' && personMemories(p).some(m=>(m.ts||0)>=weekAgo)) add(p.name);
    }catch(e){}
  });
  (COMMITMENTS||[]).forEach(c=>{
    if(c && c.status==='closed' && (c.closed||0)>=weekAgo) add(c.personName);
  });
  return names;
}
function nameSentenceList(names){
  if(names.length===1) return names[0];
  if(names.length===2) return `${names[0]} and ${names[1]}`;
  if(names.length===3) return `${names[0]}, ${names[1]}, and ${names[2]}`;
  return `${names[0]}, ${names[1]}, and a few others`;
}
function renderHearthLookBack(el, meta){
  const items=lastWeekReflectionItems();
  const lead = items[0];
  const names = lastWeekPeopleTouched();
  const sections=[];
  /* Three states, and the first-week one matters most: a new user reaches this stage
     with nothing behind them, and an empty review would read as a failed start rather
     than a beginning. */
  const heading = names.length
    ? `You showed up for ${nameSentenceList(names)}.`
    : lead
      ? 'You kept a few things from this week.'
      : 'This is your first Gathering, so there is nothing behind you yet.';
  const body = names.length
    ? 'Those moments are held now — the small details that usually slip away between one week and the next.'
    : lead
      ? 'What you told Hearth this week is kept, and it is what makes the weeks ahead easier to carry.'
      : 'Next week this is where your weeks come back to you: what you did, and who it was for.';
  sections.push(`<section class="wrapped-panel ui">
    <div class="wrapped-kicker">Looking back</div>
    <h3>${escapeHtml(heading)}</h3>
    <p>${escapeHtml(body)}</p>
  </section>`);

  const cards = items.slice(0,5).map((it,i)=>{
    const type = it.kind==='memory'?'Memory kept':it.kind==='story'?'Told to Hearth':it.kind==='tended'?'Promise carried':'Event noticed';
    // Each footer says what the moment did, not what it counted toward.
    const foot = it.kind==='memory' ? 'They will not have to remind you of this.' : it.kind==='story' ? 'Hearth is holding this so you do not have to.' : it.kind==='tended' ? 'You said you would, and you did.' : 'This is part of your week now.';
    return `<div class="wrapped-highlight">
      <div class="wrapped-highlight-top"><span class="wrapped-highlight-dot"></span>${escapeHtml(type)}</div>
      <div class="wrapped-highlight-title">${escapeHtml(it.title)}</div>
      <div class="wrapped-highlight-body">${escapeHtml(shortText(it.body,190))}</div>
      <div class="wrapped-highlight-foot">${escapeHtml(foot)}</div>
    </div>`;
  }).join('');
  sections.push(`<div class="wrapped-highlight-grid">${cards || `<div class="wrapped-highlight"><div class="wrapped-highlight-top"><span class="wrapped-highlight-dot"></span>A quiet week</div><div class="wrapped-highlight-title">Nothing needed to happen, and nothing did.</div><div class="wrapped-highlight-body">Quiet weeks are part of every real friendship. The week ahead is still yours to shape.</div><div class="wrapped-highlight-foot">Nothing here is owed to anyone.</div></div>`}</div>`);
  el.innerHTML=sections.join('');
}
function renderHearthReward(){
  const el=document.getElementById('hearthEveningReward');
  if(!el) return;
  const plans=activePlans();
  if(!HEARTH_REWARD_OPEN || !plans.length){ el.innerHTML=''; return; }
  const names=plans.map(pl=>PEOPLE.find(p=>p.id===pl.personId)?.name.split(' ')[0]).filter(Boolean).slice(0,4);
  el.innerHTML=`<div class="he-reward ui">
    <div class="he-reward-mark"></div>
    <div class="he-reward-title">This will matter.</div>
    <div class="he-reward-copy">You gave the coming week a shape of care${names.length?` — especially for <b>${escapeHtml(names.join(', '))}</b>`:''}. Small, specific attention can change the way someone experiences their week.</div>
  </div>`;
}

/* Quota-safe localStorage write: surfaces failures instead of losing data silently. */
function hearthSafeSet(key, value){
  try{ localStorage.setItem(key, value); hearthQuotaWarned=false; return true; }
  catch(e){
    const isQuota = e && (e.name==='QuotaExceededError' || e.name==='NS_ERROR_DOM_QUOTA_REACHED' || e.code===22);
    if(!hearthQuotaWarned && typeof showToast==='function'){
      hearthQuotaWarned=true;
      showToast(isQuota
        ? '<b>Hearth is out of room on this device.</b><br>Remove a photo or memory so new ones can be saved.'
        : '<b>Hearth couldn\u2019t save just now.</b><br>Your latest change may not persist.');
    }
    return false;
  }
}
/* Shared photo compressor: caps dimensions and re-encodes so localStorage stays healthy. */
function hearthCompressPhoto(file, maxDim, quality, cb){
  const reader=new FileReader();
  reader.onload=ev=>{
    const img=new Image();
    img.onload=()=>{
      const scale=Math.min(1, maxDim/Math.max(img.width, img.height));
      const w=Math.round(img.width*scale), h=Math.round(img.height*scale);
      const canvas=document.createElement('canvas');
      canvas.width=w; canvas.height=h;
      canvas.getContext('2d').drawImage(img,0,0,w,h);
      cb(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror=()=>cb(null);
    img.src=ev.target.result;
  };
  reader.onerror=()=>cb(null);
  reader.readAsDataURL(file);
}

function downscalePhoto(file, cb){
  const reader=new FileReader();
  reader.onload=ev=>{
    const img=new Image();
    img.onload=()=>{
      const size=256, canvas=document.createElement('canvas');
      canvas.width=size; canvas.height=size;
      const ctx=canvas.getContext('2d');
      const scale=Math.max(size/img.width, size/img.height);
      const w=img.width*scale, h=img.height*scale;
      ctx.drawImage(img,(size-w)/2,(size-h)/2,w,h);
      cb(canvas.toDataURL('image/jpeg',0.82));
    };
    img.src=ev.target.result;
  };
  reader.readAsDataURL(file);
}

/* A photo that arrived as a data URL, cut down to the avatar Hearth actually draws.

   Contacts hands back the full-size image — routinely a megabyte or more, and permitted
   up to eight — while a person record is kept in localStorage, which holds a few
   megabytes for everything Hearth keeps. Nothing in the app draws `photo` larger than a
   thumbnail, so the 256px cover the photo picker already produces is all the fidelity
   there is to keep. Same recipe as downscalePhoto(), from a data URL rather than a File,
   and it answers '' rather than throwing: a person without a photo is a person, and
   Hearth draws their initial instead. */
function hearthAvatarFromDataURL(dataUrl){
  return new Promise(resolve=>{
    const source=hearthSafeMediaURL(dataUrl);
    if(!source) return resolve('');
    const img=new Image();
    img.onload=()=>{
      if(!img.width||!img.height) return resolve('');
      try{
        const size=256, canvas=document.createElement('canvas');
        canvas.width=size; canvas.height=size;
        const ctx=canvas.getContext('2d');
        const scale=Math.max(size/img.width, size/img.height);
        const w=img.width*scale, h=img.height*scale;
        ctx.drawImage(img,(size-w)/2,(size-h)/2,w,h);
        resolve(hearthSafeMediaURL(canvas.toDataURL('image/jpeg',0.82)));
      }catch(e){ resolve(''); }
    };
    img.onerror=()=>resolve('');
    img.src=source;
  });
}

function handlePhoto(e){
  const file = e.target.files && e.target.files[0];
  if(!file || openPersonId==null) return;
  downscalePhoto(file, dataUrl=>{
    const p=PEOPLE.find(x=>x.id===openPersonId);
    if(p){ p.photo=dataUrl; save(); openPerson(openPersonId); renderPeople(); showToast(`Lovely — added a photo of <b>${p.name}</b>.`); }
  });
  e.target.value='';
}

// Form photo picking — the shared add-person capture form's photo circle.
// personFormPhoto/personFormOnChange are declared with the rest of that form's
// module state, further down (see renderPersonCaptureForm).
function pickFormPhoto(){
  document.getElementById('formPhotoInput').click();
}
function handleFormPhoto(e){
  const file=e.target.files && e.target.files[0];
  if(!file) return;
  downscalePhoto(file, dataUrl=>{
    personFormPhoto=dataUrl;
    const el=document.getElementById('personFormPhotoPick');
    if(el){ el.style.backgroundImage=`url('${dataUrl}')`; el.classList.add('has-photo'); }
    if(typeof personFormOnChange==='function') personFormOnChange();
  });
  e.target.value='';
}


// ── The Memory Book: the history of caring for a person ──
function formatBookDate(ts, withYear=false){
  if(!ts) return 'Saved memory';
  const d=new Date(ts);
  return d.toLocaleDateString(undefined, withYear?{month:'short',day:'numeric',year:'numeric'}:{month:'short',day:'numeric'});
}
/* `daysLabel` stood here, returning "5 days ago". Nothing called it, and docs/COPY.md
   already records one incident of dead elapsed-time copy being mistaken for live copy.
   Elapsed time is an input to what Hearth surfaces and never an output to the user;
   `softRecencyPhrase` and `connectionRecencyPhrase` are the two functions allowed to turn
   a duration into something a person reads. */
function bookStateFor(p){
  const days=daysSinceContact(p);
  /* "New to Hearth" was shown to anybody with no recorded contact — including somebody with
     memories kept, things Hearth had been told, a promise open and a plan three days out.
     A page full of a person is not a page about a stranger, and the chip is the first thing
     read on it. With nothing recorded either way there is nothing to say, and saying nothing
     is the honest answer; the chip is only "new" when the page really is. */
  if(!Number.isFinite(days)) return {label: hearthPersonIsUnknown(p) ? 'New to Hearth' : '', cls:''};
  if(days<=3) return {label:'Recently tended', cls:'recent'};
  if(days<21) return {label:'Warm thread', cls:''};
  return {label:'Quiet lately', cls:''};
}
/* Does Hearth actually hold anything about this person? Memories, things it was told,
   details or dates the user typed, and promises still open — the same four sources the page
   itself renders, so the chip cannot disagree with what is underneath it. */
function hearthPersonIsUnknown(p){
  if(!p) return true;
  try{
    if((p.details||[]).length || (p.dates||[]).length) return false;
    if(typeof personMemories==='function' && personMemories(p).length) return false;
    if(typeof hearthPersonContextNotes==='function' && hearthPersonContextNotes(p.id).length) return false;
    if((COMMITMENTS||[]).some(c=>c && c.status==='open' && String(c.personId)===String(p.id))) return false;
  }catch(e){ return false; }
  return true;
}
function relationBookName(p){ return `${p.name.split(' ')[0]}’s book`; }
function sharedChaptersFor(p,m){
  const chapters=[];
  if(Array.isArray(m.attachedTo)) chapters.push(...m.attachedTo);
  if(m.sharedWith) chapters.push(...[].concat(m.sharedWith));
  if(p.cat==='family' && (m.kind==='shared' || /dinner|photo|family|thanksgiving|christmas|birthday/i.test(m.text||''))) chapters.push('Family chapter');
  if(m.kind==='event') chapters.push('Event chapter');
  return [...new Set(chapters.filter(Boolean))];
}
// A name whose longest single word can't fit the cover at display size gets a smaller
// one, so it wraps between words instead of breaking through the middle of one.
function longestWordLen(name){
  return String(name||'').split(/[\s]+/).reduce((n,w)=>Math.max(n,w.length),0);
}
/* What this card may say, under the heading "Hearth noticed".

   It used to read a few regexes over the memory text and report the result as a pattern
   in the relationship: the word "talked" anywhere in a memory produced "Calls seem to
   create the richest memories with Ruth", and the fallback told everyone that small
   moments matter more to them than grand gestures. Neither was ever observed. A keyword
   is not an observation, and docs/AI.md is explicit that Hearth does not pretend to
   understand a relationship better than the person in it — least of all in a confident
   sentence printed above their own words.

   So this now says only what Hearth can actually see: how much is here, and when. The
   user supplies the meaning; Hearth is keeping the record. */
function bookInsight(p, mems){
  const first=p.name.split(' ')[0];
  if(mems.length>=2){
    const newest=mems.reduce((a,m)=>Math.max(a,Number(m.ts||m.createdAt)||0),0);
    const when=newest?formatBookDate(newest, new Date(newest).getFullYear()!==new Date().getFullYear()):'';
    return `${mems.length} moments with ${first} are kept here${when?`, the most recent from ${when}`:''}. Nothing in this book is shared.`;
  }
  // The caller escapes this whole string, so escaping the detail here too turned an
  // ampersand in a person's own note into "&amp;" on screen.
  if(p.details && p.details.length) return `You told Hearth: ${p.details[0]}. It'll be here when you need it.`;
  return `Whatever you keep about ${first} lands here, in the order it happened.`;
}
/* How much of what Hearth was told the cover shows before it defers to "See all".

   Four rows total, of which at most three are things Hearth was told. The cap is the
   design, not a performance concern: a person's page that opens with fourteen stored
   facts is a database report, and the product's own standard is that the interface should
   help the user notice people, not software. The whole record is one tap away. */
const COVER_CONTEXT_LIMIT = 3;
const COVER_REMEMBER_ROWS = 4;

/* What Hearth has been told about one person, newest first.

   `current()` inside the store has already dropped corrected claims and observations that
   have aged out, so this is the honest present tense and nothing else. Returns an empty
   array in any build where the store did not load, because a person page that throws is
   worse than a person page missing a section. */
function hearthPersonContextNotes(personId){
  if(personId===null||personId===undefined) return [];
  try{
    const notes=window.HearthLifeContext?.forPerson?.(personId);
    if(!Array.isArray(notes)) return [];
    return notes.slice().sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0));
  }catch(e){ return []; }
}

function renderBookCover(p, mems){
  const cover=document.getElementById('personBookCover'); if(!cover) return;
  const cc=catColors(p); cover.style.setProperty('--book-accent', cc.solid);
  const state=bookStateFor(p);
  cover.classList.toggle('recent', state.cls==='recent');
  const first=p.name.split(' ')[0];
  const intent = INTENTS[p.intent] || {name:'Keep close', color:cc.solid};
  const latest=mems[0];
  const up=upcomingDate(p);
  const photoStyle = p.photo ? `style="background-image:url('${p.photo}');background-size:cover;background-position:center"` : '';
  const avatarText = p.photo ? '' : initials(p.name);

  /* What Hearth remembers.

     This section used to lead with "Why they're here" — a sentence Hearth wrote about
     itself — and then two typed details, and it never once showed what Hearth had
     actually been told. Life context was rendered into `#details`, which has carried
     `display:none` since the first commit, so every fact, preference and life event kept
     from conversation went into a canonical store and reached no surface at all. Three
     documents said otherwise. The user could not see what Hearth believed, which meant
     they could not correct it either.

     The order here is the order that matters to a person standing in front of it: what is
     about to happen, then what Hearth has been told lately, then what the user typed. The
     generic presence line survives only as the last resort when there is nothing real to
     say — a page that opens with Hearth describing its own filing is a page that has
     nothing on it.

     Capped, and honest about the cap. "See all" is the whole record, and it is where
     correcting anything happens. */
  const rememberRows=[];
  if(up){
    rememberRows.push(`<div class="cover-memory-row"><span class="dot"></span><span><b>${escapeHtml(up.occ)}</b><br>${escapeHtml(up.label)} — a thoughtful note or call may land beautifully.</span></div>`);
  }
  const spokenNotes = hearthPersonContextNotes(p.id);
  spokenNotes.slice(0, COVER_CONTEXT_LIMIT).forEach(note=>{
    rememberRows.push(`<div class="cover-memory-row is-told"><span class="dot"></span><span>${escapeHtml(note.text)}<span class="cover-told-source">you told Hearth</span></span></div>`);
  });
  (p.details||[]).slice(0,2).forEach(d=>{
    rememberRows.push(`<div class="cover-memory-row"><span class="dot"></span><span><b>Remember</b><br>${escapeHtml(d)}</span></div>`);
  });
  /* The upcoming-date row above is derived from this same list, so showing both
     printed "Birthday" twice — once as "in 13 days", once as "Aug 14" — with no way
     to tell which one was the saved fact. */
  (p.dates||[]).filter(dt=>!(up && String(dt.occ||'').toLowerCase()===String(up.occ||'').toLowerCase())).slice(0,1).forEach(dt=>{
    rememberRows.push(`<div class="cover-memory-row"><span class="dot"></span><span><b>${escapeHtml(dt.occ)}</b><br>${escapeHtml(formatDate(dt.when))}</span></div>`);
  });
  if(!rememberRows.length){
    rememberRows.push(`<div class="cover-memory-row"><span class="dot"></span><span><b>Still learning</b><br>Add a small detail Hearth should remember about ${escapeHtml(first)}, or just tell Hearth about them.</span></div>`);
  }
  /* Offered whenever there is more than the cover is showing, and always once Hearth has
     been told anything — because the only path to correcting a note is through it. */
  const heldCount = spokenNotes.length + (p.details||[]).length + (p.dates||[]).length;
  const showSeeAll = spokenNotes.length > 0 || heldCount > rememberRows.length;

  /* When there is no latest page there is nothing to show, and the book below already
     says so once. Three separate "nothing here yet" messages on one sheet made an empty
     profile feel like a reproach rather than a beginning. */
  const latestBlock = latest
    ? `<div class="cover-latest"><span>Latest page</span>“${escapeHtml(shortText(latest.text||'You showed up.',138))}”</div>`
    : '';

  cover.innerHTML=`
    <!-- The name gets the whole row. Sharing it with Edit left "Jayla Anderson" about
         140pt to live in, which broke it across a hyphen — the one piece of text on this
         screen that should never be broken. Edit moved down beside the state pill. -->
    <div class="cover-top">
      <button class="cover-avatar" ${photoStyle} onclick="document.getElementById('photoInput').click()" aria-label="Change photo for ${escapeHtml(p.name)}">${avatarText}</button>
      <div class="cover-who">
        <div class="cover-name${longestWordLen(p.name)>10?' long':''}">${escapeHtml(p.name)}</div>
        <div class="cover-meta">${escapeHtml(p.meta||'Someone important')} · <span style="color:${intent.color}">${escapeHtml(intent.name)}</span></div>
      </div>
    </div>

    <div class="cover-statusrow">
      ${state.label?`<div class="cover-state ${state.cls}">${state.label}</div>`:'<span></span>'}
      <button class="mb-add" onclick="openEditPerson(openPersonId)" aria-label="Edit ${escapeHtml(p.name)}">Edit</button>
    </div>

    <div class="cover-subtitle">What Hearth is holding for you about ${escapeHtml(first)}.</div>

    <!-- One action. "Save memory" opened a blank memory sheet from a profile that has no
         memory to attach it to yet; keeping a moment belongs to Tales, which "Open full
         book" below already reaches. -->
    <div class="cover-actions">
      <button class="cover-action primary" onclick="openShowUpSheet(openPersonId)">Show up</button>
    </div>

    <div class="cover-section">
      <div class="cover-label">What Hearth remembers</div>
      <div class="cover-remember">${rememberRows.slice(0,COVER_REMEMBER_ROWS).join('')}</div>
      ${showSeeAll ? `<button type="button" class="cover-seeall" onclick="openPersonContext(openPersonId)">See all</button>` : ''}
      <div class="cover-adds">
        <button class="cover-add" onclick="openAddDetail('note')">+ Detail</button>
        <button class="cover-add" onclick="openAddDetail('date')">+ Date</button>
      </div>
    </div>

    ${latestBlock}`;
}

/* The line under a memory, headed "What this records".

   Three of these branches used to be decided by a regex over the user's own words, and
   then stated as fact. "dinner" anywhere in a memory produced "You helped Ruth feel
   included in a moment they might have missed"; "talked" produced "You created space for
   a real conversation." A memory that read "they cried a little and then apologised for
   crying" fell through to a line congratulating the user on an act of care becoming
   visible. Printed under every entry, the guesses also became the loudest repeated text
   in the book — the app narrating the user's life back at them in a voice more certain
   than it had any right to be.

   What remains is only what Hearth actually recorded: that a plan happened, that this
   came from a shared event, that it was spoken aloud. Everything else returns '' and the
   line is not drawn, which leaves the memory to say what it says. */
function careFrameFor(m,p){
  const first=p.name.split(' ')[0];
  if(m.source==='completed_plan') return `Hearth kept the fact of this time with ${first}.`;
  if(m.kind==='event') return `Saved from a moment you shared with ${first}.`;
  if(m.source==='voice') return `You said this aloud, and Hearth kept it in your words.`;
  return '';
}

function renderMemoryBook(p){
  const el = document.getElementById('memoryBook');
  if(!el) return;
  const mems = personMemories(p).slice()
    .filter(m=> m.tone!=='hard' || m.detailed)
    .sort((a,b)=>(b.ts||0)-(a.ts||0))
    .slice(0,2); // My Folks previews context; the complete archive lives in Tales.
  renderBookCover(p, mems);
  const insight=document.getElementById('memoryInsight');
  // "Hearth noticed" belonged to a card that claimed to have spotted a pattern. What the
  // card says now is a plain description of the book, so the heading says that instead.
  if(insight) insight.innerHTML = `<b>This book</b><br>${escapeHtml(bookInsight(p, mems))}`;
  const first = p.name.split(' ')[0];
  if(!mems.length){
    el.innerHTML = `<div class="mb-empty"><b>This book is waiting for its first page.</b>The next time you show up for ${escapeHtml(first)}, Hearth can keep a sentence, a photo, or a voice note here.</div>`;
    return;
  }
  const nowYear=new Date().getFullYear();
  let currentChapter='';
  el.innerHTML = mems.map(m=>{
    const d=new Date(m.ts||Date.now());
    const year=d.getFullYear();
    const chapter= year===nowYear ? 'This year' : String(year);
    const chapterHtml = chapter!==currentChapter ? (currentChapter=chapter, `<div class="mb-chapter">${chapter}</div>`) : '';
    const tag = m.kind==='reached_out' ? `<span class="mb-entry-tag">Showed up</span>` : (m.kind==='event'?`<span class="mb-entry-tag">Shared moment</span>`:'');
    const media=hearthSafeMediaURL(m.photo,{allowVideo:true});
    const photo = media ? `<div class="mb-entry-photo">${String(media).startsWith('data:video') ? `<video src="${media}" controls playsinline style="width:100%;display:block"></video>` : `<img src="${media}" alt="">`}</div>` : '';
    const voiceClass = m.source==='voice' ? ' voice' : '';
    const tender = m.tone==='hard' ? ' tender' : '';
    const chapters=sharedChaptersFor(p,m);
    const chips = chapters.length ? `<div class="mb-attached">${chapters.map(c=>`<span class="mb-chip shared">Also in ${escapeHtml(c)}</span>`).join('')}</div>` : '';
    return `${chapterHtml}<div class="mb-entry${voiceClass}${tender}">
      <div class="mb-entry-head"><div class="mb-entry-date">${escapeHtml(formatBookDate(m.ts, year!==nowYear))}</div>${tag}</div>
      <div class="mb-entry-body">${escapeHtml(m.text||'You showed up.')}</div>
      ${(frame=>frame?`<div class="mb-care-line"><b>What this records</b><br>${escapeHtml(frame)}</div>`:'')(careFrameFor(m,p))}
      ${photo}${chips}
    </div>`;
  }).join('');
}
function escapeHtml(s){ return String(s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

// Add a memory to a person (used by capture flow + the fire)
function addMemory(personId, {text, photo, mediaType='', source='text', kind='memory', tone='good', detailed=false, attachedTo=null}={}){
  const p = PEOPLE.find(x=>x.id===personId); if(!p) return;
  if(!p.memories) p.memories = [];
  const autoAttach = attachedTo || (p.cat==='family' && /family|dinner|photo|birthday|thanksgiving|christmas/i.test(text||'') ? ['Family chapter'] : []);
  const now=Date.now();
  const memory={ id:'m'+now+'_'+Math.random().toString(36).slice(2,7), ts:now, text:String(text||''), photo:hearthSafeMediaURL(photo,{allowVideo:true})||null, mediaType:mediaType||'', source, kind, tone, detailed, attachedTo:autoAttach };
  p.memories.unshift(memory);
  save();
  return memory;
}
// Featured "Do you remember" must NEVER surface a hard/tender memory unprompted.
function isResurfaceable(m){ return m.tone!=='hard'; }

// Add a photo to a person's memory book. Narrative reporting stays in the Hearth flow.
let memoryPhotoData = null;
let memoryMediaType = '';
function openAddMemory(){
  if(!openPersonId) return;
  const p = PEOPLE.find(x=>x.id===openPersonId); if(!p) return;
  document.getElementById('memoryFor').textContent = `${p.name.split(' ')[0]}'s`;
  const attachLine=document.getElementById('memoryAttachLine');
  if(attachLine){
    const chapter = p.cat==='family' ? 'Family chapter' : (CATEGORIES[p.cat] ? CATEGORIES[p.cat]+' chapter' : 'Personal chapter');
    attachLine.innerHTML = `<span class="mb-chip">Saved to ${escapeHtml(p.name.split(' ')[0])}'s book</span><span class="mb-chip shared">Can also live in ${escapeHtml(chapter)}</span>`;
  }
  document.getElementById('memoryPhotoLabel').textContent='Add a photo';
  const input=document.getElementById('memoryPhotoInput');
  if(input) input.value='';
  document.getElementById('memoryPhotoPreview').style.display='none';
  document.getElementById('memoryPhotoPreview').innerHTML='';
  memoryPhotoData=null;
  memoryMediaType='';
  const textField=document.getElementById('memoryText');
  if(textField) textField.value='';
  document.getElementById('memorySave').disabled=true;
  document.getElementById('overlay').classList.add('show');
  document.getElementById('memorySheet').classList.add('show');
}
function checkMemory(){
  const text=document.getElementById('memoryText')?.value.trim();
  document.getElementById('memorySave').disabled = !memoryPhotoData && !text;
}
function attachMemoryPhoto(e){
  const file=e.target.files[0]; if(!file) return;
  if((file.type||'').startsWith('video')){
    showToast('Videos are too large to keep on this device for now \u2014 photos only in this version.');
    e.target.value='';
    return;
  }
  hearthCompressPhoto(file, 1024, 0.8, dataUrl=>{
    if(!dataUrl){ showToast('That photo couldn\u2019t be read \u2014 try a different one.'); return; }
    memoryPhotoData=hearthSafeMediaURL(dataUrl);
    if(!memoryPhotoData){showToast('That photo couldn’t be read — try a different one.');return;}
    memoryMediaType='image/jpeg';
    const prev=document.getElementById('memoryPhotoPreview');
    prev.style.display='block';
    prev.innerHTML = `<img src="${memoryPhotoData}" alt="">`;
    document.getElementById('memoryPhotoLabel').textContent='Photo added';
    checkMemory();
  });
}
function saveMemory(){
  const typedText=document.getElementById('memoryText')?.value.trim()||'';
  if(!openPersonId || (!memoryPhotoData && !typedText)) return;
  const personForMemory = PEOPLE.find(x=>x.id===openPersonId);
  const attachedTo = personForMemory && personForMemory.cat==='family' ? ['Family chapter'] : [];
  addMemory(openPersonId, { text:typedText||'Photo saved.', photo:memoryPhotoData, mediaType:memoryMediaType, source:memoryPhotoData?'media':'text', kind:'memory', tone:'good', detailed:false, attachedTo });
  pendingMemoryKind='memory'; hhCaptureTone='good';   // reset after use
  memoryPhotoData=null;
  memoryMediaType='';
  const textField=document.getElementById('memoryText');
  if(textField) textField.value='';
  document.getElementById('memorySheet').classList.remove('show');
  const p=PEOPLE.find(x=>x.id===openPersonId);
  const personSheetOpen = document.getElementById('sheet').classList.contains('show');
  if(personSheetOpen){
    document.getElementById('overlay').classList.add('show');
    if(p) renderMemoryBook(p);
  } else {
    document.getElementById('overlay').classList.remove('show');
  }
  showToast(`Saved to <b>${p?p.name.split(' ')[0]:'their'}</b>'s memory book.`);
}

function openPerson(id){
  const p = PEOPLE.find(x=>x.id===id); if(!p) return;
  openPersonId = id;

  /* The cover is the header. There used to be a second, hidden one written here on every
     open — name, meta, avatar, ring, initials — plus a hidden "Your goal with X" and a
     hidden details list. All five are gone; see the comment where they used to live in
     index.html. What Hearth was told is now rendered by `renderBookCover` and, in full,
     by `openPersonContext`. */

  // Memory book — the history of caring
  const mbNameEl = document.getElementById('mbName');
  if(mbNameEl) mbNameEl.textContent = p.name.split(' ')[0];
  renderMemoryBook(p);

  // Upcoming-date banner (within 14 days)
  const banner = document.getElementById('dateBanner');
  banner.innerHTML='';
  const up = upcomingDate(p);
  if(up){
    banner.innerHTML = `<div class="date-banner"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" style="vertical-align:-1px;margin-right:3px"><path d="M12 3 q2 2 0 4 q-2 -1.5 0 -4Z" fill="#e8a23a"/><rect x="5" y="11" width="14" height="8" rx="2" fill="none" stroke="#e0a52e" stroke-width="1.6"/><path d="M5 14.5 h14" stroke="#e0a52e" stroke-width="1.6"/><path d="M12 7 v4" stroke="#e0a52e" stroke-width="1.6"/></svg><span><b>${escapeHtml(up.occ)}</b> is ${escapeHtml(up.label)}. A thoughtful note or call would land beautifully — want to plan it?</span></div>`;
  }

  document.getElementById('overlay').classList.add('show');
  document.getElementById('sheet').classList.add('show');
}

/* ── Edit a person's profile: name, category, and details/dates in place ── */
let editPersonId = null;
let selectedEditCat = null;
function openEditPerson(id){
  const p = PEOPLE.find(x=>x.id===id); if(!p) return;
  editPersonId = id;
  selectedEditCat = p.cat || null;
  document.getElementById('editName').value = p.name;
  renderCatPills(document.getElementById('editCatGrid'), 'edit');
  renderEditPersonDetails(p);
  checkEditSave();
  document.getElementById('overlay').classList.add('show');
  document.getElementById('editPersonSheet').classList.add('show');
}
function checkEditSave(){
  const ok = document.getElementById('editName').value.trim();
  document.getElementById('editSaveBtn').disabled = !ok;
}
function saveEditPerson(){
  const p = PEOPLE.find(x=>x.id===editPersonId); if(!p) return;
  const name = document.getElementById('editName').value.trim();
  if(!name) return;
  p.name = name;
  p.cat = selectedEditCat;
  p.meta = CATEGORIES[selectedEditCat] || 'Someone who matters';
  save();
  closeSheet();
  openPerson(editPersonId);
  showToast(`Saved. Hearth will remember <b>${p.name.split(' ')[0]}</b> this way from now on.`);
}
// Lists every detail/date so far, letting the person tap a row to edit it in place
// or tap the trailing × to remove it outright. Reuses the person-book-cover's
// detail-row styling.
function renderEditPersonDetails(p){
  const el = document.getElementById('editPersonDetails'); if(!el) return;
  el.innerHTML='';
  const hasAny = (p.details&&p.details.length) || (p.dates&&p.dates.length);
  if(!hasAny){
    el.innerHTML = `<div class="detail-empty">Nothing here yet. Add a detail or a special date below.</div>`;
    return;
  }
  (p.dates||[]).forEach((dt,i)=>{
    const row=document.createElement('div');
    row.className='detail-row date';
    row.setAttribute('role','button'); row.tabIndex=0;
    row.setAttribute('aria-label',`Edit ${dt.occ||'special date'}`);
    row.innerHTML=`<span class="dr-ico"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" style="vertical-align:-1px;margin-right:3px"><path d="M12 3 q2 2 0 4 q-2 -1.5 0 -4Z" fill="#e8a23a"/><rect x="5" y="11" width="14" height="8" rx="2" fill="none" stroke="#e0a52e" stroke-width="1.6"/><path d="M5 14.5 h14" stroke="#e0a52e" stroke-width="1.6"/><path d="M12 7 v4" stroke="#e0a52e" stroke-width="1.6"/></svg></span><span class="dr-body">${escapeHtml(dt.occ)}</span><span class="dr-when">${escapeHtml(formatDate(dt.when))}</span><span class="cat-del" title="Remove">×</span>`;
    row.onclick=(e)=>{ if(e.target.closest('.cat-del')) return; openAddDetail('date', i); };
    row.querySelector('.cat-del').onclick=(e)=>{ e.stopPropagation(); removeDetailAt('date', i); };
    el.appendChild(row);
  });
  (p.details||[]).forEach((tx,i)=>{
    const row=document.createElement('div');
    row.className='detail-row';
    row.setAttribute('role','button'); row.tabIndex=0;
    row.setAttribute('aria-label','Edit detail');
    row.innerHTML=`<span class="dr-ico">•</span><span class="dr-body">${escapeHtml(tx)}</span><span class="cat-del" title="Remove">×</span>`;
    row.onclick=(e)=>{ if(e.target.closest('.cat-del')) return; openAddDetail('note', i); };
    row.querySelector('.cat-del').onclick=(e)=>{ e.stopPropagation(); removeDetailAt('note', i); };
    el.appendChild(row);
  });
}

/* ── Full cascade delete: one verified local transaction across every affected store. ── */
function deletePersonCascade(id){
  const keys=['hearth_groups_v1','fireside_people','fireside_plans','fireside_commitments','fireside_events','fireside_memories_v1'];
  const stored=Object.fromEntries(keys.map(key=>[key,localStorage.getItem(key)]));
  const snapshot={groups:JSON.stringify(GROUPS),people:JSON.stringify(PEOPLE),plans:JSON.stringify(PLANS||[]),commitments:JSON.stringify(COMMITMENTS||[]),events:JSON.stringify(EVENTS||[])};
  const restore=()=>{
    try{GROUPS=JSON.parse(snapshot.groups);PEOPLE=JSON.parse(snapshot.people);PLANS=JSON.parse(snapshot.plans);COMMITMENTS=JSON.parse(snapshot.commitments);EVENTS=JSON.parse(snapshot.events);}catch(e){}
    keys.forEach(key=>{
      try{
        if(stored[key]===null){if(localStorage.getItem(key)!==null)localStorage.removeItem(key);}
        else if(localStorage.getItem(key)!==stored[key]) hearthSafeSet(key,stored[key]);
      }catch(e){}
    });
    try{window.HearthMemories?.reload?.();}catch(e){}
  };
  try{
    const now=Date.now();
    GROUPS.forEach(group=>{
      let changed=false;
      (group.memberships||[]).forEach(membership=>{if(membership.removedAt===null&&String(membership.personId)===String(id)){membership.removedAt=now;changed=true;}});
      if(changed) group.updatedAt=now;
    });
    PLANS = (PLANS||[]).filter(pl=>pl.groupActivity?String(pl.centeredPersonId)!==String(id):String(pl.personId)!==String(id));
    PLANS.forEach(pl=>{
      if(!pl.groupActivity) return;
      if(Array.isArray(pl.personIds)) pl.personIds=pl.personIds.filter(pid=>String(pid)!==String(id));
      if(Array.isArray(pl.participantSnapshot)) pl.participantSnapshot=pl.participantSnapshot.filter(ps=>String(ps.id)!==String(id));
    });
    PLANS = PLANS.filter(pl=>!pl.groupActivity||(Array.isArray(pl.personIds)&&pl.personIds.length>0));
    COMMITMENTS=(COMMITMENTS||[]).filter(commitment=>String(commitment.personId)!==String(id));
    (EVENTS||[]).forEach(event=>{
      if(Array.isArray(event.people)) event.people=event.people.filter(personId=>String(personId)!==String(id));
      if(Array.isArray(event.participantSnapshot)) event.participantSnapshot=event.participantSnapshot.filter(person=>String(person.id)!==String(id));
    });
    EVENTS=(EVENTS||[]).filter(event=>!Array.isArray(event.people)||event.people.length>0);
    PEOPLE=PEOPLE.filter(person=>String(person.id)!==String(id));
    if(window.HearthMemories&&typeof window.HearthMemories.removeParticipant==='function'&&window.HearthMemories.removeParticipant(id)===false) throw new Error('Memory persistence failed');
    // Anything Hearth was told about this person goes with them. Removing someone has to
    // remove what was said about them, or Hearth keeps claims about a person it no longer has.
    if(window.HearthLifeContext&&typeof window.HearthLifeContext.removeParticipant==='function'&&window.HearthLifeContext.removeParticipant(id)===false) throw new Error('Life context persistence failed');
    const writes={
      hearth_groups_v1:hearthGroupStoreJSON(),
      fireside_people:JSON.stringify(PEOPLE),
      fireside_plans:JSON.stringify(PLANS),
      fireside_commitments:JSON.stringify(COMMITMENTS),
      fireside_events:JSON.stringify(EVENTS)
    };
    for(const [key,value] of Object.entries(writes)){
      if(hearthSafeSet(key,value)===false||localStorage.getItem(key)!==value) throw new Error(`${key} persistence failed`);
    }
    return true;
  }catch(error){
    restore();
    if(typeof showToast==='function') showToast('Hearth couldn’t save this change. Nothing was removed.');
    return false;
  }
}

/* ── Remove-person confirm sheet: three real choices, the same focus-trap rigor as Show Up ── */
let removePersonId = null;
let removePersonReturnFocus = null;
let removePersonHiddenEls = [];
function removePersonToggleInert(hide){
  if(hide){
    removePersonHiddenEls = Array.from(document.querySelectorAll('.screen, nav.navbar'));
    removePersonHiddenEls.forEach(el=>{
      el.dataset.removePersonPrevAriaHidden = el.getAttribute('aria-hidden')||'';
      el.dataset.removePersonPrevInert = el.inert?'true':'false';
      el.setAttribute('aria-hidden','true');
      el.inert = true;
    });
  } else {
    removePersonHiddenEls.forEach(el=>{
      const prev = el.dataset.removePersonPrevAriaHidden;
      if(prev) el.setAttribute('aria-hidden', prev); else el.removeAttribute('aria-hidden');
      el.inert = el.dataset.removePersonPrevInert==='true';
      delete el.dataset.removePersonPrevAriaHidden;
      delete el.dataset.removePersonPrevInert;
    });
    removePersonHiddenEls = [];
  }
}
function removePersonKeydown(e){
  if(e.key==='Escape'){ e.preventDefault(); closeRemovePersonSheet(); return; }
  if(e.key!=='Tab') return;
  const sheet=document.getElementById('removePersonSheet'); if(!sheet) return;
  const focusables=Array.from(sheet.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')).filter(el=>!el.disabled && el.offsetParent!==null);
  if(!focusables.length) return;
  const first=focusables[0], last=focusables[focusables.length-1];
  const title=document.getElementById('removePersonTitle');
  if(e.shiftKey && (document.activeElement===first || document.activeElement===title)){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey && document.activeElement===last){ e.preventDefault(); first.focus(); }
}
function openRemovePersonSheet(id){
  const p = PEOPLE.find(x=>x.id===id); if(!p) return;
  removePersonId = id;
  removePersonReturnFocus = document.activeElement;
  const nameEl=document.getElementById('removePersonName'); if(nameEl) nameEl.textContent = p.name.split(' ')[0];
  const overlay=document.getElementById('removePersonOverlay'), sheet=document.getElementById('removePersonSheet');
  if(overlay) overlay.classList.add('show');
  if(sheet){ sheet.classList.add('show'); sheet.removeAttribute('aria-hidden'); sheet.inert=false; }
  removePersonToggleInert(true);
  document.addEventListener('keydown', removePersonKeydown, true);
  setTimeout(()=>{ const t=document.getElementById('removePersonTitle'); if(t) t.focus(); }, 40);
}
function closeRemovePersonSheet(){
  const overlay=document.getElementById('removePersonOverlay'), sheet=document.getElementById('removePersonSheet');
  if(overlay) overlay.classList.remove('show');
  if(sheet){ sheet.classList.remove('show'); sheet.setAttribute('aria-hidden','true'); sheet.inert=true; }
  document.removeEventListener('keydown', removePersonKeydown, true);
  removePersonToggleInert(false);
  const returnTarget = removePersonReturnFocus && document.contains(removePersonReturnFocus) ? removePersonReturnFocus : null;
  if(returnTarget && typeof returnTarget.focus==='function') returnTarget.focus();
  removePersonReturnFocus = null;
}
/* Letting someone go, through the one domain operation that means it.

   This used to set `archived` by hand, which meant the sheet and `hearthDemotePerson` were two
   different ways to reach the same state — and only the second recorded why, on the rarer path.
   Everything about what archiving preserves (memories, history, identity links, the user's
   actual Apple contact) now lives in one place that both callers go through. */
function confirmArchivePerson(){
  const p = PEOPLE.find(x=>x.id===removePersonId);
  if(!p){ closeRemovePersonSheet(); return; }
  const outcome = window.hearthDemotePerson(p.id, 'Let go from My Folks');
  if(!outcome || outcome.ok === false){ closeRemovePersonSheet(); return; }
  closeRemovePersonSheet();
  closeSheet();
  go('circle');
  renderCircle();
  showToast(`<b>${p.name.split(' ')[0]}</b> is at a distance now. Everything you saved together stays safe in Tales, and you can bring them back anytime.`);
}
function confirmDeletePersonCascade(){
  const p = PEOPLE.find(x=>x.id===removePersonId);
  if(!p){ closeRemovePersonSheet(); return; }
  const first = p.name.split(' ')[0];
  if(deletePersonCascade(removePersonId)===false) return;
  closeRemovePersonSheet();
  closeSheet();
  go('circle');
  renderCircle();
  showToast(`<b>${first}</b> and everything connected to them has been removed from Hearth.`);
}

/* ── Duplicate-person confirm sheet: catches a likely double-add at save time,
   with the same focus-trap and inert rigor as the remove-person sheet. ── */
let duplicatePersonPending = null; // {values, existingId} while the sheet is up
let duplicatePersonReturnFocus = null;
let duplicatePersonHiddenEls = [];
function duplicatePersonToggleInert(hide){
  if(hide){
    duplicatePersonHiddenEls = Array.from(document.querySelectorAll('.screen, nav.navbar, #addPersonSheet'));
    duplicatePersonHiddenEls.forEach(el=>{
      el.dataset.duplicatePersonPrevAriaHidden = el.getAttribute('aria-hidden')||'';
      el.dataset.duplicatePersonPrevInert = el.inert?'true':'false';
      el.setAttribute('aria-hidden','true');
      el.inert = true;
    });
  } else {
    duplicatePersonHiddenEls.forEach(el=>{
      const prev = el.dataset.duplicatePersonPrevAriaHidden;
      if(prev) el.setAttribute('aria-hidden', prev); else el.removeAttribute('aria-hidden');
      el.inert = el.dataset.duplicatePersonPrevInert==='true';
      delete el.dataset.duplicatePersonPrevAriaHidden;
      delete el.dataset.duplicatePersonPrevInert;
    });
    duplicatePersonHiddenEls = [];
  }
}
function duplicatePersonKeydown(e){
  // stopPropagation keeps the global Escape-dismiss handler from also closing the
  // add-person sheet underneath — Escape here only steps back to the open form.
  if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); closeDuplicatePersonSheet(); return; }
  if(e.key!=='Tab') return;
  const sheet=document.getElementById('duplicatePersonSheet'); if(!sheet) return;
  const focusables=Array.from(sheet.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')).filter(el=>!el.disabled && el.offsetParent!==null);
  if(!focusables.length) return;
  const first=focusables[0], last=focusables[focusables.length-1];
  const title=document.getElementById('duplicatePersonTitle');
  if(e.shiftKey && (document.activeElement===first || document.activeElement===title)){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey && document.activeElement===last){ e.preventDefault(); first.focus(); }
}
function openDuplicatePersonSheet(values, existing){
  if(!existing) return;
  duplicatePersonPending = { values, existingId: existing.id };
  duplicatePersonReturnFocus = document.activeElement;
  const nameEl=document.getElementById('duplicatePersonName'); if(nameEl) nameEl.textContent = existing.name;
  const sub=document.getElementById('duplicatePersonSub');
  if(sub){
    const norm=(typeof window.hearthNormalizeWords==='function')?window.hearthNormalizeWords:(v=>String(v||'').toLocaleLowerCase().trim());
    const sameName = norm(values && values.name) === norm(existing.name);
    /* "with this phone number" was true while a phone was the only thing besides a name that
       could match. Duplicate detection now also recognises an email and an identity link, so
       naming the phone specifically would sometimes tell the user something that is not so. */
    sub.textContent = sameName
      ? 'Hearth already knows someone by this name.'
      : 'Hearth already knows someone with these contact details.';
  }
  const overlay=document.getElementById('duplicatePersonOverlay'), sheet=document.getElementById('duplicatePersonSheet');
  if(overlay) overlay.classList.add('show');
  if(sheet){ sheet.classList.add('show'); sheet.removeAttribute('aria-hidden'); sheet.inert=false; }
  duplicatePersonToggleInert(true);
  document.addEventListener('keydown', duplicatePersonKeydown, true);
  setTimeout(()=>{ const t=document.getElementById('duplicatePersonTitle'); if(t) t.focus(); }, 40);
}
function closeDuplicatePersonSheet(){
  duplicatePersonPending = null;
  const overlay=document.getElementById('duplicatePersonOverlay'), sheet=document.getElementById('duplicatePersonSheet');
  if(overlay) overlay.classList.remove('show');
  if(sheet){ sheet.classList.remove('show'); sheet.setAttribute('aria-hidden','true'); sheet.inert=true; }
  document.removeEventListener('keydown', duplicatePersonKeydown, true);
  duplicatePersonToggleInert(false);
  const returnTarget = duplicatePersonReturnFocus && document.contains(duplicatePersonReturnFocus) ? duplicatePersonReturnFocus : null;
  if(returnTarget && typeof returnTarget.focus==='function') returnTarget.focus();
  duplicatePersonReturnFocus = null;
}
function confirmMergeDuplicatePerson(){
  const pending = duplicatePersonPending;
  closeDuplicatePersonSheet();
  if(!pending) return;
  mergeIntoExistingPerson(pending.existingId, pending.values);
}
function confirmDiscardDuplicatePerson(){
  closeDuplicatePersonSheet();
  closeSheet();
  showToast('Nothing was added.');
}
/* Save-time merge: fills gaps on the existing person without overwriting anything
   they already have, then lands on their enriched profile. */
function mergeIntoExistingPerson(existingId, values){
  const p = PEOPLE.find(x=>String(x.id)===String(existingId));
  if(!p){ closeSheet(); return; }
  if(!p.phone && values.phone) p.phone = values.phone;
  if(!p.email && values.email) p.email = values.email;
  if(!p.photo && values.photo) p.photo = values.photo;
  if(values.detail){
    if(!Array.isArray(p.details)) p.details=[];
    if(!p.details.includes(values.detail)) p.details.push(values.detail);
  }
  const contact=values.contactRecord;
  if(contact){
    p.contactId=p.contactId||contact.contactId||'';
    ['contactPhones','contactEmails','contactUrls','contactAddresses'].forEach(key=>{ if(contact[key]?.length) p[key]=contact[key]; });
    ['contactOrganization','contactNote','contactBirthday'].forEach(key=>{ if(contact[key]) p[key]=contact[key]; });
  }
  (Array.isArray(values.dates)?values.dates:[]).forEach(dt=>{
    if(!dt || !dt.occ || !dt.when) return;
    if(!Array.isArray(p.dates)) p.dates=[];
    const already = p.dates.some(d=>String(d.occ||'').toLowerCase()===String(dt.occ).toLowerCase() && String(d.when||'')===String(dt.when));
    if(!already) p.dates.push({occ:dt.occ, when:dt.when});
  });
  save();
  closeSheet();
  renderPeople();
  openPerson(p.id);
  showToast(`<b>${escapeHtml(p.name.split(' ')[0])}</b> is already one of your people — and Hearth knows them a little better now.`);
}

function formatDate(iso){
  try{const d=new Date(iso+'T00:00:00');return d.toLocaleDateString(undefined,{month:'short',day:'numeric'});}catch(e){return iso;}
}
function upcomingDate(p){
  if(!p.dates||!p.dates.length) return null;
  const now=new Date(); now.setHours(0,0,0,0);
  let best=null;
  p.dates.forEach(dt=>{
    const d=new Date(dt.when+'T00:00:00');
    // roll to this year's occurrence
    d.setFullYear(now.getFullYear());
    if(d<now) d.setFullYear(now.getFullYear()+1);
    const days=Math.round((d-now)/86400000);
    if(days<=14 && (!best||days<best.days)){
      best={occ:dt.occ, days, label: days===0?'today':days===1?'tomorrow':`in ${days} days`};
    }
  });
  return best;
}

function closeSheet(){
  const memoryReview=document.getElementById('hearthCapture');
  if(memoryReview?.classList.contains('show')&&typeof window.closeHearthReview==='function'){ window.closeHearthReview(); return; }
  /* The journal sheet carries aria-hidden and inert of its own, so it is closed by its own
     path rather than by having the class stripped off it here. */
  const journalSheet=document.getElementById('journalEntrySheet');
  if(journalSheet?.classList.contains('show')&&typeof window.closeJournalEntry==='function'){ window.closeJournalEntry(); return; }
  document.getElementById('overlay').classList.remove('show');
  document.getElementById('sheet').classList.remove('show');
  const aps=document.getElementById('addPersonSheet'); if(aps) aps.classList.remove('show');
  document.getElementById('detailSheet').classList.remove('show');
  const es=document.getElementById('eventSheet'); if(es) es.classList.remove('show');
  const ds=document.getElementById('detectSheet'); if(ds) ds.classList.remove('show');
  const gs=document.getElementById('groupSheet'); if(gs) gs.classList.remove('show');
  const ms=document.getElementById('memorySheet'); if(ms) ms.classList.remove('show');
  const eps=document.getElementById('editPersonSheet'); if(eps) eps.classList.remove('show');
  const fbs=document.getElementById('feedbackSheet'); if(fbs) fbs.classList.remove('show');
  const abs=document.getElementById('aboutSheet'); if(abs) abs.classList.remove('show');
}

/* Native contact picking: Capacitor Contacts plugin first (real iOS picker),
   then the Web Contact Picker API, else null so callers fall back to manual. */
async function hearthNativePickContact(){
  const C=window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.Contacts;
  if(C && typeof C.pickContact==='function'){
    try{
      const perm=await C.requestPermissions();
      if(perm && perm.contacts && perm.contacts!=='granted' && perm.contacts!=='limited'){
        showToast('Hearth needs contact access \u2014 you can allow it in iOS Settings, or add them by hand.');
        return null;
      }
      // No `note` here either — see the entitlement note in the directory's refresh().
      const res=await C.pickContact({projection:{name:true,organization:true,birthday:true,phones:true,emails:true,urls:true,postalAddresses:true,image:true}});
      const c=res&&res.contact;
      if(!c) return null;
      let photo=null;
      const b64=c.image&&c.image.base64String;
      /* Shrunk to an avatar before it is ever handed on. The picker's caller saves it
         straight into the person record, so a full-size contact image would sit in
         localStorage at hundreds of times the size of anything Hearth draws — and take
         the room the next save needs with it. */
      if(b64) photo=(await hearthAvatarFromDataURL(b64.indexOf('data:')===0?b64:'data:image/png;base64,'+b64))||null;
      const rich=hearthContactImportRecord(c);
      return {
        name:[(c.name&&(c.name.display||[c.name.given,c.name.family].filter(Boolean).join(' ')))||''],
        tel:[(c.phones&&c.phones[0]&&c.phones[0].number)||''],
        email:[(c.emails&&c.emails[0]&&c.emails[0].address)||''],
        _photo:photo,
        _detail:(rich?.details||[]).join('\n'),
        _dates:rich?.dates||[],
        _contact:rich
      };
    }catch(e){ console.warn('[Hearth contacts native]',e); return null; }
  }
  if(navigator.contacts && navigator.contacts.select){
    try{
      const contacts=await navigator.contacts.select(['name','tel','email'],{multiple:false});
      return (contacts&&contacts[0])||null;
    }catch(e){ console.warn('[Hearth contacts web]',e); return null; }
  }
  return null;
}

/* Shared by the single-contact picker above and the contact-access sheet below. */
let hearthContactsImportReturnFocus=null;
function hearthContactName(contact){
  return String(contact?.name?.display||[contact?.name?.given,contact?.name?.middle,contact?.name?.family].filter(Boolean).join(' ')||'').trim();
}
function hearthContactImportRecord(contact){
  const name=hearthContactName(contact); if(!name) return null;
  const phones=(contact.phones||[]).map(item=>({type:item.type||'other',label:item.label||'',number:String(item.number||'').trim()})).filter(item=>item.number);
  const emails=(contact.emails||[]).map(item=>({type:item.type||'other',label:item.label||'',address:String(item.address||'').trim()})).filter(item=>item.address);
  const urls=(contact.urls||[]).map(String).filter(Boolean);
  const addresses=(contact.postalAddresses||[]).map(item=>({
    type:item.type||'other',label:item.label||'',formatted:item.formatted||'',street:item.street||'',city:item.city||'',region:item.region||'',postcode:item.postcode||'',country:item.country||''
  }));
  const organization=contact.organization&&Object.values(contact.organization).some(Boolean)?{
    company:contact.organization.company||'',jobTitle:contact.organization.jobTitle||'',department:contact.organization.department||''
  }:null;
  const birthday=contact.birthday&&Number(contact.birthday.month)&&Number(contact.birthday.day)?{
    year:Number(contact.birthday.year)||null,month:Number(contact.birthday.month),day:Number(contact.birthday.day)
  }:null;
  const dates=birthday?[{occ:'Birthday',when:`${String(birthday.year||2000).padStart(4,'0')}-${String(birthday.month).padStart(2,'0')}-${String(birthday.day).padStart(2,'0')}`,yearKnown:!!birthday.year,contactBirthday:{...birthday}}]:[];
  const detailLines=[];
  if(contact.note) detailLines.push(String(contact.note).trim());
  if(organization){
    const role=[organization.jobTitle,organization.department].filter(Boolean).join(', ');
    const line=[role,organization.company].filter(Boolean).join(' at ');
    if(line) detailLines.push(line);
  }
  urls.forEach(url=>detailLines.push(url));
  addresses.forEach(address=>{ if(address.formatted) detailLines.push(address.formatted); });
  const b64=contact.image?.base64String;
  const photo=b64?hearthSafeMediaURL(String(b64).startsWith('data:')?String(b64):`data:image/png;base64,${b64}`):null;
  return {
    name,contactId:String(contact.contactId||''),phone:phones[0]?.number||'',email:emails[0]?.address||'',
    photo,details:[...new Set(detailLines.filter(Boolean))],dates,
    contactPhones:phones,contactEmails:emails,contactUrls:urls,contactAddresses:addresses,
    contactOrganization:organization,contactNote:contact.note?String(contact.note):'',contactBirthday:birthday
  };
}
function hearthContactsImportElements(){
  return {overlay:document.getElementById('contactsImportOverlay'),sheet:document.getElementById('contactsImportSheet'),title:document.getElementById('contactsImportTitle'),body:document.getElementById('contactsImportBody'),actions:document.getElementById('contactsImportActions')};
}
function hearthFocusContactsImportTitle(){
  requestAnimationFrame(()=>document.getElementById('contactsImportTitle')?.focus({preventScroll:true}));
}
function hearthContactsImportKeydown(event){
  const {sheet,title}=hearthContactsImportElements(); if(!sheet?.classList.contains('show')) return;
  if(event.key==='Escape'){ event.preventDefault(); hearthCloseContactsImport(); return; }
  if(event.key!=='Tab') return;
  const focusable=[...sheet.querySelectorAll('button,[href],input,select,textarea,[tabindex]')].filter(el=>!el.disabled&&el.getAttribute('tabindex')!=='-1'&&el.getClientRects().length>0);
  if(!focusable.length){ event.preventDefault(); sheet.focus(); return; }
  const first=focusable[0],last=focusable[focusable.length-1];
  if(event.shiftKey&&(document.activeElement===first||document.activeElement===title)){ event.preventDefault(); last.focus(); }
  else if(!event.shiftKey&&document.activeElement===last){ event.preventDefault(); first.focus(); }
}
function hearthSetContactsImportOpen(open){
  const {overlay,sheet}=hearthContactsImportElements();
  overlay?.classList.toggle('show',open); sheet?.classList.toggle('show',open);
  if(sheet){ sheet.setAttribute('aria-hidden',open?'false':'true'); sheet.inert=!open; }
  const phone=document.querySelector('.phone'); if(phone) phone.inert=!!open;
  // Onboarding is a top-level sibling of the app shell, so inverting only the
  // phone does not contain this dialog when it is opened from step 3.
  const onboarding=document.getElementById('hearthOnboarding');
  if(onboarding) onboarding.inert=open ? true : !onboarding.classList.contains('show');
  if(open){
    document.addEventListener('keydown',hearthContactsImportKeydown,true);
    if(overlay) overlay.onclick=hearthCloseContactsImport;
    hearthFocusContactsImportTitle();
  }else{
    document.removeEventListener('keydown',hearthContactsImportKeydown,true);
    if(overlay) overlay.onclick=null;
    const target=hearthContactsImportReturnFocus&&document.contains(hearthContactsImportReturnFocus)?hearthContactsImportReturnFocus:null;
    target?.focus?.({preventScroll:true}); hearthContactsImportReturnFocus=null;
  }
}
/* One read at a time. A bridge call can outlive the sheet that started it — the user
   closes it, or taps Continue twice — and a late arrival must never write into a sheet
   that has moved on. Every attempt carries a token; only the current one may speak. */
let hearthContactsImportToken=0;
const HEARTH_CONTACTS_READ_TIMEOUT_MS=25000;
const HEARTH_CONTACTS_SLOW_NOTICE_MS=5000;
function hearthSayContactsImport(token,{title,body,actions}={}){
  if(token!==hearthContactsImportToken) return false;
  const ui=hearthContactsImportElements();
  if(!ui.title||!ui.body||!ui.actions) return false;
  if(title!=null) ui.title.textContent=title;
  if(body!=null) ui.body.textContent=body;
  if(actions!=null) ui.actions.innerHTML=actions;
  return true;
}
function hearthContactsReadWithLimit(promise,ms){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{ const error=new Error('contacts-read-timeout'); error.hearthTimeout=true; reject(error); },ms);
    Promise.resolve(promise).then(
      value=>{ clearTimeout(timer); resolve(value); },
      error=>{ clearTimeout(timer); reject(error); }
    );
  });
}
window.hearthCloseContactsImport=function(){
  hearthContactsImportToken++;
  hearthSetContactsImportOpen(false);
};
/* ── Contact access ──────────────────────────────────────────────────────────────────
   Permission to recognise people, which is not permission to tend them.

   What used to be here read the whole address book and made a Hearth Person of every entry.
   Four hundred contacts became four hundred rows in My Folks, four hundred books in Tales,
   and four hundred candidates for the Gathering — the dentist and a recruiter from 2019
   sitting in the same list as the people the user actually meant to hold. The mistake was in
   the mental model rather than the code: "Hearth may read my contacts" had been implemented
   as "Hearth should tend everyone in my contacts".

   Now access builds an index that lets Hearth work out who "Daniel Chen" means. Nobody arrives
   in My Folks from it. People cross that line one at a time, when something in the user's life
   makes them matter, and that crossing is a separate operation with its own reason.

   Contacts is also no longer the identity system — it is one provider registered with it. See
   `js/domain/identity-registry.js` for the shape every source normalizes into,
   `js/integrations/apple-contacts-provider.js` for this one, and
   `js/domain/person-lifecycle.js` for the single road from an identity to a Hearth Person.
   Everything in this section below is the Apple Contacts *surface* — the row in Settings, the
   permission sheet — which is legitimately Apple-specific and stays named for it. */
const HEARTH_CONTACT_DETAIL_TIMEOUT_MS=6000;

/* The Contacts plugin, with the read limits that were learned the hard way kept in place:
   a bridge call that never settles is indistinguishable from a frozen app, and a very large
   address book can genuinely take seconds. */
function hearthContactsBridge(){
  const C=window.Capacitor?.Plugins?.Contacts;
  if(!C||typeof C.getContacts!=='function') return null;
  return {
    checkPermissions:()=>typeof C.checkPermissions==='function'?C.checkPermissions():Promise.resolve({contacts:'prompt'}),
    requestPermissions:()=>C.requestPermissions(),
    getContacts:options=>hearthContactsReadWithLimit(C.getContacts(options),HEARTH_CONTACTS_READ_TIMEOUT_MS),
    getContact:options=>typeof C.getContact==='function'
      ? hearthContactsReadWithLimit(C.getContact(options),HEARTH_CONTACT_DETAIL_TIMEOUT_MS)
      : Promise.resolve(null)
  };
}

/* The one place a Hearth Person is built from an identity rather than from the add form.

   It deliberately produces a sparse record: a name, a category guess, and whatever contact
   method came with them — plus, for someone brought in from Contacts, what their own card says
   about who they are (see `hearthPromotionAttributes`). No details, no imported prose. Everything
   else about this person will arrive because the user said it, which is the difference between
   a relationship Hearth is helping with and a row copied out of an address book.

   Returns the record without filing it. The lifecycle service adds it to the roster and takes
   it back out again if the write fails, so a person is never visible in My Folks while being
   absent from storage. The identity link itself is attached by the lifecycle rather than here,
   so that there is exactly one place that knows how a link is written. */
function hearthCreatePersonRecord({name,identity=null,contactId='',phone='',email='',organization='',why='',provenance=null,attributes=null}={}){
  const cleaned=String(name||'').replace(/\s+/g,' ').trim();
  if(!cleaned) return null;
  const given=(attributes&&typeof attributes==='object')?attributes:{};
  const cat=given.cat||hearthInferCat(cleaned,[organization,why].filter(Boolean).join(' '))||'friends';
  const person={
    id:nextId++, name:cleaned, cat, meta:CATEGORIES[cat]||'Someone who matters',
    intent:'maintain', details:[], dates:[],
    phone:String(phone||''), email:String(email||''),
    createdAt:new Date().toISOString()
  };
  if(organization) person.contactOrganization={company:organization,jobTitle:'',department:''};
  if(contactId) person.contactId=String(contactId);
  if(provenance?.source) person.createdVia=String(provenance.source).slice(0,40);
  /* What the surface already knew and this record has no other way to carry — the category the
     user picked, a detail they typed, the fields a contact picker filled in. Applied after the
     defaults so a real answer beats an inferred one, and `id`, `name` and `createdAt` are held
     back because they are this function's to decide. */
  for(const [key,value] of Object.entries(given)){
    if(key==='id'||key==='name'||key==='createdAt') continue;
    if(value===undefined||value===null||value==='') continue;
    person[key]=value;
  }
  return person;
}

/* What a contact brings with it when it becomes a Hearth Person.

   Read in full at the moment of promotion — this one contact, never the address book — and
   limited to what identifies someone and was theirs to set: their photo (shrunk to an avatar
   before it is ever stored), their birthday, every number and address on the card, and where
   they work and as what. The same fields the contact picker in the add form brings, so a person
   brought in by conversation is not a thinner record than one picked by hand. Never the card's
   note, postal address or links, and never anything about the relationship — that arrives from
   the user. Null whenever there is no card to read, and promotion goes on without it. */
async function hearthPromotionAttributes(identity){
  if(!identity||identity.provider!=='apple_contacts') return null;
  const services=window.HearthIdentity;
  if(!services) return null;
  const full=await services.appleContacts.detail(identity.providerId);
  const record=full&&full.raw?hearthContactImportRecord(full.raw):null;
  if(!record) return null;
  const photo=record.photo?await hearthAvatarFromDataURL(record.photo):'';
  return {
    ...(record.contactPhones.length?{contactPhones:record.contactPhones}:{}),
    ...(record.contactEmails.length?{contactEmails:record.contactEmails}:{}),
    ...(record.contactOrganization?{contactOrganization:record.contactOrganization}:{}),
    ...(record.contactBirthday?{contactBirthday:record.contactBirthday,dates:record.dates}:{}),
    ...(photo?{photo}:{})
  };
}

/* The identity stack, and the only wiring between its halves.

   `registry` never learns what a Hearth Person is, and neither does any provider under it.
   `people` is the single road across. Three layers rather than two now, because Apple Contacts
   had been standing in for all three and that is what made it impossible to add a second source
   without touching person resolution.

   Built on first use rather than at parse time, the way the calendar stack is: `js/app.js`
   loads before every module under `js/domain/`, so anything that reaches for one of them
   while this file is still being read finds nothing there. */
let hearthIdentityServices;
function hearthIdentity(){
  if(hearthIdentityServices!==undefined) return hearthIdentityServices;
  const registryFactory=window.HearthIdentityRegistry;
  const appleFactory=window.HearthAppleContactsProvider;
  const lifecycleFactory=window.HearthPersonLifecycle;
  if(!registryFactory||!appleFactory||!lifecycleFactory) return (hearthIdentityServices=null);
  const storage={
    read:key=>{ try{ return localStorage.getItem(key); }catch(e){ return null; } },
    write:(key,value)=>hearthSafeSet(key,value)!==false
  };
  const appleContacts=appleFactory.createAppleContactsProvider({getPlugin:hearthContactsBridge,storage});
  const registry=registryFactory.createIdentityRegistry({providers:[appleContacts]});
  const people=lifecycleFactory.createPersonLifecycle({
    registry,
    list:()=>PEOPLE,
    persist:()=>save()!==false,
    createPerson:hearthCreatePersonRecord
  });
  hearthIdentityServices={
    registry, people, appleContacts,
    promotionAttributes:hearthPromotionAttributes,
    AUTHORIZATION:appleFactory.AUTHORIZATION, MATCH:registryFactory.MATCH, PROVIDER:registryFactory.PROVIDER
  };
  return hearthIdentityServices;
}
Object.defineProperty(window,'HearthIdentity',{get:hearthIdentity,configurable:true});

/* Existing Hearth People are not touched by any of this.

   Someone whose My Folks was filled by the old import still has every one of those people,
   with every memory, plan and detail attached to them. Deleting a person because the
   architecture changed underneath them is not a migration; it is losing their data and
   calling it progress. What changes is only what happens next: access no longer creates
   anyone.

   Migration does two things, both additive. It hands the Apple Contacts provider the contact
   links Hearth already holds, so the identities it has been carrying all along survive until the
   index is next built from Contacts itself. And it writes down `identities[]` for anyone who
   only had a bare `contactId`, so the generalized link list is real state rather than something
   derived forever. Both are idempotent: the first is flagged, the second only ever fills a gap. */
function hearthMigrateIdentities(){
  const MIGRATED_KEY='hearth_contact_directory_migrated_v1';
  const services=window.HearthIdentity;
  if(!services) return null;
  let seeded=null;
  let alreadySeeded=true;
  try{ alreadySeeded=!!localStorage.getItem(MIGRATED_KEY); }catch(e){ alreadySeeded=true; }
  if(!alreadySeeded){
    const linked=(PEOPLE||[]).filter(person=>person&&person.contactId).map(person=>({
      contactId:String(person.contactId),
      name:String(person.name||''),
      phones:[person.phone,...((person.contactPhones||[]).map(item=>item?.number))].filter(Boolean),
      emails:[person.email,...((person.contactEmails||[]).map(item=>item?.address))].filter(Boolean),
      organization:person.contactOrganization?.company||''
    }));
    /* Seeded as `notRequested`, not as granted. These links prove Hearth once had access, not
       that it still does — and a provider that claimed readable access it had not checked would
       answer lookups from a cache the user may have revoked. The first real refresh replaces
       this with whatever iOS actually says. */
    if(linked.length) services.appleContacts.seed(linked,{status:services.AUTHORIZATION.NOT_REQUESTED});
    try{ localStorage.setItem(MIGRATED_KEY,String(Date.now())); }catch(e){}
    seeded=linked.length;
  }
  const filled=services.people.backfillIdentities();
  return {seeded,filled};
}

/* Keeping the index usable without ever making it the user's problem.

   Refreshed when Hearth opens and when it comes back to the foreground, and only when it is
   actually stale — the directory itself decides that. A revoked permission empties the index
   on the same pass, and `reconcile` then marks any Hearth Person whose contact has gone
   without disturbing the person. */
async function hearthRefreshContactDirectory({force=false}={}){
  const services=window.HearthIdentity;
  if(!services) return null;
  const result=await services.appleContacts.refresh({force});
  try{ services.people.reconcile(); }catch(e){}
  try{ localStorage.setItem('hearth_perm_contacts',services.appleContacts.canRead()?'on':'off'); }catch(e){}
  if(typeof window.renderContactAccessRow==='function') window.renderContactAccessRow();
  return result;
}

/* What the You row says. One sentence about what access is for, and one about what it is
   not, because the second is the promise that was previously broken. */
window.renderContactAccessRow=function(){
  const row=document.getElementById('contactAccessRow');
  const sub=document.getElementById('contactAccessSub');
  const value=document.getElementById('contactAccessValue');
  if(!row||!sub||!value) return;
  const services=window.HearthIdentity;
  const state=services?services.appleContacts.describe():{authorization:'unavailable',indexed:0};
  const A=services?services.AUTHORIZATION:{};
  if(!services||state.authorization===A.UNAVAILABLE&&!hearthContactsBridge()){
    sub.textContent='Contacts aren’t available in this build. You can still add people to Hearth by hand.';
    value.textContent='—';
    return;
  }
  if(state.authorization===A.GRANTED||state.authorization===A.LIMITED){
    sub.textContent=`Hearth can recognise the people you mention${state.indexed?` — ${state.indexed} ${state.indexed===1?'name it can place':'names it can place'}`:''}. No one is added to My Folks unless you or Hearth have a reason.`
      +(state.authorization===A.LIMITED?' You’ve shared some of your contacts, not all.':'');
    value.textContent='On';
    return;
  }
  if(state.authorization===A.DENIED){
    sub.textContent='Contacts are turned off for Hearth in iOS Settings. Hearth works without them — you can add people by hand.';
    value.textContent='Off';
    return;
  }
  sub.textContent='Let Hearth recognise the people you mention by name. Your contacts aren’t added to My Folks.';
  value.textContent='Allow';
};

window.hearthOpenContactsImport=function(){
  const {title,body,actions}=hearthContactsImportElements(); if(!title||!body||!actions) return;
  hearthContactsImportToken++;
  hearthContactsImportReturnFocus=document.activeElement;
  const services=window.HearthIdentity;
  const state=services?services.appleContacts.describe():null;
  const A=services?services.AUTHORIZATION:{};

  // Already granted: the honest thing to show is what Hearth can do with it, and the way out.
  if(state&&(state.authorization===A.GRANTED||state.authorization===A.LIMITED)){
    title.textContent='Hearth can recognise your contacts';
    body.textContent=`When you mention someone by name, Hearth can work out who you mean${state.indexed?` — it can place ${state.indexed} ${state.indexed===1?'name':'names'} right now`:''}. Nobody is in My Folks because of this. People join your Hearth when you add them, or when something you say makes it clear they belong there.${state.authorization===A.LIMITED?' You’ve shared some of your contacts rather than all of them, which is entirely fine.':''}`;
    actions.innerHTML='<button type="button" class="remove-choice" onclick="hearthForgetContactAccess()"><b>Stop using my contacts</b><span>Hearth forgets the names. Everyone already in My Folks stays.</span></button><button type="button" class="remove-choice" onclick="hearthCloseContactsImport()"><b>Done</b></button>';
    hearthSetContactsImportOpen(true);
    return;
  }

  title.textContent='Let Hearth recognise your contacts?';
  /* The promise this whole change exists to keep, said before the system sheet appears.
     Every field named here is a field the directory actually asks iOS for. */
  body.textContent='Hearth reads the names in your contacts, with the numbers and email addresses attached to them, so that when you mention someone it knows who you mean. Your contacts are not added to My Folks, and nothing about them leaves this device. People join your Hearth one at a time — when you add them, or when something you tell Hearth makes it clear they belong there.';
  actions.innerHTML='<button type="button" class="remove-choice" onclick="hearthGrantContactAccess()"><b>Continue</b><span>iOS will ask what Hearth may see.</span></button><button type="button" class="remove-choice" onclick="hearthCloseContactsImport()"><b>Not now</b><span>Hearth works without this.</span></button>';
  hearthSetContactsImportOpen(true);
};

/* Asking iOS, then building the index. Nothing is created in Hearth on this path, and the
   sheet says the count so the user can see for themselves that a number of recognisable
   names is not a number of new people. */
window.hearthGrantContactAccess=async function(){
  const services=window.HearthIdentity;
  const {title,body,actions}=hearthContactsImportElements();
  if(!services||!hearthContactsBridge()){
    if(title) title.textContent='Contacts aren’t available here';
    if(body) body.textContent='Nothing was read. You can still add people to Hearth one at a time.';
    if(actions) actions.innerHTML='<button type="button" class="remove-choice" onclick="hearthCloseContactsImport()"><b>Done</b></button>';
    hearthFocusContactsImportTitle();
    return;
  }
  const token=++hearthContactsImportToken;
  const A=services.AUTHORIZATION;
  hearthSayContactsImport(token,{
    title:'Reading names…',
    body:'Nothing is being added to My Folks.',
    actions:'<button type="button" class="remove-choice" onclick="hearthCloseContactsImport()"><b>Not now</b></button>'
  });
  hearthFocusContactsImportTitle();
  const slow=setTimeout(()=>hearthSayContactsImport(token,{body:'Still reading. A large address book can take a moment, and nothing is being added to My Folks.'}),HEARTH_CONTACTS_SLOW_NOTICE_MS);
  const status=await services.appleContacts.requestAccess();
  if(token!==hearthContactsImportToken){ clearTimeout(slow); return; }
  if(status!==A.GRANTED&&status!==A.LIMITED){
    clearTimeout(slow);
    hearthSayContactsImport(token,{
      title:'Hearth doesn’t have access to Contacts',
      body:'Nothing was read, and nothing was added. You can allow Contacts for Hearth in iOS Settings, or simply add people by hand — Hearth works either way.',
      actions:'<button type="button" class="remove-choice" onclick="hearthCloseContactsImport()"><b>Done</b></button>'
    });
    hearthFocusContactsImportTitle();
    window.renderContactAccessRow();
    return;
  }
  const result=await services.appleContacts.refresh({force:true,knownStatus:status});
  clearTimeout(slow);
  if(token!==hearthContactsImportToken) return;
  try{ localStorage.setItem('hearth_perm_contacts','on'); }catch(e){}
  window.renderContactAccessRow();
  const retry='<button type="button" class="remove-choice" onclick="hearthGrantContactAccess()"><b>Try again</b></button><button type="button" class="remove-choice" onclick="hearthCloseContactsImport()"><b>Not now</b></button>';
  /* A read that fails and an address book with nobody in it look the same from here, so an
     empty result never claims the address book is empty — only that Hearth found no names. */
  hearthSayContactsImport(token,result.ok&&result.count?{
    title:'Hearth can recognise your people now',
    body:`${result.count} ${result.count===1?'name':'names'} Hearth can place when you mention them. None of them were added to My Folks — that stays yours to decide, and Hearth will suggest someone only when what you say makes it clear they belong there.${status===A.LIMITED?' This is the part of your contacts you chose to share.':''}`,
    actions:'<button type="button" class="remove-choice" onclick="hearthCloseContactsImport()"><b>Done</b></button>'
  }:{
    title:'Hearth didn’t find any names',
    body:`Nothing was added.${status===A.LIMITED?' Hearth can only see the contacts you allowed — you can share more in iOS Settings.':' If there are people in Contacts, you can try again in a moment.'}`,
    actions:retry
  });
  hearthFocusContactsImportTitle();
};

/* Handing it back. The index goes; the relationships do not.

   Someone promoted out of Contacts last month is a Hearth Person now, with their own
   memories and plans, and withdrawing access has nothing to say about them. */
window.hearthForgetContactAccess=function(){
  const services=window.HearthIdentity;
  if(!services) return;
  services.appleContacts.forget();
  try{ localStorage.setItem('hearth_perm_contacts','off'); }catch(e){}
  window.renderContactAccessRow();
  hearthCloseContactsImport();
  showToast('Hearth won’t use your contacts to recognise names. Everyone in My Folks is still here.');
};

/* Letting someone go from Hearth without touching the address book.

   The inverse of promotion, and it reuses what My Folks has always meant by this: they leave
   Tending, the Gathering and the roster, everything saved with them stays exactly where it
   is, and one tap brings them back. Their Apple contact is not Hearth's to delete. */
window.hearthDemotePerson=function(personId,reason){
  const services=window.HearthIdentity;
  /* No identity stack means no domain to route through, and the person still has to be able to
     leave. This is the same archival the sheet has always performed, and it is the only place
     outside the domain that writes the flag — kept because a build without the identity modules
     must not lose the ability to let someone go. */
  if(!services){
    const person=(PEOPLE||[]).find(entry=>String(entry.id)===String(personId));
    if(!person) return {ok:false,reason:'person_not_found'};
    if(person.archived) return {ok:true,personId:String(person.id),name:person.name,changed:false};
    person.archived=true; person.archivedAt=Date.now();
    if(reason) person.archivedReason=String(reason).slice(0,240);
    if(save()===false){ person.archived=false; delete person.archivedAt; delete person.archivedReason; return {ok:false,reason:'persistence_failed'}; }
    return {ok:true,personId:String(person.id),name:person.name,changed:true,contactPreserved:true};
  }
  const result=services.people.demote(personId,{reason:reason||''});
  if(result.ok){ renderCircle(); if(typeof renderPeople==='function') renderPeople(); }
  return result;
};

/* Bringing someone back, through the same domain operation for the same reason. */
window.hearthRestorePerson=function(personId){
  const services=window.HearthIdentity;
  if(!services){
    const person=(PEOPLE||[]).find(entry=>String(entry.id)===String(personId));
    if(!person) return {ok:false,reason:'person_not_found'};
    person.archived=false; person.archivedAt=null; save();
    return {ok:true,personId:String(person.id),name:person.name,changed:true};
  }
  return services.people.restore(personId);
};

/* Boot, and every return to the foreground.

   Access can be revoked in iOS Settings while Hearth is in the background, so the index is
   re-read on the way back in rather than trusted from launch. Nothing here blocks anything:
   an index that is a few seconds out of date costs a lookup, not a person. */
(function(){
  function wake(){
    if(!window.HearthIdentity) return;
    hearthMigrateIdentities();
    hearthRefreshContactDirectory().catch(()=>{});
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',wake);
  else wake();
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible') wake(); });
})();

/* Add detail / special date */
let detailMode='note';
let detailEditIndex=null;
const DETAIL_PROMPTS = [
  name => `What's your favorite memory with ${name}?`,
  name => `What's something ${name} has been up to lately?`,
  name => `What does ${name} love — that you'd want to remember?`,
  name => `What makes ${name} feel like themselves?`,
  name => `What's something you'd hate to forget about ${name}?`,
];
// mode: 'note' or 'date'. editIndex: when set, prefills and saves in place instead of adding a new entry.
function openAddDetail(mode, editIndex=null){
  detailMode=mode;
  detailEditIndex = (editIndex===undefined) ? null : editIndex;
  const editing = detailEditIndex!=null;
  const isDate = mode==='date';
  const p=PEOPLE.find(x=>x.id===openPersonId);
  document.getElementById('detailInput').value='';
  document.getElementById('dateOcc').value='';
  document.getElementById('dateWhen').value='';
  if(editing && p){
    if(isDate){
      const dt=(p.dates||[])[detailEditIndex];
      if(dt){ document.getElementById('dateOcc').value=dt.occ||''; document.getElementById('dateWhen').value=dt.when||''; }
    } else {
      const tx=(p.details||[])[detailEditIndex];
      if(tx!=null) document.getElementById('detailInput').value=tx;
    }
  }
  document.getElementById('detailTitle').textContent = editing
    ? (isDate?'Edit a special date':'Edit a detail')
    : (isDate?'Add a special date':'Add a detail');
  document.getElementById('detailField').style.display = isDate?'none':'block';
  document.getElementById('dateField').style.display = isDate?'block':'none';
  const removeBtn=document.getElementById('detailRemove');
  if(removeBtn) removeBtn.style.display = editing ? '' : 'none';
  // warm, person-specific prompt — only for a brand-new detail
  if(!isDate){
    const nm = p ? p.name.split(' ')[0] : 'them';
    document.getElementById('detailPrompt').textContent = editing ? '' : DETAIL_PROMPTS[Math.floor(Math.random()*DETAIL_PROMPTS.length)](nm);
  }
  /* The detail sheet used to carry a “Tell the Hearth” button that started its own
     dictation. The hearth is on the screen wherever you are now, so speaking is the same
     act everywhere and this sheet only needs its field. */
  document.getElementById('detailSheet').classList.add('show');
  checkDetail();
}
function checkDetail(){
  let ok;
  if(detailMode==='date'){
    ok = document.getElementById('dateOcc').value.trim() && document.getElementById('dateWhen').value;
  } else {
    ok = !!document.getElementById('detailInput').value.trim();
  }
  document.getElementById('detailSave').disabled=!ok;
}
function saveDetail(){
  const p = PEOPLE.find(x=>x.id===openPersonId); if(!p) return;
  if(detailMode==='date'){
    p.dates=p.dates||[];
    const v={occ:document.getElementById('dateOcc').value.trim(), when:document.getElementById('dateWhen').value};
    if(detailEditIndex!=null) p.dates[detailEditIndex]=v; else p.dates.push(v);
  } else {
    p.details=p.details||[];
    const v = document.getElementById('detailInput').value.trim();
    if(!v){ showToast('Nothing to save yet \u2014 speak or type a line first.'); return; }
    if(detailEditIndex!=null) p.details[detailEditIndex]=v; else p.details.push(v);
  }
  document.getElementById('detailSheet').classList.remove('show');
  detailEditIndex=null;
  save();
  openPerson(openPersonId);
  const eps=document.getElementById('editPersonSheet');
  if(eps && eps.classList.contains('show')) renderEditPersonDetails(p);
  showToast(`Saved. Hearth knows <b>${p.name}</b> a little better now.`);
}
// Removes a single detail or special date by index \u2014 used both from the edit sheet's
// trailing \u00d7 and from the detail sheet's own Remove button while editing an entry.
function removeDetailAt(mode, index){
  const p = PEOPLE.find(x=>x.id===openPersonId); if(!p) return;
  if(mode==='date') (p.dates||[]).splice(index,1);
  else (p.details||[]).splice(index,1);
  detailEditIndex=null;
  document.getElementById('detailSheet').classList.remove('show');
  save();
  openPerson(openPersonId);
  const eps=document.getElementById('editPersonSheet');
  if(eps && eps.classList.contains('show')) renderEditPersonDetails(p);
  showToast('Removed.');
}

function doAction(name){
  closeSheet();
  const p = PEOPLE.find(x=>x.name===name);
  if(p) tend(p);          // resets "time since contact" — no warmth score
  save();
  go('home');
  renderPeople();
  if(p){
    requestAnimationFrame(()=>{
      const card = document.querySelector(`.person[data-id="${p.id}"]`);
      if(card){
        card.classList.add('bloom');
        card.scrollIntoView({behavior:(window.hearthScrollBehavior?window.hearthScrollBehavior():'smooth'), block:'center'});
        setTimeout(()=>{card.classList.remove('bloom');}, 1300);
      }
    });
  }
  showToast(`Beautiful — you reached out to <b>${name}</b>. That's what keeps people close.`);
}

function remindLater(name){
  closeSheet();
  showToast(`Okay — Hearth will gently bring <b>${name}</b> back to mind in about a week. No pressure either way.`);
}

let toastTimer;
function showToast(html){
  const t = document.getElementById('toast');
  const template=document.createElement('template');template.innerHTML=String(html??'');
  const safe=document.createDocumentFragment();
  const append=(node,parent)=>{
    if(node.nodeType===Node.TEXT_NODE){parent.appendChild(document.createTextNode(node.textContent||''));return;}
    const tag=node.nodeType===Node.ELEMENT_NODE?node.tagName.toLowerCase():'';
    if(tag==='b'||tag==='br'){
      const clean=document.createElement(tag);if(tag!=='br')[...node.childNodes].forEach(child=>append(child,clean));parent.appendChild(clean);return;
    }
    if(node.nodeType===Node.ELEMENT_NODE)parent.appendChild(document.createTextNode(node.outerHTML));
  };
  [...template.content.childNodes].forEach(node=>append(node,safe));
  t.replaceChildren(safe);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>t.classList.remove('show'), 3600);
}

// Infer a starting category from a name/detail's words — a light, non-blocking
// default the category pills open with; the person always stays free to change it.
// Promoted from onboarding so the shared add-person form and onboarding both use it.
function hearthInferCat(name='', detail=''){
  const text=((name||'')+' '+(detail||'')).toLowerCase();
  if(/mom|mother|dad|father|grandma|grandpa|sister|brother|cousin|aunt|uncle|family/.test(text)) return 'family';
  if(/mentor|professor|teacher|coach|bishop|leader/.test(text)) return 'mentors';
  if(/client|coworker|boss|manager|partner|investor|professional/.test(text)) return 'professional';
  if(/date|girlfriend|boyfriend|crush|wife|husband|fianc/.test(text)) return 'special';
  return 'friends';
}

// Shared category-pill renderer for the add-person capture form and the edit-person sheet.
// mode: 'edit' (drives checkEditSave) or 'personForm' (drives the shared form's onChange).
/* mode: 'edit' | 'personForm' | 'onboarding'. Onboarding passes
   {selected, onSelect} and gets one unified chip — no color dots, no category
   creator — because a first run should ask one question, not offer a system. */
function renderCatPills(container, mode, opts){
  container.innerHTML='';
  const onboarding = mode==='onboarding';
  const options = opts||{};
  const selectedKey = onboarding ? options.selected : (mode==='edit' ? selectedEditCat : selectedPersonCat);
  Object.entries(CATEGORIES).forEach(([key,label])=>{
    const b=document.createElement('button');
    b.type='button';
    b.className='cat-pill'+(key===selectedKey?' sel':'');
    /* Which pill is chosen was carried by the `sel` class alone — that is colour-only
       meaning, which AGENTS.md forbids and which leaves the choice unreadable to
       VoiceOver. Set here, in the one component every surface uses, so onboarding, the
       add-person form and the edit sheet cannot drift apart on it. */
    b.setAttribute('aria-pressed', key===selectedKey ? 'true' : 'false');
    // The identity of the category, so callers updating selection in place can find the
    // right pill without matching on its visible text — two categories may share a label.
    b.dataset.catKey=key;
    // custom categories get a small color dot + a long-press/× to remove
    if(isCustomCat(key) && !onboarding){
      const cc=CAT_COLORS[key];
      b.innerHTML=`<span class="cat-dot" style="background:${cc.solid}"></span>${label}<span class="cat-del" title="Remove">×</span>`;
      b.querySelector('.cat-del').onclick=(e)=>{
        e.stopPropagation();
        if(confirm(`Remove the "${label}" category? People in it become uncategorized.`)){
          deleteCustomCategory(key);
          if(selectedPersonCat===key) selectedPersonCat=null;
          if(selectedEditCat===key) selectedEditCat=null;
          renderCatPills(container, mode);
          if(mode==='edit') checkEditSave();
          if(mode==='personForm' && typeof personFormOnChange==='function') personFormOnChange();
          if(typeof renderPeople==='function') renderPeople();
        }
      };
    } else {
      b.textContent=label;
    }
    b.onclick=()=>{
      if(onboarding){
        renderCatPills(container, mode, Object.assign({}, options, {selected:key}));
        if(typeof options.onSelect==='function') options.onSelect(key);
        return;
      }
      if(mode==='edit'){
        selectedEditCat=key;
      } else {
        selectedPersonCat=key;
        personFormCatTouched=true;
      }
      renderCatPills(container, mode);
      if(mode==='edit') checkEditSave();
      if(mode==='personForm' && typeof personFormOnChange==='function') personFormOnChange();
    };
    container.appendChild(b);
  });
  /* The "+ New" pill used to be withheld from onboarding, which made the one screen that
     asks who someone is to you the one screen that could not name a relationship Hearth
     had not thought of. It is the same creator everywhere. Onboarding only names what it
     makes, because "+ New" beside a row of categories does not say new what. */
  const add=document.createElement('button');
  add.type='button';
  add.className='cat-pill cat-pill-new';
  add.textContent=onboarding?'+ New category':'+ New';
  add.onclick=()=>openCatCreator(container, mode, options);
  container.appendChild(add);
}

// Inline creator: a name field + a row of warm color swatches.
function openCatCreator(container, mode, opts){
  const options=opts||{};
  const onboarding = mode==='onboarding';
  // don't stack two creators
  if(container.parentNode.querySelector('.cat-creator')) return;
  const box=document.createElement('div');
  box.className='cat-creator';
  box.innerHTML=`
    <input class="cat-creator-name" placeholder="Category name — e.g. Youth group" maxlength="24">
    <div class="cat-creator-label">Pick a color</div>
    <div class="cat-creator-swatches"></div>
    <div class="cat-creator-actions">
      <button class="cat-creator-cancel">Cancel</button>
      <button class="cat-creator-save" disabled>Add category</button>
    </div>`;
  container.parentNode.insertBefore(box, container.nextSibling);
  let chosen=0;
  const sw=box.querySelector('.cat-creator-swatches');
  CUSTOM_PALETTE.forEach((p,i)=>{
    const s=document.createElement('button');
    s.className='cat-swatch'+(i===0?' sel':'');
    s.style.background=`linear-gradient(135deg, ${p.solid}, ${p.soft})`;
    s.title=p.name;
    s.onclick=()=>{ chosen=i; sw.querySelectorAll('.cat-swatch').forEach(x=>x.classList.remove('sel')); s.classList.add('sel'); };
    sw.appendChild(s);
  });
  const nameEl=box.querySelector('.cat-creator-name');
  const saveEl=box.querySelector('.cat-creator-save');
  nameEl.oninput=()=>{ saveEl.disabled=!nameEl.value.trim(); };
  box.querySelector('.cat-creator-cancel').onclick=()=>box.remove();
  saveEl.onclick=()=>{
    const key=addCustomCategory(nameEl.value, chosen);
    box.remove();
    /* Onboarding holds its selection on the person, not in this file's module state, so
       the new category is handed back the same way a tapped pill is — chosen, and saved
       onto the person by the caller. */
    if(onboarding){
      renderCatPills(container, mode, Object.assign({}, options, key?{selected:key}:{}));
      if(key && typeof options.onSelect==='function') options.onSelect(key);
      return;
    }
    if(key){
      if(mode==='edit') selectedEditCat=key; else { selectedPersonCat=key; personFormCatTouched=true; }
    }
    renderCatPills(container, mode);
    if(mode==='edit') checkEditSave();
    if(mode==='personForm' && typeof personFormOnChange==='function') personFormOnChange();
  };
  setTimeout(()=>nameEl.focus(), 50);
}

/* ── Shared add-person capture form ──
   One form, reused by My Folks' "Add someone" and onboarding's "Add someone" step.
   Owns: contact picking, name, category pills, phone, and a voice/text "what Hearth
   should remember" field. Does NOT own a submit button or header copy — each caller
   keeps its own footer, exactly like the old openAdd()/openSpark() each rendered
   category pills into a sub-container while owning their own save button.
   Single-instance module state is safe here (only one form is ever visible at a time),
   consistent with how selectedEditCat already works for the edit-person sheet. */
let selectedPersonCat = null;
let personFormCatTouched = false;
let personFormPhoto = null;
let personFormContactRecord = null;
let personFormEmail = '';
let personFormOnChange = null; // the mounted form's onChange, for callers outside its closure (photo picking)
// Gentle starters for "What Hearth should remember" — tapping one drops a prompt
// into the textarea to finish. Dates have their own section, so no birthday chip here.
const PERSON_FORM_HINTS = ["Favorite drink?","A snack they love?","A restaurant they love?","What they're into?","Where you met?"];

/* Renders the shared capture form into `container`. `ids` lets a caller override any field's
   element id, for a caller that has something outside this function depending on a specific
   one. The old onboarding was that caller and is gone; the option stays because it costs a
   default and is the only way a second mount of this form could ever coexist with the first.
   Returns a small controller: {getValues(), focusName()}. */
function renderPersonCaptureForm(container, opts={}){
  if(!container){
    return { getValues:()=>({name:'',cat:null,phone:'',email:'',detail:'',photo:null,dates:[]}), focusName(){} };
  }
  const { initial={}, onChange, ids={} } = opts;
  const nameId=ids.name||'personFormName';
  const catId=ids.cat||'personFormCatGrid';
  const phoneId=ids.phone||'personFormPhone';
  const detailId=ids.detail||'personFormDetail';
  const datesListId=ids.datesList||'personFormDatesList';
  const datesAddId=ids.datesAdd||'personFormDatesAdd';
  const hintsId=ids.hints||'personFormHints';

  selectedPersonCat = initial.cat || hearthInferCat(initial.name||'', initial.detail||'') || 'friends';
  personFormCatTouched = !!initial.cat;
  personFormPhoto = initial.photo || null;
  personFormContactRecord = initial.contactRecord || null;
  personFormEmail = initial.email || '';

  const photoStyle = personFormPhoto ? ` style="background-image:url('${personFormPhoto}')"` : '';
  container.innerHTML = `
    <button type="button" class="contacts-btn ui" id="personFormContactsBtn">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="width:17px;height:17px;flex-shrink:0"><circle cx="12" cy="8" r="3.2"/><path d="M5.5 19 a6.5 6.5 0 0 1 13 0"/></svg> Choose from contacts
    </button>
    <div class="or-divider ui"><span>or add by hand</span></div>
    <div class="field ui" style="display:flex;flex-direction:column;align-items:center">
      <button type="button" class="photo-pick${personFormPhoto?' has-photo':''}" id="personFormPhotoPick" aria-label="Add a photo"${photoStyle}>
        <span class="pp-plus">+</span>
      </button>
      <div style="font-family:'Figtree',sans-serif;font-size:0.6875rem;color:var(--faint);margin-top:6px">Add a photo (optional)</div>
    </div>
    <div class="field ui">
      <label>Their name</label>
      <input id="${nameId}" placeholder="e.g. Alex" value="${escapeHtml(initial.name||'')}">
    </div>
    <div class="field ui">
      <label>Who are they to you?</label>
      <div class="cat-pills" id="${catId}"></div>
    </div>
    <div class="field ui">
      <label>Phone <span style="text-transform:none;letter-spacing:0;color:var(--faint)">(optional)</span></label>
      <input id="${phoneId}" type="tel" placeholder="Phone number" value="${escapeHtml(initial.phone||'')}">
    </div>
    <div class="field ui">
      <label>Important dates <span style="text-transform:none;letter-spacing:0;color:var(--faint)">(optional)</span></label>
      <div id="${datesListId}"></div>
      <div class="cover-adds">
        <button class="cover-add" type="button" id="${datesAddId}">+ Add a date</button>
      </div>
    </div>
    <div class="field ui">
      <label>What Hearth should remember <span style="text-transform:none;letter-spacing:0;color:var(--faint)">(optional)</span></label>
      <textarea class="ob-textarea" id="${detailId}" placeholder="Hold the hearth button or write it here.">${escapeHtml(initial.detail||'')}</textarea>
      <div class="pf-hints" id="${hintsId}"></div>
    </div>`;

  const nameEl=document.getElementById(nameId);
  const phoneEl=document.getElementById(phoneId);
  const detailEl=document.getElementById(detailId);
  const catEl=document.getElementById(catId);
  const contactsBtn=document.getElementById('personFormContactsBtn');
  const datesListEl=document.getElementById(datesListId);
  const datesAddBtn=document.getElementById(datesAddId);
  const hintsEl=document.getElementById(hintsId);

  function getValues(){
    return {
      name: nameEl ? nameEl.value.trim() : '',
      cat: selectedPersonCat,
      phone: phoneEl ? phoneEl.value.trim() : '',
      email: personFormEmail || '',
      detail: detailEl ? detailEl.value.trim() : '',
      photo: personFormPhoto || null,
      dates: readDateRows().filter(d=>d.occ && d.when),
      contactRecord: personFormContactRecord
    };
  }
  function fireChange(){ if(typeof onChange==='function') onChange(getValues()); }
  personFormOnChange = fireChange;

  /* Important-date rows: occasion + native date + a small remove ×, matching p.dates' {occ,when}. */
  function readDateRows(){
    if(!datesListEl) return [];
    return Array.from(datesListEl.querySelectorAll('.pf-date-row')).map(row=>({
      occ: (row.querySelector('.pf-date-occ')?.value||'').trim(),
      when: row.querySelector('.pf-date-when')?.value||''
    }));
  }
  function hasDateRow(occ, when){
    return readDateRows().some(d=>d.occ.toLowerCase()===String(occ||'').toLowerCase() && d.when===String(when||''));
  }
  function addDateRow(occ='', when='', o={}){
    if(!datesListEl) return null;
    const row=document.createElement('div');
    row.className='pf-date-row';
    const occInput=document.createElement('input');
    occInput.className='pf-date-occ'; occInput.placeholder='Birthday, anniversary…'; occInput.value=occ;
    occInput.setAttribute('aria-label','Occasion');
    const whenInput=document.createElement('input');
    whenInput.className='pf-date-when'; whenInput.type='date'; whenInput.value=when;
    whenInput.setAttribute('aria-label','Date');
    const del=document.createElement('button');
    del.type='button'; del.className='cat-del'; del.textContent='×';
    del.setAttribute('aria-label','Remove this date');
    del.onclick=()=>{ row.remove(); fireChange(); };
    occInput.addEventListener('input', fireChange);
    whenInput.addEventListener('input', fireChange);
    whenInput.addEventListener('change', fireChange);
    row.append(occInput, whenInput, del);
    datesListEl.appendChild(row);
    if(!o.silent) fireChange();
    return row;
  }
  (Array.isArray(initial.dates)?initial.dates:[]).forEach(dt=>{
    if(dt && (dt.occ || dt.when)) addDateRow(String(dt.occ||''), String(dt.when||''), {silent:true});
  });
  if(datesAddBtn) datesAddBtn.onclick=()=>{
    const row=addDateRow();
    const occ=row && row.querySelector('.pf-date-occ');
    if(occ) occ.focus();
  };

  /* Spoken or typed dates ("her birthday is May 3rd") flow into a date row automatically. */
  let dateToastShown=false;
  const autoAddedDateKeys=new Set();
  function scanDetailForDates(){
    if(!detailEl || typeof hearthDetectDatesInText!=='function') return;
    hearthDetectDatesInText(detailEl.value).forEach(dt=>{
      const key=dt.occ.toLowerCase()+'|'+dt.when;
      if(autoAddedDateKeys.has(key) || hasDateRow(dt.occ, dt.when)) return;
      autoAddedDateKeys.add(key);
      addDateRow(dt.occ, dt.when, {silent:true});
      fireChange();
      if(!dateToastShown){
        dateToastShown=true;
        showToast(`Saved ${formatDate(dt.when)} as their ${dt.occ.toLowerCase()} — check it below.`);
      }
    });
  }

  function suggestCatIfNeeded(){
    if(personFormCatTouched) return;
    const suggested = hearthInferCat(nameEl?nameEl.value:'', detailEl?detailEl.value:'') || 'friends';
    if(suggested!==selectedPersonCat){ selectedPersonCat=suggested; renderCatPills(catEl, 'personForm'); }
  }

  if(nameEl) nameEl.addEventListener('input', ()=>{ suggestCatIfNeeded(); fireChange(); });
  if(phoneEl) phoneEl.addEventListener('input', fireChange);
  if(detailEl) detailEl.addEventListener('input', ()=>{ suggestCatIfNeeded(); scanDetailForDates(); fireChange(); });
  if(catEl) renderCatPills(catEl, 'personForm');

  /* Suggestion chips: tapping one drops a starter into the textarea to finish in
     their own words (a direct tap, so focusing the field here is expected). */
  if(hintsEl && detailEl){
    PERSON_FORM_HINTS.forEach(h=>{
      const chip=document.createElement('button');
      chip.type='button'; chip.className='hint-chip'; chip.textContent=h;
      chip.onclick=()=>{
        const starter=h.replace(/\?+$/,'')+': ';
        if(!detailEl.value.includes(starter.trim())){
          detailEl.value = detailEl.value.trim() ? detailEl.value.replace(/\s*$/,'')+'\n'+starter : starter;
          detailEl.dispatchEvent(new Event('input',{bubbles:true}));
        }
        detailEl.focus();
        try{ detailEl.selectionStart=detailEl.selectionEnd=detailEl.value.length; }catch(e){}
      };
      hintsEl.appendChild(chip);
    });
  }

  const photoEl=document.getElementById('personFormPhotoPick');
  if(photoEl) photoEl.onclick=()=>pickFormPhoto();

  if(contactsBtn){
    contactsBtn.onclick = async ()=>{
      const picked = await hearthNativePickContact();
      if(!picked){
        showToast('Add them by hand below — just a name is enough to start.');
        if(nameEl) setTimeout(()=>nameEl.focus(), 60);
        return;
      }
      const name = Array.isArray(picked.name) ? picked.name[0] : (picked.name||'');
      const phone = Array.isArray(picked.tel) ? picked.tel[0] : (picked.tel||'');
      const email = Array.isArray(picked.email) ? picked.email[0] : (picked.email||'');
      if(nameEl && name) nameEl.value=name;
      if(phoneEl && phone) phoneEl.value=phone;
      if(email) personFormEmail=email;
      if(picked._detail && detailEl && !detailEl.value.trim()) detailEl.value=picked._detail;
      (picked._dates||[]).forEach(date=>{ if(!hasDateRow(date.occ,date.when)) addDateRow(date.occ,date.when,{silent:true}); });
      personFormContactRecord=picked._contact||null;
      if(picked._photo){
        const safePhoto=hearthSafeMediaURL(picked._photo);
        if(safePhoto && photoEl){
          personFormPhoto=safePhoto;
          photoEl.style.backgroundImage=`url('${safePhoto}')`;
          photoEl.classList.add('has-photo');
        }
      }
      suggestCatIfNeeded();
      fireChange();
    };
  }

  return {
    getValues,
    focusName(){ if(nameEl) nameEl.focus(); }
  };
}

let addPersonFormController = null;
// `initial` prefills the form — used when a voice capture proposes someone, so
// the suggestion lands in the real add-person flow instead of a second one.
function openAddPerson(initial){
  document.getElementById('overlay').classList.add('show');
  document.getElementById('addPersonSheet').classList.add('show');
  addPersonFormController = renderPersonCaptureForm(document.getElementById('addPersonFormMount'), {
    initial: (initial && typeof initial==='object') ? initial : {},
    onChange: syncAddPersonSaveBtn
  });
  syncAddPersonSaveBtn();
  // No auto-focus: the keyboard should never rise until the user taps a field.
}
function syncAddPersonSaveBtn(){
  const btn=document.getElementById('addPersonSaveBtn');
  if(!btn || !addPersonFormController) return;
  btn.disabled = !addPersonFormController.getValues().name;
}
function saveAddPerson(){
  if(!addPersonFormController) return;
  const values = addPersonFormController.getValues();
  const {name, cat, phone, email, detail, photo, dates, contactRecord} = values;
  if(!name) return;
  const existing = hearthFindLikelyDuplicate(values, PEOPLE);
  if(existing){ openDuplicatePersonSheet(values, existing); return; }

  /* Everything this form knows that the lifecycle has no opinion about. Passed through rather
     than assembled into a record here, because the roster is the lifecycle's to write. */
  const attributes = {
    cat, intent: 'spark',
    details: detail ? [detail] : [], dates: Array.isArray(dates) ? dates : [],
    photo: photo || null,
    contactId:contactRecord?.contactId||'',contactPhones:contactRecord?.contactPhones||[],contactEmails:contactRecord?.contactEmails||[],contactUrls:contactRecord?.contactUrls||[],contactAddresses:contactRecord?.contactAddresses||[],contactOrganization:contactRecord?.contactOrganization||null,contactNote:contactRecord?.contactNote||'',contactBirthday:contactRecord?.contactBirthday||null
  };

  /* One road to the roster.

     This used to build the person and file it with `PEOPLE.unshift` followed by `save()`, whose
     answer it threw away — so a write that failed left somebody visible in My Folks who was not
     in storage, under a toast saying they had been saved. They survived until the next reload
     and then vanished, taking anything said about them in between. `insert` inside the lifecycle
     has always taken the person back out again when the write fails; the form simply was not
     asking it to.

     `allowNameMatch` is on because the duplicate question was already asked above, and asked
     harder: `hearthFindLikelyDuplicate` reaches the same `findExisting` with the contact, phone
     and email this form holds, where the lifecycle's own guard would see only a name. */
  const people = window.HearthIdentity?.people;
  if(people && typeof people.addPerson === 'function'){
    const result = people.addPerson({
      name,
      reason: 'Added by hand in My Folks.',
      provenance: { source: 'manual' },
      allowNameMatch: true,
      attributes
    });
    if(result?.reason === 'possible_duplicate'){
      const candidate = PEOPLE.find(p => String(p.id) === String(result.candidates?.[0]?.personId));
      if(candidate){ openDuplicatePersonSheet(values, candidate); return; }
    }
    if(!result?.ok){
      // Never a toast saying someone was saved when they were not.
      showToast('Hearth could not save that just now. Nothing was added.');
      return;
    }
  } else {
    // No identity stack in this build: the older direct write, which is better than no way in.
    PEOPLE.unshift({
      id: nextId++, name, meta: CATEGORIES[cat] || "Someone who matters",
      phone: phone || '', email: email || '',
      createdAt: new Date().toISOString(),
      ...attributes
    });
    if(save() === false){
      PEOPLE.shift();
      showToast('Hearth could not save that just now. Nothing was added.');
      return;
    }
  }

  closeSheet();
  renderPeople();
  showToast(`<b>${name}</b> is one of your people now.`);
}

/* Time-of-day: greeting word + day/night theme.
   First launch defaults to night (Hearth's primary look); 'auto' remains
   available as an explicit choice from Settings for anyone who wants it. */
let themePref = (function(){ try{ return localStorage.getItem('fireside_theme')||'night'; }catch(e){ return 'night'; } })();
function applyTimeOfDay(){
  const h = new Date().getHours();
  let word, autoTheme;
  if(h < 12){ word="Morning"; autoTheme="day"; }
  else if(h < 17){ word="Afternoon"; autoTheme="day"; }
  else { word="Evening"; autoTheme="night"; }
  const gw=document.getElementById('greetWord'); if(gw) gw.textContent=word;
  const hg=document.getElementById('hearthGreet'); if(hg) hg.textContent='Good '+word.toLowerCase();
  const theme = (themePref==='auto') ? autoTheme : themePref;
  document.body.setAttribute('data-theme', theme);
  // reflect current state in the You toggle if present
  syncThemeToggle(theme);
}
function setTheme(pref){
  themePref = pref;
  try{ localStorage.setItem('fireside_theme', pref); }catch(e){}
  applyTimeOfDay();
}
function syncThemeToggle(activeTheme){
  document.querySelectorAll('.theme-opt').forEach(b=>{
    b.classList.toggle('sel', b.dataset.pref===themePref);
  });
}
applyTimeOfDay();
setInterval(applyTimeOfDay, 60000);

/* `HEARTH_STAGES`, `hearthStage` and `checkHearthMilestone` stood here: four tiers — "A
   new hearth" through "A radiant hearth" — awarded by counting people tended and memories
   saved per month, and announced once each as a toast.

   Nothing called any of it, which is the only reason it never shipped. It is deleted
   rather than left because a monthly memory quota is a streak wearing warmer words, and
   Hearth does not gamify care or reward app opens. Someone finding four unused tiers and
   a `checkHearthMilestone` would reasonably assume they were meant to run. See
   docs/DECISIONS.md, 2026-08-19. */
let fsMode='day', fsPersonName=null;
function setHearthCaptureStage(stage){
  const review=document.getElementById('hearthCapture');
  if(!review) return;
  review.classList.toggle('confirming', stage==='review');
}
/* Manual typing and consequential agent drafts use the existing review boundary. This
   sheet never starts speech and is not a Hearth destination. */
function openHearthReview(mode, personName){
  fsMode = mode || 'day';
  fsPersonName = personName || null;
  const capture=document.getElementById('hearthCapture');
  if(!capture) return;
  const title=document.getElementById('memoryReviewTitle');
  if(title) title.textContent=(fsMode==='person'||fsMode==='followup')&&fsPersonName
    ? `Remember something about ${fsPersonName}`
    : 'Add a memory';
  const rest=document.getElementById('fsRest');
  if(rest) rest.textContent = (fsMode==='person' || fsMode==='followup')
    ? "Whatever you'd want to remember about them."
    : "Whatever you'd want Hearth to hold onto.";
  const text=document.getElementById('fsText');
  if(text){
    text.value='';
    text.setAttribute('placeholder', (fsMode==='person'||fsMode==='followup') ? `Type about ${fsPersonName}, whenever you're ready…` : 'Type a line, whenever you\'re ready…');
  }
  const ref=document.getElementById('fsReflect'); if(ref){ref.classList.remove('show'); ref.innerHTML='';}
  setHearthCaptureStage('compose');
  document.getElementById('overlay')?.classList.add('show');
  capture.classList.add('show');
  capture.setAttribute('aria-hidden','false');
}
function closeHearthReview(){
  const capture=document.getElementById('hearthCapture');
  if(capture){capture.classList.remove('show','confirming'); capture.setAttribute('aria-hidden','true');}
  document.getElementById('overlay')?.classList.remove('show');
  setHearthCaptureStage(null);
}
function fsReflection(text){
  const names = detectMentioned(text);
  const storyCount = savedMemoryRecords().length;
  if(names.length){
    const n = names[0];
    return `${n} again — they keep showing up in your story. That says something.`;
  }
  if(storyCount>=3) return `That's a few nights running now. You're building a real habit of noticing.`;
  return `Thanks for telling the Hearth. It's good to slow down and look at your day.`;
}
function fsFollowUp(text){
  const opts = [
    "Anything you want to do about it this week?",
    "Who do you want to carry into tomorrow?",
    "Is there someone here worth reaching out to?",
    "What would make tomorrow feel good?",
  ];
  return opts[Math.floor(Math.random()*opts.length)];
}
// mentions of EXISTING people (for reflection)
function detectMentioned(text){
  if(!text) return [];
  const lower=text.toLowerCase();
  return PEOPLE.filter(p=>lower.includes(p.name.toLowerCase().split(' ')[0])).map(p=>p.name.split(' ')[0]);
}


// Name detection — finds capitalized words near social verbs that aren't already embers.
// (In the full app this is the LLM digesting your spoken story.)
function detectNewNames(text){
  if(!text) return [];
  const existing = new Set(PEOPLE.map(p=>p.name.toLowerCase()));
  const stop = new Set(['I','The','A','My','We','He','She','They','It','And','But','So','Then','Today','Yesterday','Tomorrow','Met','Saw','This','That','Had','Went','Was','Were','Really','Just']);
  const found = [];
  // names following social cues like "met", "with", "saw", "named", "this guy/girl"
  const re = /\b(?:met|with|saw|named|to|and)\s+([A-Z][a-z]+)/g;
  let m;
  while((m = re.exec(text))){
    const name = m[1];
    if(stop.has(name)) continue;
    if(existing.has(name.toLowerCase())) continue;
    if(!found.includes(name)) found.push(name);
  }
  return found.slice(0,3);
}
function showDetectedSparks(names){
  detectedQueue = names.slice();
  nextDetectedSpark();
}
let detectedQueue = [];
function nextDetectedSpark(){
  if(!detectedQueue.length){ showToast('Saved to Hearth.'); return; }
  const name = detectedQueue.shift();
  document.getElementById('detectName').textContent = name;
  document.getElementById('detectSheet').dataset.name = name;
  document.getElementById('overlay').classList.add('show');
  document.getElementById('detectSheet').classList.add('show');
}
function addDetectedSpark(){
  const name = document.getElementById('detectSheet').dataset.name;
  PEOPLE.unshift({id:nextId++, name, cat:null, meta:"New connection · from your story", intent:"spark",

    details:[], dates:[], photo:null, createdAt:new Date().toISOString()});
  save();
  renderPeople();
  document.getElementById('detectSheet').classList.remove('show');
  showToast(`<b>${name}</b> is now a person at your Hearth.`);
  setTimeout(nextDetectedSpark, 400);
}
function dismissDetectedSpark(){
  document.getElementById('detectSheet').classList.remove('show');
  setTimeout(nextDetectedSpark, 300);
}
/* `commitFeedback` stood here — a third way to answer "how did it go", on a good/okay/not
   scale that no screen ever offered. It had no caller anywhere in the app or the markup.
   The two live answers are `answerIntention` and `answerReachOutPlan`, which share their
   wording deliberately. */
function eventReflect(ts, kind){
  const ev=EVENTS.find(e=>String(e.ts)===String(ts)); if(!ev) return;
  ev.reflected=true;
  if(kind==='good'){ ev.people.forEach(id=>{const p=PEOPLE.find(x=>x.id===id); if(p) tend(p);}); }
  saveExtras(); save();
  renderHearth(); renderPeople();
  showToast(kind==='good' ? 'Warmth all around. Kept.' : 'Noted.');
}

// A gentle reflective header line for the week, rotating weekly.
function weeklyLine(){
  const lines=[
    "Here's the shape of your week.",
    "A look back at your week.",
    "What this week held, gently.",
    "Your week, remembered.",
  ];
  const wk=Math.floor(Date.now()/(7*86400000));
  return lines[wk % lines.length];
}


function memoryVisible(m){ return !(m && m.tone==='hard' && !m.detailed); }
function personMemories(p){
  if(window.HearthMemories && p) return window.HearthMemories.forPerson(p.id).filter(memoryVisible);
  return ((p&&p.memories)||[]).filter(memoryVisible).sort((a,b)=>(b.ts||0)-(a.ts||0));
}
function savedMemoryRecords(){
  if(window.HearthMemories) return window.HearthMemories.all();
  return (STORIES||[]).map(s=>({...s,ts:s.ts||(s.date?new Date(`${s.date}T00:00:00`).getTime():0)})).sort((a,b)=>(b.ts||0)-(a.ts||0));
}
function memoryDateLabel(ts){
  if(!ts) return 'Saved memory';
  const d=new Date(ts);
  return d.toLocaleDateString(undefined,{month:'short',day:'numeric'});
}
function shortText(s, n=112){
  s=String(s||'').trim();
  return s.length>n ? s.slice(0,n-1)+'…' : s;
}
function collectMemoryItems(){
  if(window.HearthMemories) return window.HearthMemories.all().map(m=>{
    const p=(m.personIds||[]).length===1 ? PEOPLE.find(person=>String(person.id)===String(m.personIds[0])) : null;
    return {kind:m.scope==='group'?'group-memory':(p?'person-memory':'hearth-story'),p,m,ts:m.ts||0,text:m.text||'A moment kept warm.'};
  });
  let items=[];
  PEOPLE.forEach(p=>{
    personMemories(p).forEach(m=>items.push({kind:'person-memory', p, m, ts:m.ts||0, text:m.text||'You showed up.'}));
  });
  (STORIES||[]).forEach(s=>{
    const ts=s.ts || (s.date ? new Date(s.date+'T00:00:00').getTime() : Date.now());
    items.push({kind:'hearth-story', ts, text:s.text||'A story told to Hearth.'});
  });
  return items.sort((a,b)=>(b.ts||0)-(a.ts||0));
}
let talesActiveTab='people';
function syncTalesTabs(){
  document.querySelectorAll('.tales-library-tab').forEach(btn=>{
    const active=btn.dataset.talesTab===talesActiveTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('.tales-library-panel').forEach(panel=>{
    const active=panel.dataset.talesPanel===talesActiveTab;
    panel.classList.toggle('active', active);
    panel.hidden=!active;
  });
}
function setTalesTab(tab){
  talesActiveTab=tab||'people';
  syncTalesTabs();
}
function filterTales(q){ renderTalesLibrary(q); }
function renderTalesLibrary(q){
  q=(q||document.getElementById('talesSearch')?.value||'').toLowerCase().trim();
  const hero=document.getElementById('talesHero');
  const bookList=document.getElementById('talesBookList');
  const storyList=document.getElementById('storyList');
  const circleBooks=document.getElementById('talesCircleBooks');
  const chapters=document.getElementById('talesChapters');

  const allItems=collectMemoryItems();
  const latestPersonItem=allItems.find(x=>x.p) || null;
  if(hero){
    if(latestPersonItem){
      const {p,m}=latestPersonItem, cc=catColors(p), mems=personMemories(p);
      const recentPlans=activePlans().filter(pl=>pl.personId===p.id).length;
      const attached=(m.people||m.attachedTo||[]).length>1 ? 'Shared memory' : 'Personal memory';
      const photo = m.photo ? `<img src="${m.photo}" alt="Memory photo">` : (p.photo ? `<img src="${p.photo}" alt="${escapeHtml(p.name)}">` : `<div class="tales-photo-fallback" style="--pc:${cc.c1}">A moment kept warm</div>`);
      hero.innerHTML=`<div class="tales-feature-card" onclick="openPerson(${p.id})">
        <div class="tales-kicker">Library showcase</div>
        <div class="tales-feature-grid">
          <div class="tales-photo-card">${photo}</div>
          <div class="tales-feature-copy">
            <div class="tales-feature-quote">${escapeHtml(p.name.split(' ')[0])}'s book is glowing.</div>
            <div class="tales-feature-body">“${escapeHtml(shortText(m.text||'You showed up.',132))}”</div>
            <div class="tales-feature-meta"><span>${escapeHtml(attached)}</span><span>${mems.length} saved moments</span><span>${recentPlans?recentPlans+' tending':'no plan yet'}</span></div>
            <div class="tales-feature-cta">Open ${escapeHtml(p.name.split(' ')[0])}'s memory book →</div>
          </div>
        </div>
      </div>`;
    } else {
      hero.innerHTML=`<div class="tales-feature-card" onclick="go('circle')">
        <div class="tales-kicker">Library showcase</div>
        <div class="tales-feature-grid">
          <div class="tales-photo-card"><div class="tales-photo-fallback" style="--pc:var(--ember)">Your first story</div></div>
          <div class="tales-feature-copy">
            <div class="tales-feature-quote">Books live with people.</div>
            <div class="tales-feature-body">Tell Hearth how it went after you show up, and this shelf begins to fill.</div>
            <div class="tales-feature-meta"><span>${peopleCountLabel(activePeopleCount())}</span><span>${activePlans().length} planned</span><span>private by default</span></div>
            <div class="tales-feature-cta">Open My Folks →</div>
          </div>
        </div>
      </div>`;
    }
  }

  if(bookList){
    const people=PEOPLE.filter(p=>{
      if(!q) return true;
      const hay=[p.name,p.meta,p.why,CATEGORIES[p.cat],...(p.details||[]),...personMemories(p).map(m=>m.text)].join(' ').toLowerCase();
      return hay.includes(q);
    });
    const bookCard = (p)=>{
      const cc=catColors(p), mems=personMemories(p), latest=mems[0];
      const rawDays=daysSinceContact(p);
      const days=Number.isFinite(rawDays)?Math.floor(rawDays):null;
      const rec=Number.isFinite(days)&&days<=3;
      const contactLine=softRecencyPhrase(days);
      const meta = `${mems.length} saved moment${mems.length===1?'':'s'} · ${contactLine}`;
      return `<div class="tales-book ${rec?'recent':''}" style="--cat:${cc.solid};--cat-soft:${cc.soft};--cat-light:${cc.light}" onclick="openPerson(${p.id})">
        <div class="tales-book-head">
          <div class="avatar sm" style="${avatarBG(p,cc)}">${avatarInner(p)}</div>
          <div><div class="tales-book-name">${escapeHtml(p.name)}</div><div class="tales-book-meta">${escapeHtml(meta)}</div></div>
        </div>
        <div class="tales-book-snippet">${latest ? 'Latest: “'+escapeHtml(shortText(latest.text,92))+'”' : 'No memories yet. The first saved moment will begin this book.'}</div>
      </div>`;
    };
    if(!people.length){
      bookList.innerHTML = `<div class="tales-empty">No books match that search. Try a name, memory, or chapter.</div>`;
    } else {
      const order=[...Object.keys(CATEGORIES),'_other'];
      bookList.innerHTML = order.map(key=>{
        const group=people.filter(p=> key==='_other' ? (!p.cat || !CATEGORIES[p.cat]) : p.cat===key);
        if(!group.length) return '';
        const cc=CAT_COLORS[key]||CAT_COLORS._default;
        const label=key==='_other'?'Other people':CATEGORIES[key];
        return `<div class="tales-book-section" style="--cat:${cc.solid};--cat-soft:${cc.soft};--cat-light:${cc.light}">
          <div class="tales-book-section-head">
            <span class="tales-book-section-dot"></span>
            <span class="tales-book-section-title">${escapeHtml(label)}</span>
            <span class="tales-book-section-count">${group.length}</span>
          </div>
          ${group.map(bookCard).join('')}
        </div>`;
      }).join('');
    }
  }

  if(storyList){
    const filtered=allItems.filter(it=>{
      if(!q) return true;
      const personText=it.p ? `${it.p.name} ${it.p.meta} ${CATEGORIES[it.p.cat]||''}` : '';
      return `${personText} ${it.text}`.toLowerCase().includes(q);
    }).slice(0,10);
    storyList.innerHTML = filtered.length ? filtered.map(it=>{
      if(it.p){
        const first=it.p.name.split(' ')[0];
        return `<div class="tales-memory" onclick="openPerson(${it.p.id})">
          <div class="tm-top"><span class="tm-dot"></span><span>${escapeHtml(first)} · ${memoryDateLabel(it.ts)}</span></div>
          <div class="tm-body">${escapeHtml(shortText(it.text,150))}</div>
          <div class="tm-attach">Saved in ${escapeHtml(first)}'s Memory Book</div>
        </div>`;
      }
      return `<div class="tales-memory">
        <div class="tm-top"><span class="tm-dot"></span><span>Hearth story · ${memoryDateLabel(it.ts)}</span></div>
        <div class="tm-body">${escapeHtml(shortText(it.text,150))}</div>
        <div class="tm-attach">A story told to Hearth</div>
      </div>`;
    }).join('') : `<div class="tales-empty">No saved memories yet. After you show up for someone, Hearth can help you keep one sentence, a photo, or a voice note.</div>`;
  }

  if(circleBooks){
    const cats=Object.keys(CATEGORIES).map(key=>{
      const people=PEOPLE.filter(p=>p.cat===key);
      const memCount=people.reduce((n,p)=>n+personMemories(p).length,0);
      return {key,label:CATEGORIES[key],people,memCount};
    }).filter(x=>x.people.length);
    circleBooks.innerHTML = cats.map(c=>`<div class="circle-book">
      <div class="circle-title"><span>${escapeHtml(c.label)}</span><span class="tales-pill">${c.memCount} memories</span></div>
      <div class="circle-sub">A group-level memory shelf for this circle. Individual memories still stay with each person.</div>
      <div class="circle-people">${c.people.slice(0,5).map(p=>`<span class="mini-chip">${escapeHtml(p.name.split(' ')[0])}</span>`).join('')}</div>
    </div>`).join('');
  }

  if(chapters){
    let cards=[];
    const family=PEOPLE.filter(p=>p.cat==='family');
    if(family.length){ cards.push({title:'Family moments', sub:'Calls, photos, dinners, and stories that can live across more than one person’s book.', action:`openPerson(${family[0].id})`}); }
    (EVENTS||[]).slice(0,3).forEach(ev=>{
      const names=(ev.people||[]).map(id=>PEOPLE.find(p=>p.id===id)?.name.split(' ')[0]).filter(Boolean);
      cards.push({title:ev.name||'Shared moment', sub:`${names.length?names.join(', '):'People you care about'} · ${ev.when||'planned'}`, action:null});
    });
    if(!cards.length){ cards.push({title:'Your first shared moment', sub:'When one saved memory belongs to more than one person, Hearth can keep it here and inside each person’s book.', action:null}); }
    chapters.innerHTML = cards.map(c=>`<div class="chapter-card" ${c.action?`onclick="${c.action}"`:''}>
      <div class="chapter-title"><span>${escapeHtml(c.title)}</span><span>→</span></div>
      <div class="chapter-sub">${escapeHtml(c.sub)}</div>
    </div>`).join('');
  }
  syncTalesTabs();
}

/* ═══════════ The Journal ═══════════

   Your days, in Tales, where memory lives.

   Two things sit in one day, and the difference between them is the whole point. What
   Hearth already holds — a plan that stood, contact it was told about, a moment kept — is
   shown as what it is: records, in Hearth's words, never dressed up as the user's. What
   the user wrote is theirs, shown whole, and correctable.

   Nothing is written by looking. A day appears here because something already happened on
   it or because the user wrote about it; a day with neither is simply not in the list, and
   opening the app creates no entry anywhere.

   The composition is `js/domain/journal.js` › composeDay, which the agent's `get_day` also
   calls. One interpretation of a Tuesday, two readers. */

/* How contact was made, in the same words the agent uses, including the honest one. An
   unknown channel stays unknown: Hearth knows contact happened and does not know how, and
   saying "you saw them" would be inventing the part it was never told. */
function journalChannelLabel(channel){
  if(channel===null||channel===undefined) return 'contact of an unrecorded kind';
  return ({in_person:'in person', phone:'by phone', video:'by video', text:'by text', email:'by email', other:'some other way'})[channel] || 'contact of an unrecorded kind';
}

/* Where the words came from, in the user's terms rather than the field's. */
function journalSourceLabel(source){
  if(source==='spoken') return 'you told Hearth';
  if(source==='composed') return 'Hearth put this together';
  return 'you wrote this';
}

function journalDayLabel(day){
  const parts=String(day||'').split('-').map(Number);
  if(parts.length!==3||parts.some(n=>!Number.isFinite(n))) return String(day||'');
  const date=new Date(parts[0], parts[1]-1, parts[2]);
  const today=new Date(); today.setHours(0,0,0,0);
  const delta=Math.round((date.getTime()-today.getTime())/86400000);
  if(delta===0) return 'Today';
  if(delta===-1) return 'Yesterday';
  const sameYear=date.getFullYear()===today.getFullYear();
  return date.toLocaleDateString(undefined, sameYear
    ? {weekday:'long', month:'long', day:'numeric'}
    : {weekday:'long', month:'long', day:'numeric', year:'numeric'});
}

// Today, as the same date-only string an entry is stored under.
function journalToday(){
  const d=new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function journalPeopleLabel(ids){
  const names=(ids||[]).map(id=>(window.PEOPLE||[]).find(p=>String(p.id)===String(id))).filter(Boolean)
    .map(p=>String(p.name||'').split(' ')[0]).filter(Boolean);
  if(!names.length) return '';
  if(names.length===1) return names[0];
  if(names.length===2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0,-1).join(', ')} and ${names[names.length-1]}`;
}

function renderTalesJournal(q){
  const list=document.getElementById('talesJournalList');
  if(!list) return;
  const api=window.HearthJournalStore, store=window.HearthJournal;
  if(!api||!store){
    list.innerHTML='<div class="tj-empty">Hearth can’t keep a journal on this device.</div>';
    return;
  }
  const needle=String(q||'').toLowerCase().trim();
  const entries=store.active();
  const occurrences=window.HearthCalendarStack?.occurrences?.all?.()||[];
  const memories=window.HearthMemories?.all?.()||[];
  const days=api.daysWithContent({entries, occurrences, memories, limit:30});

  const cards=[];
  for(const day of days){
    const composed=api.composeDay({day, entries, occurrences, memories});
    if(!composed.ok||!composed.found) continue;

    const held=[];
    composed.interactions.forEach(o=>{
      const who=journalPeopleLabel(o.participantIds);
      held.push(`${who?who+' — ':''}${journalChannelLabel(o.channel)}${o.title?` · ${o.title}`:''}`);
    });
    composed.plans.forEach(o=>{
      const who=journalPeopleLabel(o.participantIds);
      held.push(`${o.title||'A plan'}${who?` with ${who}`:''}`);
    });
    composed.memories.forEach(m=>held.push(shortText(m.text||'A moment kept warm.',120)));

    const haystack=[day, journalDayLabel(day), ...held, ...composed.entries.map(e=>e.text)].join(' ').toLowerCase();
    if(needle && !haystack.includes(needle)) continue;

    const written=composed.entries.map(entry=>`<div class="tj-entry" data-journal-entry="${escapeHtml(entry.id)}">
        <div class="tj-entry-text">${escapeHtml(entry.text)}</div>
        <div class="tj-entry-meta"><span>${escapeHtml(journalSourceLabel(entry.provenance&&entry.provenance.source))}</span></div>
        <div class="tj-entry-actions"><button type="button" class="tj-action" data-journal-correct="${escapeHtml(entry.id)}">Put it right</button></div>
      </div>`).join('');

    /* Said plainly as what Hearth was told, never as the user's own account of the day.
       The heading is the promise the rest of the block has to keep. */
    const holding=held.length
      ? `<div class="tj-held"><div class="tj-held-label">What Hearth already had for this day</div>${held.map(line=>`<div class="tj-held-line">${escapeHtml(line)}</div>`).join('')}</div>`
      : '';

    cards.push(`<div class="tj-day">
      <div class="tj-day-head">
        <div class="tj-day-name">${escapeHtml(journalDayLabel(day))}</div>
        <button type="button" class="tj-write" data-journal-write="${escapeHtml(day)}">${written?'Add to this day':'Write about this day'}</button>
      </div>
      ${holding}
      ${written}
    </div>`);
  }

  if(!cards.length){
    list.innerHTML=needle
      ? '<div class="tj-empty">Nothing in your journal matches that yet.</div>'
      : '<div class="tj-empty">Your days will gather here — what Hearth already knows about them, and anything you want to add. Nothing is kept until you write it.</div>';
    return;
  }
  list.innerHTML=cards.join('');
}

/* ── Writing about a day, and putting one right ─────────────────────────────────
   Correcting records the new version first and retires the old one with it, in that
   order: if the write fails there is nothing to undo and what the user wrote is still
   standing, rather than the correction having quietly replaced nothing. */
let journalEditing=null;   // {entryId} while the sheet is correcting rather than writing

function openJournalEntry(day, entryId){
  const sheet=document.getElementById('journalEntrySheet'); if(!sheet) return;
  const field=document.getElementById('journalEntryDay');
  const text=document.getElementById('journalEntryText');
  const error=document.getElementById('journalEntryError');
  const title=document.getElementById('journalEntryTitle');
  const sub=document.getElementById('journalEntrySub');
  const save=document.getElementById('journalEntrySave');
  const existing=entryId?window.HearthJournal?.find?.(entryId):null;
  journalEditing=existing?{entryId:String(entryId)}:null;

  if(field) field.value=existing?existing.day:(day||journalToday());
  if(text) text.value=existing?existing.text:'';
  if(error) error.textContent='';
  if(title) title.textContent=existing?'Put this right':'Write about a day';
  if(sub) sub.textContent=existing
    ? 'Hearth keeps the corrected version and stops reading the old one back. Nothing you wrote is erased.'
    : 'Whatever you want to keep about it. Hearth holds it with the day, and you can change it later.';
  if(save) save.textContent=existing?'Save the correction':'Keep this';

  document.getElementById('overlay')?.classList.add('show');
  sheet.classList.add('show');
  sheet.removeAttribute('aria-hidden');
  try{ sheet.inert=false; }catch(e){}
  window.syncHiddenStates&&window.syncHiddenStates();
  requestAnimationFrame(()=>title?.focus({preventScroll:true}));
}

function closeJournalEntry(){
  const sheet=document.getElementById('journalEntrySheet');
  if(!sheet||!sheet.classList.contains('show')) return;
  sheet.classList.remove('show');
  sheet.setAttribute('aria-hidden','true');
  try{ sheet.inert=true; }catch(e){}
  journalEditing=null;
  if(!document.querySelector('.sheet.show')) document.getElementById('overlay')?.classList.remove('show');
  window.syncHiddenStates&&window.syncHiddenStates();
}

function hearthSaveJournalEntry(){
  const store=window.HearthJournal;
  const error=document.getElementById('journalEntryError');
  const say=message=>{ if(error) error.textContent=message; };
  if(!store){ say('Hearth can’t keep a journal on this device.'); return; }
  const day=String(document.getElementById('journalEntryDay')?.value||'').trim();
  const text=String(document.getElementById('journalEntryText')?.value||'').trim();
  if(!window.HearthJournalStore?.isDay?.(day)){ say('Choose the day this is about.'); return; }
  if(!text){ say('Write something first, and Hearth will keep it.'); return; }

  const original=journalEditing?store.find(journalEditing.entryId):null;
  const written=store.record({
    day, text,
    // The user typed this, here. Hearth stamps the channel it knows it used.
    provenance:{source:'written'},
    supersedes:original?original.id:null
  }, original?{replacing:[original.id]}:{});
  if(!written.ok){
    say(written.reason==='persistence_failed'
      ? 'Hearth couldn’t save that. Nothing was changed.'
      : 'Hearth couldn’t keep that one.');
    return;
  }
  if(original && written.entry.id!==original.id){
    const retired=store.supersede(original.id,{replacementId:written.entry.id});
    if(!retired.ok){ say('Hearth kept the new version but couldn’t retire the old one. Both are here.'); }
  }
  closeJournalEntry();
  renderTalesJournal();
  if(typeof showToast==='function') showToast(original?'Put right.':'Kept with the day.');
}

if(typeof document!=='undefined'){
  document.addEventListener('click', event=>{
    const write=event.target.closest?.('[data-journal-write]');
    if(write){ event.preventDefault(); openJournalEntry(write.getAttribute('data-journal-write')); return; }
    const correct=event.target.closest?.('[data-journal-correct]');
    if(correct){ event.preventDefault(); openJournalEntry(null, correct.getAttribute('data-journal-correct')); }
  });
}

if(typeof window!=='undefined'){
  window.renderTalesJournal=renderTalesJournal;
  window.openJournalEntry=openJournalEntry;
  window.closeJournalEntry=closeJournalEntry;
  window.hearthSaveJournalEntry=hearthSaveJournalEntry;
}

/* ── Answering an email, from the row that raised it ──────────────────────────────────

   The sheet is deliberately plain: who it is going to, the line being answered, the words,
   and one action. Which action depends on the only question that matters here — has this
   person approved these exact words — and that question is answered by
   `js/domain/email-reply.js`, never by this file. The sheet asks the runtime what is
   possible and draws that; it does not decide anything, and a button that appears here is
   a button the domain has already said would work.

   Two taps rather than one, on purpose. Approving is reading and agreeing; sending is the
   thing that leaves the device. Collapsing them would make the approval a formality
   attached to the send, which is the failure mode this whole phase exists to avoid. */
let emailReplyDraftId=null;

function hearthEmailReplyRuntime(){
  return typeof window.hearthEmailReplies==='function'?window.hearthEmailReplies():null;
}

function emailReplySheetElement(){ return document.getElementById('emailReplySheet'); }

/* Redrawn from the draft rather than from what the last render happened to leave behind, so
   an edit made anywhere — the box, a tool, a discard — reaches the screen the same way. */
function renderEmailReplySheet(){
  const sheet=emailReplySheetElement();
  if(!sheet||!sheet.classList.contains('show')) return;
  const runtime=hearthEmailReplyRuntime();
  const draft=runtime&&emailReplyDraftId?runtime.inspect(emailReplyDraftId):null;
  const body=document.getElementById('emailReplyBody');
  const state=document.getElementById('emailReplyState');
  const approve=document.getElementById('emailReplyApprove');
  const send=document.getElementById('emailReplySend');
  const discard=document.getElementById('emailReplyDiscard');
  if(!draft){
    if(state) state.textContent='This reply is no longer open.';
    if(approve) approve.hidden=true;
    if(send) send.hidden=true;
    if(discard) discard.hidden=true;
    return;
  }
  if(body&&document.activeElement!==body) body.value=draft.body;
  const sendable=runtime.drafts.sendable(draft.id);
  const sent=draft.status==='sent';
  const ready=sendable.ok;
  if(approve) approve.hidden=sent||ready;
  if(send) send.hidden=sent||!ready;
  if(discard) discard.hidden=sent;
  if(state){
    state.textContent=sent
      ? 'Sent. Hearth kept a note that you wrote to them.'
      : ready
        ? 'You approved these exact words. Nothing has gone yet.'
        : draft.approval
          ? 'You changed the wording, so this needs another look before it can go.'
          : draft.requiresUserInput
            ? 'Hearth left the middle to you — it does not know your answer.'
            : 'Nothing goes until you approve it.';
  }
}

/* Opening the sheet is the only place a draft is created, and creating one sends nothing.
   A target Hearth cannot resolve exactly says so and opens nothing, because a reply sheet
   addressed to nobody is a sheet that can only mislead. */
function openEmailReply(options){
  const runtime=hearthEmailReplyRuntime();
  if(!runtime){ if(typeof showToast==='function') showToast('Hearth can’t send email on this device.'); return; }
  const asked=options||{};
  /* A draft that already exists is shown rather than remade — the agent's own drafting tool
     creates one and then asks for it to be put in front of the user, and drafting it twice
     would leave an orphan behind and lose whatever they had already typed. */
  const existing=asked.draftId?runtime.inspect(asked.draftId):null;
  const created=existing
    ? {ok:true,draft:existing,context:null}
    : runtime.createDraft(asked);
  if(!created.ok){
    if(typeof showToast==='function') showToast(emailReplyRefusal(created.reason));
    return;
  }
  emailReplyDraftId=created.draft.id;
  const sheet=emailReplySheetElement(); if(!sheet) return;
  const title=document.getElementById('emailReplyTitle');
  const to=document.getElementById('emailReplyTo');
  const quote=document.getElementById('emailReplyQuote');
  const error=document.getElementById('emailReplyError');
  const first=String(created.draft.personName||'').trim().split(/\s+/)[0]||'them';
  if(title) title.textContent=`Reply to ${first}`;
  if(to) to.textContent=`${created.draft.recipient.name||created.draft.recipient.address} · ${created.draft.recipient.address}`;
  if(quote) quote.textContent=created.context?.incoming?.body?`“${created.context.incoming.body.slice(0,240)}”`:'';
  if(error) error.textContent='';
  document.getElementById('overlay')?.classList.add('show');
  sheet.classList.add('show');
  sheet.removeAttribute('aria-hidden');
  try{ sheet.inert=false; }catch(e){}
  window.syncHiddenStates&&window.syncHiddenStates();
  renderEmailReplySheet();
  requestAnimationFrame(()=>title?.focus({preventScroll:true}));
}

/* Why Hearth would not open a reply, in the user's terms. Each of these is a real and
   separate state, and saying "something went wrong" for all of them would leave somebody
   tapping the same button. */
function emailReplyRefusal(reason){
  if(reason==='unresolved_person') return 'Hearth doesn’t know who that address belongs to, so it won’t write to them.';
  if(reason==='unresolved_recipient') return 'That message has no address Hearth can reply to.';
  if(reason==='ambiguous_target') return 'There’s more than one conversation that could be. Open the one you mean.';
  if(reason==='no_matching_message') return 'Hearth can’t find that message.';
  if(reason==='source_message_not_found'||reason==='proposal_not_found') return 'That message isn’t here any more.';
  if(reason==='provider_unavailable'||reason==='provider_cannot_reply'||reason==='proposals_unavailable') return 'No email account is connected here.';
  return 'Hearth couldn’t open a reply for that.';
}

function closeEmailReply(){
  const sheet=emailReplySheetElement();
  if(!sheet||!sheet.classList.contains('show')) return;
  sheet.classList.remove('show');
  sheet.setAttribute('aria-hidden','true');
  try{ sheet.inert=true; }catch(e){}
  emailReplyDraftId=null;
  if(!document.querySelector('.sheet.show')) document.getElementById('overlay')?.classList.remove('show');
  window.syncHiddenStates&&window.syncHiddenStates();
}

/* The box is the draft. Every keystroke goes through the domain's own edit, which is what
   makes an approval lapse the moment the words change rather than when a screen remembers
   to notice. */
function hearthEditEmailReply(){
  const runtime=hearthEmailReplyRuntime();
  const body=document.getElementById('emailReplyBody');
  if(!runtime||!emailReplyDraftId||!body) return;
  runtime.edit(emailReplyDraftId, body.value);
  renderEmailReplySheet();
}

function hearthApproveEmailReply(){
  const runtime=hearthEmailReplyRuntime();
  const error=document.getElementById('emailReplyError');
  if(!runtime||!emailReplyDraftId) return;
  const body=document.getElementById('emailReplyBody');
  if(body) runtime.edit(emailReplyDraftId, body.value);
  const approved=runtime.approve(emailReplyDraftId);
  if(error) error.textContent=approved.ok?'':'Hearth couldn’t hold that approval. Nothing was sent.';
  renderEmailReplySheet();
}

/* The one outward act, and the receipt is honest about which half of it worked. A failure
   leaves the sheet open and the approval standing, because nothing about the words changed
   and trying again is the reasonable next thing. */
function hearthSendEmailReply(){
  const runtime=hearthEmailReplyRuntime();
  const error=document.getElementById('emailReplyError');
  if(!runtime||!emailReplyDraftId) return;
  const result=runtime.send(emailReplyDraftId);
  if(!result.ok){
    if(error) error.textContent=emailReplySendRefusal(result.reason);
    renderEmailReplySheet();
    return;
  }
  if(error) error.textContent=result.interactionRecorded?'':'It went, but Hearth couldn’t keep a note of it.';
  renderEmailReplySheet();
  if(typeof showToast==='function') showToast(result.duplicate?'That one had already gone.':'Sent.');
  if(typeof renderLifecyclePlans==='function') renderLifecyclePlans();
  setTimeout(closeEmailReply,600);
}

function emailReplySendRefusal(reason){
  if(reason==='approval_required') return 'Approve the wording first — Hearth won’t send anything you haven’t read.';
  if(reason==='approval_stale') return 'The wording changed after you approved it. Have another look.';
  if(reason==='provider_unavailable') return 'Hearth can’t reach the mail account right now. Your reply is still here.';
  if(reason==='provider_send_failed') return 'That didn’t go through. Nothing was sent, and you can try again.';
  if(reason==='draft_discarded') return 'This reply was thrown away.';
  if(reason==='empty_body') return 'There’s nothing in the reply yet.';
  return 'Hearth couldn’t send that. Nothing went.';
}

function hearthDiscardEmailReply(){
  const runtime=hearthEmailReplyRuntime();
  if(runtime&&emailReplyDraftId) runtime.discard(emailReplyDraftId);
  closeEmailReply();
  if(typeof showToast==='function') showToast('Let go. Nothing was sent.');
}

if(typeof window!=='undefined'){
  window.openEmailReply=openEmailReply;
  window.closeEmailReply=closeEmailReply;
  window.renderEmailReplySheet=renderEmailReplySheet;
  window.hearthEditEmailReply=hearthEditEmailReply;
  window.hearthApproveEmailReply=hearthApproveEmailReply;
  window.hearthSendEmailReply=hearthSendEmailReply;
  window.hearthDiscardEmailReply=hearthDiscardEmailReply;
}

/* Renders the Recent memory list in Tales. An earlier insights layer — a
   check-in strip, a weekly reflection, a rotating "do you remember" card, a
   month calendar and a stats row — also lived here; its containers were
   removed from index.html long ago, so it had been silently doing nothing. */
function renderHearth(){
  const memoryRecords=savedMemoryRecords();
  const list=document.getElementById('storyList');
  if(list){
    list.innerHTML='';
    if(!memoryRecords.length){
      list.innerHTML='<div class="event-empty">No stories yet. Tell the Hearth about your day — it remembers what you say about your people.</div>';
    } else {
      memoryRecords.slice(0,8).forEach(s=>{
        const el=document.createElement('div');
        el.className='story-entry';
        const d=new Date(s.ts||Date.now()).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
        el.innerHTML=`<div class="story-entry-date">${d}</div><div class="story-entry-text">${s.text.replace(/</g,'&lt;')}</div>`;
        list.appendChild(el);
      });
    }
  }
}

loadCustomCats();
renderPeople();
// Open where a returning user actually is: on the plans they already made.
go('home');
(function(){
  // (center button no longer bobs on scroll — it stays fixed and prominent)
})();

/* ── Genuine local Calendar-file review and export ── */
(function(){
  const q=(selector,root=document)=>root.querySelector(selector);
  const qa=(selector,root=document)=>Array.from(root.querySelectorAll(selector));
  const modal=q('#heCalendarExport');
  if(!modal)return;
  let activePlanId=null;
  let returnFocus=null;
  let backgroundState=[];
  let exporting=false;
  let lastHandoffAt=0;

  function planFor(id){return (window.PLANS||PLANS||[]).find(plan=>String(plan.id)===String(id));}
  function stableHash(value){
    let hash=2166136261;
    for(const char of String(value)){hash^=char.codePointAt(0);hash=Math.imul(hash,16777619);}
    return (hash>>>0).toString(36);
  }
  function localParts(date){
    const pad=value=>String(value).padStart(2,'0');
    return {date:`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`,time:`${pad(date.getHours())}:${pad(date.getMinutes())}`};
  }
  function durationFor(plan){
    const source=String(plan?.duration||'');
    if(/a little longer/i.test(source))return 90;
    const amount=Number.parseFloat(source)||60;
    return /hour/i.test(source)?Math.round(amount*60):Math.round(amount);
  }
  function peopleFor(plan){
    const snapshots=[];
    const add=(id,name)=>{
      const key=String(id??'');if(!key||snapshots.some(item=>item.id===key))return;
      const live=(window.PEOPLE||PEOPLE||[]).find(person=>String(person.id)===key);
      const label=String(name||live?.name||'').trim();if(label)snapshots.push({id:key,name:label});
    };
    (Array.isArray(plan.participantSnapshot)?plan.participantSnapshot:[]).forEach(item=>add(item.id,item.name));
    const ids=[...(plan.personIds||plan.peopleIds||plan.people||[])];
    if(plan.personId!=null)ids.unshift(plan.personId);
    if(plan.centeredPersonId!=null)ids.unshift(plan.centeredPersonId);
    ids.forEach(id=>add(id,''));
    return snapshots;
  }
  function defaultTitle(plan){
    if(plan.groupActivity)return String(plan.groupName||plan.what||'Time together').trim();
    return String(plan.activity||plan.what||'Time together').trim();
  }
  function planSignature(plan){
    const people=peopleFor(plan).map(person=>({id:String(person.id),name:String(person.name)}));
    return `ps1-${stableHash(JSON.stringify({
      title:defaultTitle(plan),when:String(plan?.when||''),whenTimestamp:Number.isFinite(plan?.whenTimestamp)?plan.whenTimestamp:null,
      duration:String(plan?.duration||''),location:String(plan?.location||''),people
    }))}`;
  }
  function eventCore(event){
    return {v:1,title:event.title,location:event.location,startAt:event.startAt,durationMinutes:event.durationMinutes,timeZone:event.timeZone,personIds:event.personIds,participantSnapshot:event.participantSnapshot,planSignature:event.planSignature};
  }
  function fingerprint(event){return `ce1-${stableHash(JSON.stringify(eventCore(event)))}`;}
  function validReviewedEvent(plan){
    const event=plan&&plan.calendarEvent;
    return !!(event&&event.v===1&&event.planSignature===planSignature(plan)&&event.fingerprint&&event.fingerprint===fingerprint(event)&&Number.isFinite(Date.parse(event.startAt))&&Number(event.durationMinutes)>0);
  }
  function validAuditShape(plan,audit){
    return !!(audit&&audit.v===1&&audit.uid===stableUID(plan)&&/^ce1-[0-9a-z]+$/.test(audit.lastFingerprint||'')&&Number.isSafeInteger(audit.sequence)&&audit.sequence>=0&&Number.isSafeInteger(audit.count)&&audit.count>=1&&typeof audit.fileExportedAt==='string'&&Number.isFinite(Date.parse(audit.fileExportedAt))&&new Date(audit.fileExportedAt).toISOString()===audit.fileExportedAt);
  }
  function validExportAudit(plan){
    return validReviewedEvent(plan)&&validAuditShape(plan,plan.calendarExport)&&plan.calendarExport.lastFingerprint===plan.calendarEvent.fingerprint;
  }
  function exportMeta(plan){
    const reviewed=validReviewedEvent(plan);
    const exact=reviewed||typeof plan?.whenTimestamp==='number';
    if(validExportAudit(plan))return {state:'exported',tag:'Calendar file exported',cta:'Export again',copy:'Preparing another file may create a duplicate in some calendar apps.'};
    if(reviewed)return {state:'ready',tag:'Ready to export',cta:'Review calendar event',copy:'Review the exact details before preparing the file.'};
    if(exact)return {state:'draft',tag:'Exact time',cta:'Review calendar event',copy:'Review the exact details before preparing the file.'};
    return {state:'draft',tag:'Choose a time',cta:'Choose a time',copy:'Pick an exact time before preparing a calendar file.'};
  }
  window.hearthCalendarExportMeta=exportMeta;
  /* An event Hearth actually put in the device calendar, sitting at a time this plan has
     since moved away from.

     Hearth's calendar adapter creates only — it never edits or removes an event, including
     one it made — so when a plan's time moves, the entry already in Apple Calendar keeps
     the old time. Nothing here repairs that. It exists so Hearth can say so plainly rather
     than show two records that quietly disagree.

     Derived from what is already stored, so a moved time needs no new bookkeeping: the
     reviewed event is the one that was written when the fingerprints match, and
     `planSignature` covers `whenTimestamp`, so a plan whose time moved no longer validates
     against the event that was written for it. */
  function staleCalendarWrite(plan){
    const write=plan&&plan.calendarWrite,reviewed=plan&&plan.calendarEvent;
    if(!write||!write.eventId||!write.fingerprint||!reviewed||reviewed.fingerprint!==write.fingerprint)return null;
    const startAt=Date.parse(reviewed.startAt);
    if(!Number.isFinite(startAt))return null;
    if(validReviewedEvent(plan))return null;
    // Everything else about the plan may have changed; only a different time is drift.
    if(typeof plan.whenTimestamp==='number'&&Math.abs(plan.whenTimestamp-startAt)<60000)return null;
    return {eventId:String(write.eventId),startAt};
  }
  window.hearthStaleCalendarWrite=staleCalendarWrite;

  function offsetLabel(date){
    const minutes=-date.getTimezoneOffset();
    const sign=minutes>=0?'+':'-';
    const pad=value=>String(Math.abs(value)).padStart(2,'0');
    return `UTC${sign}${pad(Math.trunc(minutes/60))}:${pad(minutes%60)}`;
  }
  function timeZone(){return Intl.DateTimeFormat().resolvedOptions().timeZone||'Local time';}
  function updateTimeZone(){
    const date=q('#heCalendarDate')?.value,time=q('#heCalendarTime')?.value;
    const parsed=date&&time?parseLocal(date,time):null;
    q('#heCalendarTimezone').textContent=`Time zone: ${timeZone()} (${offsetLabel(parsed?.date||new Date())})`;
  }
  function parseLocal(dateValue,timeValue){
    const dateMatch=/^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue||'');
    const timeMatch=/^(\d{2}):(\d{2})$/.exec(timeValue||'');
    if(!dateMatch||!timeMatch)return {date:null,valid:false};
    const parts={year:+dateMatch[1],month:+dateMatch[2],day:+dateMatch[3],hour:+timeMatch[1],minute:+timeMatch[2]};
    const date=new Date(parts.year,parts.month-1,parts.day,parts.hour,parts.minute,0,0);
    const valid=Number.isFinite(date.getTime())&&date.getFullYear()===parts.year&&date.getMonth()===parts.month-1&&date.getDate()===parts.day&&date.getHours()===parts.hour&&date.getMinutes()===parts.minute;
    return {date,valid};
  }
  function setInvalid(id,invalid){const field=q(id);if(field)field.setAttribute('aria-invalid',invalid?'true':'false');}
  function validate(){
    const title=q('#heCalendarTitle').value.trim();
    const dateValue=q('#heCalendarDate').value,timeValue=q('#heCalendarTime').value;
    const duration=Number(q('#heCalendarDuration').value);
    const parsed=parseLocal(dateValue,timeValue);
    let error='';let focus='#heCalendarTitle';
    if(!title)error='Add an event title before preparing the file.';
    else if(!dateValue){error='Choose a date before preparing the file.';focus='#heCalendarDate';}
    else if(!timeValue){error='Choose a time before preparing the file.';focus='#heCalendarTime';}
    else if(!parsed.valid){error='That local time does not exist. Choose another time.';focus='#heCalendarTime';}
    else if(!Number.isFinite(duration)||duration<15||duration>720){error='Choose a duration from 15 minutes to 12 hours.';focus='#heCalendarDuration';}
    else if(parsed.date.getTime()<=Date.now()){error='Choose a time in the future. The plan is still safe in Tending.';focus='#heCalendarDate';}
    else if(parsed.date.getTime()+duration*60000<=parsed.date.getTime()){error='The event must end after it starts.';focus='#heCalendarDuration';}
    setInvalid('#heCalendarTitle',!title);
    setInvalid('#heCalendarDate',!dateValue||(parsed.date&&!parsed.valid)||(parsed.date&&parsed.valid&&parsed.date.getTime()<=Date.now()));
    setInvalid('#heCalendarTime',!timeValue||(parsed.date&&!parsed.valid));
    setInvalid('#heCalendarDuration',!Number.isFinite(duration)||duration<15||duration>720);
    q('#heCalendarExportError').textContent=error;
    if(error)return {error,focus};
    const selected=qa('#heCalendarPeopleList input:checked').map(input=>({id:String(input.value),name:String(input.dataset.personName||'')}));
    const plan=planFor(activePlanId);
    const event={v:1,title,location:q('#heCalendarLocation').value.trim(),startAt:parsed.date.toISOString(),durationMinutes:duration,timeZone:timeZone(),personIds:selected.map(item=>item.id),participantSnapshot:selected,planSignature:planSignature(plan),confirmedAt:new Date().toISOString()};
    event.fingerprint=fingerprint(event);
    return {event};
  }
  function clone(value){return value===undefined?undefined:JSON.parse(JSON.stringify(value));}
  function storedField(plan,field){
    const stored=JSON.parse(localStorage.getItem('fireside_plans')||'[]').find(item=>String(item.id)===String(plan.id));
    if(!stored)return {found:false,exists:false,value:undefined};
    return {found:true,exists:Object.prototype.hasOwnProperty.call(stored,field),value:stored[field]};
  }
  function sameField(actual,expected,expectedExists=true){
    return actual.found&&actual.exists===expectedExists&&(!expectedExists||JSON.stringify(actual.value)===JSON.stringify(expected));
  }
  function persistReadback(plan,field,expected){
    try{if(typeof savePlans==='function')savePlans();else localStorage.setItem('fireside_plans',JSON.stringify(PLANS));}catch(error){return false;}
    try{return sameField(storedField(plan,field),expected,true);}catch(error){return false;}
  }
  function rollbackField(plan,field,previous){
    if(previous.exists)plan[field]=clone(previous.value);else delete plan[field];
    try{if(typeof savePlans==='function')savePlans();else localStorage.setItem('fireside_plans',JSON.stringify(PLANS));}catch(error){return false;}
    try{return sameField(storedField(plan,field),previous.value,previous.exists);}catch(error){return false;}
  }
  function icsEscape(value){
    return String(value??'').replace(/\r\n|\r|\n/g,'\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g,'').replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
  }
  function foldLine(line){
    const encoder=new TextEncoder();const lines=[];let current='';let limit=75;
    for(const character of String(line)){
      if(encoder.encode(current+character).length>limit){lines.push(current);current=' '+character;limit=75;}
      else current+=character;
    }
    lines.push(current);return lines.join('\r\n');
  }
  function utcStamp(value){
    const date=value instanceof Date?value:new Date(value);
    const pad=number=>String(number).padStart(2,'0');
    return `${date.getUTCFullYear()}${pad(date.getUTCMonth()+1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  }
  function stableUID(plan){return `hearth-${stableHash(`plan:${String(plan.id)}`)}@calendar.local`;}
  function buildICS(plan,event,audit){
    const end=new Date(Date.parse(event.startAt)+event.durationMinutes*60000);
    const names=(event.participantSnapshot||[]).map(item=>item.name).filter(Boolean);
    const description=names.length?`Created from a Hearth plan. With: ${names.join(', ')}.`:'Created from a Hearth plan.';
    const sequence=Number.isSafeInteger(audit?.sequence)&&audit.sequence>=0?audit.sequence:0;
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Hearth//Calendar Export//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','BEGIN:VEVENT',`UID:${stableUID(plan)}`,`SEQUENCE:${sequence}`,`DTSTAMP:${utcStamp(new Date())}`,`DTSTART:${utcStamp(event.startAt)}`,`DTEND:${utcStamp(end)}`,`SUMMARY:${icsEscape(event.title)}`,`DESCRIPTION:${icsEscape(description)}`];
    if(event.location)lines.push(`LOCATION:${icsEscape(event.location)}`);
    lines.push(`STATUS:${plan.state==='confirmed'?'CONFIRMED':'TENTATIVE'}`,'END:VEVENT','END:VCALENDAR');
    return lines.map(foldLine).join('\r\n')+'\r\n';
  }
  function handoff(ics){
    const blob=new Blob([ics],{type:'text/calendar;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    try{
      const link=document.createElement('a');link.href=url;link.download='hearth-calendar-event.ics';link.rel='noopener';document.body.appendChild(link);link.click();link.remove();
    }finally{setTimeout(()=>URL.revokeObjectURL(url),500);}
  }
  function setBackground(open){
    if(open){
      /* #hearthDock is skipped for the same reason #overlay is elsewhere: the hearth is a
         control over whatever is on screen, and a sweep of the body's children would
         silence it every time something opened in front of it. */
      backgroundState=Array.from(document.body.children).filter(node=>node!==modal&&node.id!=='hearthDock'&&node.tagName!=='SCRIPT').map(node=>({node,inert:!!node.inert,aria:node.getAttribute('aria-hidden')}));
      backgroundState.forEach(item=>{item.node.inert=true;item.node.setAttribute('aria-hidden','true');});
    }else{
      backgroundState.forEach(item=>{item.node.inert=item.inert;if(item.aria===null)item.node.removeAttribute('aria-hidden');else item.node.setAttribute('aria-hidden',item.aria);});backgroundState=[];
    }
  }
  function focusables(){return qa('button,input,select,textarea,[tabindex]:not([tabindex="-1"])',modal).filter(node=>!node.disabled&&node.getAttribute('tabindex')!=='-1'&&node.offsetParent!==null);}
  function onKeydown(event){
    if(!modal.classList.contains('show'))return;
    if(event.key==='Escape'){event.preventDefault();close();return;}
    if(event.key!=='Tab')return;
    const items=focusables();if(!items.length){event.preventDefault();modal.focus();return;}
    const first=items[0],last=items[items.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }
  function close(){
    if(exporting)return;
    modal.classList.remove('show');modal.setAttribute('aria-hidden','true');modal.inert=true;setBackground(false);document.removeEventListener('keydown',onKeydown,true);
    const target=returnFocus;returnFocus=null;activePlanId=null;if(target&&document.contains(target))requestAnimationFrame(()=>target.focus());
  }
  function renderPeople(plan){
    const selected=new Set(validReviewedEvent(plan)?plan.calendarEvent.personIds.map(String):[]);
    const people=peopleFor(plan);const list=q('#heCalendarPeopleList');
    list.innerHTML=people.length?people.map(person=>`<label class="he-calendar-export-person"><input type="checkbox" value="${String(person.id).replace(/&/g,'&amp;').replace(/"/g,'&quot;')}" data-person-name="${String(person.name).replace(/&/g,'&amp;').replace(/"/g,'&quot;')}" ${selected.has(person.id)?'checked':''}><span>${String(person.name).replace(/&/g,'&amp;').replace(/</g,'&lt;')}</span></label>`).join(''):'<span class="he-calendar-export-empty">No saved people are attached to this plan.</span>';
  }
  window.hearthOpenCalendarExport=function(planId){
    const plan=planFor(planId);if(!plan)return;
    activePlanId=String(planId);returnFocus=document.activeElement;exporting=false;
    const reviewed=validReviewedEvent(plan)?plan.calendarEvent:null;
    const exact=reviewed?new Date(reviewed.startAt):(typeof plan.whenTimestamp==='number'?new Date(plan.whenTimestamp):null);
    const parts=exact&&Number.isFinite(exact.getTime())?localParts(exact):{date:'',time:''};
    q('#heCalendarTitle').value=reviewed?.title||defaultTitle(plan);
    q('#heCalendarDate').value=parts.date;q('#heCalendarTime').value=parts.time;
    q('#heCalendarDuration').value=reviewed?.durationMinutes||durationFor(plan);
    q('#heCalendarLocation').value=reviewed?.location||'';
    renderPeople(plan);updateTimeZone();
    qa('input',modal).forEach(input=>input.removeAttribute('aria-invalid'));
    const meta=exportMeta(plan),repeat=meta.state==='exported';
    const stale=staleCalendarWrite(plan);
    q('#heCalendarExportIntro').textContent=stale
      ?`Your calendar still holds this at ${new Date(stale.startAt).toLocaleString(undefined,{weekday:'long',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}. Hearth only ever adds to your calendar, so that earlier entry stays there until you change it in Calendar. Nothing is sent, and no one is contacted.`
      :repeat?'This plan already has an exported Calendar file. Review it carefully—preparing another file may create a duplicate in some calendar apps. Nothing is sent, and no one is contacted.':'Review what will be included. Hearth prepares a calendar file on this device—nothing is sent, and no one is contacted.';
    q('#heCalendarExportError').textContent='';q('#heCalendarExportStatus').textContent='';
    q('#heCalendarExportSubmit').disabled=false;q('#heCalendarExportSubmit').textContent=repeat?'Prepare another copy':'Prepare calendar file';
    modal.classList.add('show');modal.removeAttribute('aria-hidden');modal.inert=false;setBackground(true);document.addEventListener('keydown',onKeydown,true);
    requestAnimationFrame(()=>q('#heCalendarExportTitle').focus({preventScroll:true}));
  };
  window.heExportPlanV20=window.hearthOpenCalendarExport;
  qa('[data-calendar-close]',modal).forEach(button=>button.addEventListener('click',close));
  ['#heCalendarDate','#heCalendarTime'].forEach(selector=>q(selector).addEventListener('input',updateTimeZone));
  q('#heCalendarExportForm').addEventListener('submit',event=>{
    event.preventDefault();if(exporting||Date.now()-lastHandoffAt<500)return;
    const plan=planFor(activePlanId);if(!plan){q('#heCalendarExportError').textContent='Hearth could not find this plan. Nothing was exported.';return;}
    const result=validate();if(result.error){q(result.focus)?.focus();return;}
    const previousEvent={exists:Object.prototype.hasOwnProperty.call(plan,'calendarEvent'),value:clone(plan.calendarEvent)};
    plan.calendarEvent=result.event;
    if(!persistReadback(plan,'calendarEvent',result.event)){
      const rolledBack=rollbackField(plan,'calendarEvent',previousEvent);
      q('#heCalendarExportError').textContent=rolledBack?'Hearth could not save this review. Nothing was exported, and the plan remains in Tending.':'Hearth could not save this review or safely restore the earlier Calendar details. Nothing was exported; review the plan again before trying later.';return;
    }
    const previousAudit={exists:Object.prototype.hasOwnProperty.call(plan,'calendarExport'),value:clone(plan.calendarExport)};
    const trustedPrevious=validAuditShape(plan,previousAudit.value)?previousAudit.value:null;
    const changed=!!(trustedPrevious&&trustedPrevious.lastFingerprint!==result.event.fingerprint);
    const nextSequence=trustedPrevious?(changed?(Number.isSafeInteger(trustedPrevious.sequence+1)?trustedPrevious.sequence+1:0):trustedPrevious.sequence):0;
    const nextCount=trustedPrevious&&Number.isSafeInteger(trustedPrevious.count+1)?trustedPrevious.count+1:1;
    const repeatExport=validExportAudit(plan);
    const audit={v:1,uid:stableUID(plan),lastFingerprint:result.event.fingerprint,sequence:nextSequence,fileExportedAt:new Date().toISOString(),count:nextCount};
    const ics=buildICS(plan,result.event,audit);
    exporting=true;const submit=q('#heCalendarExportSubmit');submit.disabled=true;submit.textContent='Preparing…';q('#heCalendarExportError').textContent='';q('#heCalendarExportStatus').textContent='';
    /* On a build with a real calendar and consent given, put the event straight into the
       week — a plan the user has to go and file themselves is a plan the week swallows.

       This used to call `hearthCalendar.createEvent` directly from here, and that one line
       was the root of Hearth's worst structural bug. A plan exported this way held its
       event id on the plan and created no link record, so the event had no sync state, no
       conflict baseline, no external-deletion tracking, and — the part the user actually
       noticed — no relationship to anything the agent might later create for the same
       dinner. Two stacks, two events, one evening.

       It goes through the command layer now, exactly as a plan moved by voice does. The
       occurrence carries the reviewed fields first, then one command either creates the
       event or updates the one already linked, so re-submitting a changed review moves the
       existing entry instead of leaving a second one behind.

       The sheet is the confirmation. `reviewed` hands that answer down rather than raising
       a second dialog on top of the one the user just completed. */
    void (async () => {
      try{
        const stack=window.HearthCalendarStack;
        const bridge=stack&&stack.planBridge;
        if(!stack||!bridge||!window.hearthCalendar?.available?.())return;
        const ensured=bridge.ensureOccurrence(plan,{fromPlan:window.HearthOccurrences.occurrenceFromPlan});
        if(!ensured.ok)return;
        const occurrenceId=ensured.occurrenceId;
        bridge.adoptLegacyCalendarWrite(plan,occurrenceId);

        const start=new Date(result.event.startAt).getTime();
        const changes={
          title:result.event.title,
          startDate:start,
          endDate:start+result.event.durationMinutes*60000,
          location:result.event.location||null,
          participantIds:(result.event.personIds||[]).map(String)
        };
        const link=stack.links.forOccurrence(occurrenceId);
        const moving=!!(link&&link.externalEventIdentifier);
        const receipt=await stack.reviewed('calendar_export_sheet',async()=>{
          if(moving)return stack.commands.update_calendar_event(occurrenceId,changes);
          await stack.commands.propose_occurrence_change(occurrenceId,changes);
          return stack.commands.commit_occurrence(occurrenceId);
        });
        if(!receipt||receipt.externalWritten!==true)return;

        /* Kept for the plans that already carry it, and because the export audit's repeat
           detection reads the fingerprint. The link record is now the authority on which
           event this is; this is a note about which review produced it. */
        const written=stack.links.forOccurrence(occurrenceId);
        if(written&&written.externalEventIdentifier){
          plan.calendarWrite={v:1,eventId:written.externalEventIdentifier,fingerprint:result.event.fingerprint,writtenAt:new Date().toISOString()};
          persistReadback(plan,'calendarWrite',plan.calendarWrite);
        }
        /* Said accurately, because the same review can now reach an event that already
           exists. "Added to your calendar" about a move would have the user looking for a
           second entry. */
        const said=moving?'Your calendar is up to date. No one was invited.':'Added to your calendar. No one was invited.';
        const status=q('#heCalendarExportStatus');
        if(status) status.textContent=said;
        if(typeof showToast==='function') showToast(said);
      }catch(e){ console.warn('[Hearth calendar write]',e); }
    })();
    try{handoff(ics);}catch(error){exporting=false;submit.disabled=false;submit.textContent='Try preparing again';q('#heCalendarExportError').textContent='Hearth could not prepare the calendar file. Nothing was exported, and the plan remains in Tending.';return;}
    plan.calendarExport=audit;
    const remembered=persistReadback(plan,'calendarExport',audit);
    const rolledBack=remembered?true:rollbackField(plan,'calendarExport',previousAudit);
    lastHandoffAt=Date.now();exporting=false;submit.disabled=true;submit.textContent='Prepare another copy';
    q('#heCalendarExportStatus').textContent=remembered?(repeatExport?'Another Calendar file was prepared. Some calendar apps may create a duplicate. Nothing was sent.':'Calendar file prepared. Open it to choose which calendar saves it. Nothing was sent.'):(rolledBack?'Calendar file prepared, but Hearth could not remember that export. The reviewed event is still safe in Tending, and no export was recorded.':'Calendar file prepared, but Hearth could not remember it or safely restore the earlier export history. The reviewed event remains in Tending.');
    if(typeof showToast==='function')showToast(remembered?'Calendar file prepared. Nothing was sent.':'Calendar file prepared, but Hearth could not remember that export.');
    if(typeof renderHearthPlanShelf==='function')renderHearthPlanShelf(q('#hearthThisWeekPlan'));
    const exportedPlanId=activePlanId;
    setTimeout(()=>{if(modal.classList.contains('show')&&activePlanId===exportedPlanId)submit.disabled=false;},500);
  });
  window.hearthCalendarFile={buildICS,foldLine,fingerprint,exportMeta,stableUID,validExportAudit,icsEscape,planSignature,durationFor};
  // The legacy placeholder is declared later in this concatenated prototype.
  // Re-assert the reviewed export handler after the full script has run.
  setTimeout(()=>{window.heExportPlanV20=window.hearthOpenCalendarExport;},0);
})();

/* ===== Canonical Memory persistence and local interpretation (July 22 demo hardening) ===== */
(function(){
  'use strict';
  const STORAGE_KEY='fireside_memories_v1';
  const SCHEMA_VERSION=1;
  const esc=s=>String(s??'').replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));
  const people=()=>window.PEOPLE||(typeof PEOPLE!=='undefined'?PEOPLE:[])||[];
  const byPersonId=id=>people().find(p=>String(p.id)===String(id));
  const uniqueIds=ids=>[...new Set((Array.isArray(ids)?ids:[]).filter(id=>id!==null&&id!==undefined&&id!=='').map(String))];
  const hash=value=>{
    let h=2166136261;
    for(const ch of String(value||'')){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}
    return (h>>>0).toString(36);
  };
  const newMemoryId=()=>typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'?`mem-${crypto.randomUUID()}`:`mem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const memoryFingerprint=m=>[String(m.text||'').trim(),Number(m.ts||m.createdAt||0),m.date||'',m.source||'',m.photo||''].join('|');
  const snapshotFor=ids=>uniqueIds(ids).map(id=>byPersonId(id)).filter(Boolean).map(p=>({id:String(p.id),name:p.name||'Someone'}));
  function normalizeMemory(raw, fallback={}){
    const personIds=uniqueIds(raw.personIds||raw.people||fallback.personIds||[]);
    const validSnapshot=Array.isArray(raw.participantSnapshot)?raw.participantSnapshot.filter(p=>p&&typeof p==='object'&&p.id!==null&&p.id!==undefined):[];
    const participantSnapshot=validSnapshot.length
      ? validSnapshot.map(p=>({id:String(p.id),name:String(p.name||'Someone')}))
      : snapshotFor(personIds);
    const legacyDateTs=raw.date?new Date(`${raw.date}T00:00:00`).getTime():NaN;
    const proposedTs=Number(raw.ts??raw.createdAt??fallback.ts??legacyDateTs);
    const ts=Number.isFinite(proposedTs)&&proposedTs>0?proposedTs:Date.now();
    const scope=raw.scope || (personIds.length>1?'group':personIds.length===1?'person':'weekly');
    return {
      id:String(raw.id||fallback.id||newMemoryId()),
      schemaVersion:SCHEMA_VERSION,
      ts,createdAt:Number(raw.createdAt||ts),text:String(raw.text||''),
      factualText:String(raw.factualText||''),reflectionText:String(raw.reflectionText||''),
      photo:raw.photo||null,mediaType:raw.mediaType||'',source:raw.source||fallback.source||'text',
      kind:raw.kind||'memory',tone:raw.tone||'good',detailed:raw.detailed!==false,
      attachedTo:Array.isArray(raw.attachedTo)?[...raw.attachedTo]:[],personIds,participantSnapshot,
      scope,private:true,shared:false,sourceContext:raw.sourceContext||fallback.sourceContext||null,
      idempotencyKey:raw.idempotencyKey||fallback.idempotencyKey||null
    };
  }
  function validStore(value){
    return !!value&&value.version===SCHEMA_VERSION&&Array.isArray(value.memories)&&value.memories.every(m=>m&&typeof m.id==='string'&&typeof m.text==='string'&&Array.isArray(m.personIds));
  }
  function parseStored(){
    try{const parsed=JSON.parse(localStorage.getItem(STORAGE_KEY)||'null');return validStore(parsed)?parsed:null;}catch(e){return null;}
  }
  function verifiedWrite(candidate){
    const previous=localStorage.getItem(STORAGE_KEY);
    const serialized=JSON.stringify(candidate);
    try{
      if(window.hearthSafeSet(STORAGE_KEY,serialized)===false) throw new Error('Canonical memory write failed.');
      const readback=localStorage.getItem(STORAGE_KEY);
      const parsed=JSON.parse(readback||'null');
      if(readback!==serialized||!validStore(parsed)) throw new Error('Canonical memory readback did not match.');
      return parsed;
    }catch(error){
      try{if(previous===null)localStorage.removeItem(STORAGE_KEY);else window.hearthSafeSet(STORAGE_KEY,previous);}catch(restoreError){}
      return null;
    }
  }
  function buildMigration(seed=[]){
    const records=[];
    const byIdentity=new Map();
    const merge=(raw,fallback)=>{
      const normalized=normalizeMemory(raw,fallback);
      const stableLegacyId=raw.id||fallback.id;
      const identity=stableLegacyId?`id:${stableLegacyId}`:`legacy:${hash(memoryFingerprint(normalized))}`;
      const existing=byIdentity.get(identity);
      if(existing){
        existing.personIds=uniqueIds([...existing.personIds,...normalized.personIds]);
        existing.participantSnapshot=snapshotFor(existing.personIds);
        existing.scope=existing.personIds.length>1?'group':existing.personIds.length===1?'person':'weekly';
        return;
      }
      byIdentity.set(identity,normalized);records.push(normalized);
    };
    seed.forEach(m=>merge(m,{id:m&&m.id,source:m&&m.source||'canonical-recovery'}));
    people().forEach(p=>((p&&p.memories)||[]).forEach(m=>merge(m,{id:m.id||('legacy-person-'+hash(String(p.id)+'|'+memoryFingerprint(m))),personIds:[p.id],source:'legacy-person-memory'})));
    (window.STORIES||(typeof STORIES!=='undefined'?STORIES:[])||[]).forEach(s=>merge(s,{id:s.id||('legacy-story-'+hash(memoryFingerprint(s))),personIds:s.personId?[s.personId]:[],source:'legacy-hearth-story'}));
    return {version:SCHEMA_VERSION,migratedAt:Date.now(),legacyMigrationVerified:true,memories:records};
  }
  const rawCanonical=localStorage.getItem(STORAGE_KEY);
  let store=parseStored();
  let reconciliationVerified=false;
  if(store){
    const reconciled=buildMigration(store.memories);
    reconciled.migratedAt=store.migratedAt||reconciled.migratedAt;
    const changed=JSON.stringify(reconciled.memories)!==JSON.stringify(store.memories);
    if(changed){
      const persisted=verifiedWrite(reconciled);
      if(persisted){store=persisted;reconciliationVerified=true;}
      else store=reconciled;
    }else reconciliationVerified=true;
  }else{
    let salvage=[];
    if(rawCanonical!==null){
      try{const parsed=JSON.parse(rawCanonical);if(Array.isArray(parsed?.memories))salvage=parsed.memories.filter(m=>m&&typeof m==='object');}catch(error){}
      if(localStorage.getItem('fireside_memories_v1_recovery_backup')===null) window.hearthSafeSet('fireside_memories_v1_recovery_backup',rawCanonical);
    }
    const recoveryCandidate=buildMigration(salvage);
    const persisted=verifiedWrite(recoveryCandidate);
    store=persisted||recoveryCandidate;
    reconciliationVerified=!!persisted;
  }
  function clearVerifiedLegacyCopies(){
    if(!store||!store.legacyMigrationVerified||!reconciliationVerified)return false;
    const affected=people().filter(p=>Array.isArray(p.memories)&&p.memories.length);
    const legacyStories=(window.STORIES||(typeof STORIES!=='undefined'?STORIES:[])||[]);
    if(!affected.length&&!legacyStories.length)return true;
    const originals=affected.map(p=>({p,memories:p.memories}));
    const originalStories=legacyStories.slice();
    const previousPeople=localStorage.getItem('fireside_people');
    const previousStories=localStorage.getItem('fireside_stories');
    affected.forEach(p=>{p.memories=[];});
    legacyStories.splice(0,legacyStories.length);
    try{
      const serializedPeople=JSON.stringify(people());
      if(window.hearthSafeSet('fireside_people',serializedPeople)===false||window.hearthSafeSet('fireside_stories','[]')===false)throw new Error('Legacy cleanup write failed.');
      const saved=JSON.parse(localStorage.getItem('fireside_people')||'[]');
      const cleared=affected.every(p=>{const persisted=saved.find(item=>String(item.id)===String(p.id));return persisted&&Array.isArray(persisted.memories)&&persisted.memories.length===0;});
      if(!cleared||localStorage.getItem('fireside_people')!==serializedPeople||localStorage.getItem('fireside_stories')!=='[]')throw new Error('Legacy memory cleanup was not verified.');
      return true;
    }catch(error){
      originals.forEach(item=>{item.p.memories=item.memories;});
      legacyStories.push(...originalStories);
      try{if(previousPeople===null)localStorage.removeItem('fireside_people');else window.hearthSafeSet('fireside_people',previousPeople);if(previousStories===null)localStorage.removeItem('fireside_stories');else window.hearthSafeSet('fireside_stories',previousStories);}catch(restoreError){}
      return false;
    }
  }
  clearVerifiedLegacyCopies();
  function all(){return store?store.memories.slice().sort((a,b)=>(b.ts||0)-(a.ts||0)):[];}
  function forPerson(personId){return all().filter(m=>(m.personIds||[]).some(id=>String(id)===String(personId)));}
  function find(memoryId){return store&&store.memories.find(m=>String(m.id)===String(memoryId))||null;}
  function createMemory(input={}){
    if(!store)return null;
    const normalized=normalizeMemory(input,{id:input.idempotencyKey?('mem-'+hash(input.idempotencyKey)):newMemoryId()});
    const existing=store.memories.find(m=>(normalized.idempotencyKey&&m.idempotencyKey===normalized.idempotencyKey)||m.id===normalized.id);
    if(existing)return existing;
    const candidate={...store,memories:[normalized,...store.memories]};
    const persisted=verifiedWrite(candidate);
    if(!persisted)return null;
    store=persisted;
    return find(normalized.id);
  }
  /* Canonical memories may be enriched after their first verified write. The original
     record is replaced by id and the whole versioned store is read back before success
     is reported, so a failed media or reflection write cannot erase the factual memory
     that already exists. */
  function updateMemory(memoryId,patch={}){
    if(!store)return null;
    const index=store.memories.findIndex(m=>String(m.id)===String(memoryId));
    if(index<0)return null;
    const previous=store.memories[index];
    const allowed={};
    if(Object.prototype.hasOwnProperty.call(patch,'text'))allowed.text=String(patch.text||'');
    if(Object.prototype.hasOwnProperty.call(patch,'factualText'))allowed.factualText=String(patch.factualText||'');
    if(Object.prototype.hasOwnProperty.call(patch,'reflectionText'))allowed.reflectionText=String(patch.reflectionText||'');
    if(Object.prototype.hasOwnProperty.call(patch,'photo')){
      const safe=typeof window.hearthSafeMediaURL==='function'?window.hearthSafeMediaURL(patch.photo,{allowVideo:true}):patch.photo;
      if(patch.photo&&!safe)return null;
      allowed.photo=safe||null;
    }
    if(Object.prototype.hasOwnProperty.call(patch,'mediaType'))allowed.mediaType=String(patch.mediaType||'').slice(0,80);
    const updated=normalizeMemory({...previous,...allowed,id:previous.id,idempotencyKey:previous.idempotencyKey});
    const memories=store.memories.slice();memories[index]=updated;
    const persisted=verifiedWrite({...store,memories});
    if(!persisted)return null;
    store=persisted;
    return find(previous.id);
  }
  function reload(){store=parseStored();return store;}
  /* Withdrawing a memory the user has just told Hearth about, and only that.

     "Forget everything I just told you" has to reach the memory the moment created, or
     the moment is only half-withdrawn and Hearth goes on holding something the user
     explicitly took back. But a memory is the most precious thing in here, so this refuses
     anything it cannot prove came from that same conversational moment: no
     `sourceContext.mutationId`, or a different one, and nothing is removed. A memory the
     user typed and kept has no mutation id and can never be reached from here. */
  function forgetFromMutation(memoryId,mutationId){
    if(!store)return false;
    const key=String(mutationId||'');
    if(!key)return false;
    const index=store.memories.findIndex(m=>String(m.id)===String(memoryId));
    if(index<0)return true;
    if(String(store.memories[index].sourceContext?.mutationId||'')!==key)return false;
    const memories=store.memories.filter((_,i)=>i!==index);
    const persisted=verifiedWrite({...store,memories});
    if(!persisted)return false;
    store=persisted;
    return true;
  }
  function byMutationId(mutationId){
    const key=String(mutationId||'');
    if(!key||!store)return [];
    return store.memories.filter(m=>String(m.sourceContext?.mutationId||'')===key);
  }
  function migrate(){if(store)return store; if(localStorage.getItem(STORAGE_KEY)!==null)return null; store=verifiedWrite(buildMigration());return store;}
  // Removing a person (full delete, not archive) must also remove them from every memory
  // that references them — dropping single-person memories entirely and re-scoping group
  // memories that fall to one remaining person, so Tales never keeps stale references.
  function removeParticipant(personId){
    if(!store)return false;
    const key=String(personId);
    let changed=false;
    const kept=[];
    store.memories.forEach(m=>{
      if(!(m.personIds||[]).some(id=>String(id)===key)){ kept.push(m); return; }
      changed=true;
      if(m.personIds.length<=1) return; // the only participant is gone — drop the memory
      const personIds=m.personIds.filter(id=>String(id)!==key);
      const participantSnapshot=(m.participantSnapshot||[]).filter(p=>String(p.id)!==key);
      const scope=personIds.length>1?'group':'person';
      kept.push({...m,personIds,participantSnapshot,scope});
    });
    if(!changed)return true;
    const persisted=verifiedWrite({...store,memories:kept});
    if(!persisted)return false;
    store=persisted;
    return true;
  }
  window.HearthMemories={storageKey:STORAGE_KEY,version:SCHEMA_VERSION,all,forPerson,find,create:createMemory,update:updateMemory,reload,migrate,removeParticipant,byMutationId,forgetFromMutation,isReady:()=>!!store};
  window.createMemory=createMemory;
  window.addMemory=function(personId,options={}){
    return createMemory({...options,personIds:[personId],participantSnapshot:snapshotFor([personId]),scope:'person'});
  };
  window.personMemories=personMemories=function(p){return p?forPerson(p.id).filter(memoryVisible):[];};
  window.collectMemoryItems=collectMemoryItems=function(){
    return all().map(m=>{const p=m.personIds.length===1?byPersonId(m.personIds[0]):null;return {kind:m.scope==='group'?'group-memory':p?'person-memory':'hearth-story',p,m,ts:m.ts||0,text:m.text||'A moment kept warm.'};});
  };
  const normalizeWords=value=>String(value||'').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  window.hearthNormalizeWords=normalizeWords;
  const containsPhrase=(text,phrase)=>(' '+normalizeWords(text)+' ').includes(' '+normalizeWords(phrase)+' ');
  function interpretMemory(raw,context={}){
    const original=String(raw||'');
    const text=original.trim();
    const known=people().map(p=>({id:String(p.id),name:String(p.name||''),first:String(p.name||'').trim().split(/\s+/)[0]||''}));
    const explicit=uniqueIds(context.personIds||[]).filter(id=>known.some(p=>p.id===id));
    let selectedPersonIds=explicit;
    let basis=explicit.length?'explicit_scope':null;
    if(!selectedPersonIds.length){
      const full=known.filter(p=>p.name&&containsPhrase(text,p.name));
      if(full.length===1){selectedPersonIds=[full[0].id];basis='exact_full_name';}
      else if(!full.length){
        const firstMatches=known.filter(p=>p.first&&containsPhrase(text,p.first));
        if(firstMatches.length===1){selectedPersonIds=[firstMatches[0].id];basis='unique_first_name';}
      }
    }
    const existingNames=new Set(known.flatMap(p=>[normalizeWords(p.name),normalizeWords(p.first)]).filter(Boolean));
    const unknown=explicit.length?[]:(typeof detectNewNames==='function'?detectNewNames(text):[]).filter(name=>!existingNames.has(normalizeWords(name)));
    const detailMatch=text.match(/\b(?:loves?|likes?|enjoys?)\s+([^.!?]+)/iu);
    const groupKey=/\b(?:family|sister|brother|mother|father|cousin|aunt|uncle)\b/i.test(text)?'family'
      :/\b(?:friend|friends)\b/i.test(text)?'friends'
      :/\b(?:mentor|teacher|coach)\b/i.test(text)?'mentors'
      :/\b(?:work|coworker|colleague|professional)\b/i.test(text)?'professional':null;
    const detectedDates=typeof hearthDetectDatesInText==='function'?hearthDetectDatesInText(text):[];
    const personProposals=unknown.slice(0,1).map(name=>({type:'person',name,groupKey,details:detailMatch?[detailMatch[1].trim().slice(0,180)]:[],dates:detectedDates.map(d=>({...d}))}));
    const followupWhen=/\bnext week\b/i.test(text)?'Next week':/\bthis weekend\b/i.test(text)?'This weekend':/\btomorrow\b/i.test(text)?'Tomorrow':/\btonight\b/i.test(text)?'Tonight':'This week';
    const followup=selectedPersonIds.length===1&&/\b(remind me|follow up|check in|need to|want to|should)\b/i.test(text)
      ? {type:'followup',text:text.slice(0,180),personIds:selectedPersonIds,when:followupWhen}:null;
    return {
      schemaVersion:1,processor:'local_rules_v1',raw:original,originalText:original,suggestion:text,editableText:text,
      lowConfidence:text.length<3||!/[\p{L}\p{N}]/u.test(text),selectedPersonIds,
      personSuggestions:selectedPersonIds.map(personId=>({personId,basis})),warnings:[],
      proposals:[...personProposals,...(followup?[followup]:[])]
    };
  }
  window.hearthInterpretMemory=interpretMemory;
  window.hearthInterpretation={schemaVersion:1,processor:'local_rules_v1',interpret:input=>interpretMemory(input&&input.transcript,{...(input||{}),personIds:input&&input.scopedPersonIds||input&&input.personIds||[]})};
  if(typeof renderPeople==='function')renderPeople();
  if(typeof renderTalesLibrary==='function')renderTalesLibrary();
})();

/* ── Device QA logic ── */
const _openHearthReviewBase = openHearthReview;
openHearthReview = function(mode, personName){
  _openHearthReviewBase(mode, personName);
  const rest=document.getElementById('fsRest');
  if(rest && (!mode || mode==='day')) rest.textContent = 'Write one thing worth keeping.';
};
// Color-code all category pills, built-in and custom.
const _renderCatPillsBase = renderCatPills;
renderCatPills = function(container, mode, opts){
  _renderCatPillsBase(container, mode, opts);
  // Onboarding asks one plain question, so its chips stay one unified colour.
  if(mode==='onboarding') return;
  Array.from(container.querySelectorAll('.cat-pill')).forEach((pill, idx)=>{
    const entries=Object.entries(CATEGORIES);
    if(pill.classList.contains('cat-pill-new')) return;
    const key=entries[idx] && entries[idx][0];
    const cc=(key && CAT_COLORS[key]) || CAT_COLORS._default;
    pill.style.setProperty('--pill-color', cc.solid);
  });
};
// More color choices for new groups; hide colors already used by custom groups first, then show the rest.
const EXTRA_CUSTOM_PALETTE = [
  {name:'Moss', solid:'#7e956f', soft:'#a9bd95', light:'#dbe7cf'},
  {name:'Clay', solid:'#c47754', soft:'#dfa17f', light:'#f1d1bd'},
  {name:'Wine', solid:'#9f526c', soft:'#c17c93', light:'#ead0d9'},
  {name:'Cedar', solid:'#8f5f3f', soft:'#b58260', light:'#e3c8b4'},
  {name:'Lake', solid:'#4f8990', soft:'#78aeb3', light:'#cde5e7'},
  {name:'Lavender', solid:'#8871b3', soft:'#aa95cf', light:'#ddd2ef'}
];
EXTRA_CUSTOM_PALETTE.forEach(p=>{ if(!CUSTOM_PALETTE.some(x=>x.name===p.name)) CUSTOM_PALETTE.push(p); });
// Improved Add Detail titles.
const _openAddDetailBase = openAddDetail;
openAddDetail = function(mode, editIndex){
  _openAddDetailBase(mode, editIndex);
  const editing = editIndex!==undefined && editIndex!==null;
  const title=document.getElementById('detailTitle');
  if(title && !editing) title.textContent = mode==='date' ? 'Add a special date' : 'Add a detail Hearth should remember';
};
// Photo cropper: applies to profile photos and Add/Spark photo upload.
let cropState = null;
function openDevicePhotoInput(inputId){
  const input=document.getElementById(inputId);
  if(input) input.click();
}
function startPhotoCrop(file, onDone){
  const reader=new FileReader();
  reader.onload=ev=>{
    cropState={src:ev.target.result,onDone};
    const img=document.getElementById('cropImage');
    const zoom=document.getElementById('cropZoom');
    img.src=cropState.src;
    zoom.value='1';
    updateCropPreview();
    document.getElementById('overlay').classList.add('show');
    document.getElementById('cropSheet').classList.add('show');
  };
  reader.readAsDataURL(file);
}
function updateCropPreview(){
  const z=document.getElementById('cropZoom')?.value || 1;
  document.documentElement.style.setProperty('--crop-zoom', z);
}
function cancelPhotoCrop(){
  cropState=null;
  document.getElementById('cropSheet').classList.remove('show');
  document.getElementById('overlay').classList.remove('show');
}
function savePhotoCrop(){
  if(!cropState) return;
  const img=new Image();
  img.onload=()=>{
    const size=512, canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
    canvas.width=size; canvas.height=size;
    const zoom=parseFloat(document.getElementById('cropZoom')?.value||'1');
    const scale=Math.max(size/img.width, size/img.height)*zoom;
    const w=img.width*scale, h=img.height*scale;
    ctx.drawImage(img,(size-w)/2,(size-h)/2,w,h);
    const dataUrl=canvas.toDataURL('image/jpeg',0.86);
    const cb=cropState.onDone;
    cropState=null;
    document.getElementById('cropSheet').classList.remove('show');
    document.getElementById('overlay').classList.remove('show');
    cb && cb(dataUrl);
  };
  img.src=cropState.src;
}
handlePhoto = function(e){
  const file = e.target.files && e.target.files[0];
  if(!file || openPersonId==null) return;
  const id=openPersonId;
  startPhotoCrop(file, dataUrl=>{
    const p=PEOPLE.find(x=>x.id===id);
    if(p){ p.photo=dataUrl; save(); renderPeople(); openPerson(id); showToast(`Added a photo of <b>${escapeHtml(p.name)}</b>.`); }
  });
  e.target.value='';
};
handleFormPhoto = function(e){
  const file=e.target.files && e.target.files[0];
  if(!file) return;
  startPhotoCrop(file, dataUrl=>{
    personFormPhoto=dataUrl;
    const el=document.getElementById('personFormPhotoPick');
    if(el){ el.style.backgroundImage=`url('${dataUrl}')`; el.classList.add('has-photo'); }
    if(typeof personFormOnChange==='function') personFormOnChange();
  });
  e.target.value='';
};
/* Drag a sheet down to close it.

   This was a touchstart and a touchend with nothing in between: the sheet never moved
   under the finger, so a drag either did nothing or ended in a sheet abruptly gone, with
   no way to feel which was coming until it had already happened. Following touchmove is
   what makes the gesture legible — the sheet tracks the finger, resists upward, and
   leaves only if it was carried far enough or thrown.

   A sheet is also its own scroller, so the gesture has to yield. A drag that begins while
   content sits scrolled above the fold belongs to that scroll; the grab handle is the
   exception and always starts a dismissal, which is what it is there for.

   Deliberately scoped to `.sheet`. The `.reach-prompt` confirmations and the guided
   Gathering are decisions in progress, and a gesture that can end one by accident is not
   worth the polish — each of those already offers a plain way out. */
function enableSwipeToClose(){
  const CARRY_TO_CLOSE=110;   // px held at release that closes on distance alone
  const THROW_TO_CLOSE=0.55;  // px/ms downward at release, so a short flick still works
  const THROW_NEEDS=24;       // a throw still has to have gone somewhere
  const HANDLE_ZONE=64;       // the grab bar, and the quiet space either side of it
  const DIRECTION_LOCK=10;    // px before the gesture commits to vertical or horizontal
  const SETTLE='transform .3s cubic-bezier(.32,.72,0,1)';

  const reduceMotion=()=>{
    try{ return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    catch(e){ return false; }
  };
  // #cropSheet has a pending photo to unwind, so hiding it is not the same as closing it.
  const closerFor=(sheet)=> sheet.id==='cropSheet' ? cancelPhotoCrop : closeSheet;

  /* A drag that starts on something the user is already working vertically belongs to
     that control. Walking up to the sheet catches nested scrollers too, which a single
     scrollTop check on the sheet itself would miss. */
  function claimedByControl(target,sheet){
    for(let el=target; el && el!==sheet; el=el.parentElement){
      /* [data-hcal-drag] is a calendar block, which is dragged vertically to change when
         something happens. Without this, a downward drag on a block while the timeline sat
         at its top was read as a pull to dismiss, so moving an event to later in the day
         closed the calendar instead. */
      if(el.matches && el.matches('textarea, select, input[type="range"], [data-hcal-drag]')) return true;
      let overflowY='';
      try{ overflowY=getComputedStyle(el).overflowY; }catch(e){}
      if(/(auto|scroll)/.test(overflowY) && el.scrollHeight>el.clientHeight && el.scrollTop>0) return true;
    }
    return false;
  }

  /* The nearest list the finger is actually inside, sheet included. Knowing this at
     touchstart is what lets an upward drag stay with the list: a scroller sitting at its
     top can still scroll *down*, and treating that pull as a dismissal both rubber-banded
     the sheet and — because the move handler calls preventDefault — stopped the list from
     scrolling at all. Reading a calendar therefore fought the gesture that closes it. */
  function scrollerFor(target,sheet){
    for(let el=target; el; el=el.parentElement){
      let overflowY='';
      try{ overflowY=getComputedStyle(el).overflowY; }catch(e){}
      if(/(auto|scroll)/.test(overflowY) && el.scrollHeight>el.clientHeight+1) return el;
      if(el===sheet) break;
    }
    return null;
  }
  const canScrollFurther=el=> !!el && el.scrollTop < el.scrollHeight-el.clientHeight-1;

  let active=null;

  function paint(sheet,y){
    sheet.style.transition='none';
    sheet.style.transform='translate(-50%, '+y+'px)';
  }

  /* Both endings hand the transform back to the stylesheet, so nothing inline outlives
     the gesture; only the curve and the destination differ. Clearing the transform and
     closing happen in one task, so the sheet is never painted back at rest on its way out. */
  function release(sheet,toClose){
    const close=closerFor(sheet);
    let finished=false;
    const settle=()=>{
      if(finished) return;
      if(active && active.sheet===sheet) return; // a new drag took it over mid-settle
      finished=true;
      sheet.removeEventListener('transitionend',settle);
      sheet.style.transition='';
      sheet.style.transform='';
      if(toClose) close();
    };
    if(reduceMotion()){ settle(); return; }
    sheet.style.transition=SETTLE;
    sheet.style.transform=toClose?'translate(-50%, 100%)':'translate(-50%, 0)';
    sheet.addEventListener('transitionend',settle);
    setTimeout(settle,360); // transitionend never fires when the value did not change
  }

  document.addEventListener('touchstart', e=>{
    if(e.touches.length!==1) return;
    const sheet=e.target.closest && e.target.closest('.sheet.show');
    if(!sheet) return;
    const touch=e.touches[0];
    const fromHandle=touch.clientY-sheet.getBoundingClientRect().top<=HANDLE_ZONE;
    if(!fromHandle && (sheet.scrollTop>0 || claimedByControl(e.target,sheet))) return;
    active={sheet, startX:touch.clientX, startY:touch.clientY, lastY:touch.clientY,
            lastTime:e.timeStamp, velocity:0, offset:0, owned:false,
            scroller:scrollerFor(e.target,sheet)};
  }, {passive:true});

  document.addEventListener('touchmove', e=>{
    if(!active || e.touches.length!==1) return;
    const touch=e.touches[0];
    const dy=touch.clientY-active.startY, dx=touch.clientX-active.startX;
    if(!active.owned){
      if(Math.abs(dy)<DIRECTION_LOCK && Math.abs(dx)<DIRECTION_LOCK) return;
      if(Math.abs(dx)>Math.abs(dy)){ active=null; return; } // reading sideways, not dismissing
      // Reading further down a list is not a dismissal, even when that list starts at its top.
      if(dy<0 && canScrollFurther(active.scroller)){ active=null; return; }
      active.owned=true;
    }
    if(e.timeStamp>active.lastTime){
      active.velocity=(touch.clientY-active.lastY)/(e.timeStamp-active.lastTime);
      active.lastY=touch.clientY;
      active.lastTime=e.timeStamp;
    }
    /* Downward tracks the finger exactly. Upward gives a little and then stops, so the
       sheet reads as already resting at its top rather than jammed. */
    active.offset=dy>0 ? dy : -Math.pow(-dy,0.72);
    paint(active.sheet,active.offset);
    e.preventDefault();
  }, {passive:false});

  const finish=()=>{
    if(!active) return;
    const {sheet,owned,offset,velocity}=active;
    active=null;
    if(!owned) return; // never became a drag, so nothing was painted and nothing closes
    release(sheet, offset>=CARRY_TO_CLOSE || (velocity>=THROW_TO_CLOSE && offset>THROW_NEEDS));
  };
  document.addEventListener('touchend', finish, {passive:true});
  document.addEventListener('touchcancel', finish, {passive:true});
}
enableSwipeToClose();
// Remove emoji from memory save toast.
const _saveMemoryBase = saveMemory;
saveMemory = function(){
  _saveMemoryBase();
  const toast=document.getElementById('toast');
  if(toast) toast.innerHTML = toast.innerHTML.replace('','');
};


/* ── Hearth QA refinement: staged Hearth Gathering, no emoji, faster quote ── */
(function(){
  window.HE_STAGE = window.HE_STAGE || 'arrive';

  const stripEmoji = value => String(value || '').replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF]/gu,'').replace(/\s{2,}/g,' ').trim();

  // Keep toasts clean if older functions include decorative glyphs.
  const _showToastClean = window.showToast;
  if(typeof _showToastClean === 'function'){
    window.showToast = function(msg){ return _showToastClean(stripEmoji(String(msg||''))); };
  }



  window.closeHearthEvening = function(){
    TALES_RITUAL_OPEN = false;
    HEARTH_REWARD_OPEN = false;
    window.HE_STAGE = 'arrive';
    const def=document.getElementById('talesDefault');
    const eve=document.getElementById('talesEvening');
    if(eve){ eve.style.display='none'; eve.dataset.stage='arrive'; }
    if(def) def.style.display='block';
    renderTalesLibrary();
    renderHearthEvening();
    setTimeout(()=>document.getElementById('screen-tales')?.querySelector('.scroll')?.scrollTo({top:0,behavior:(window.hearthScrollBehavior?window.hearthScrollBehavior():'smooth')}),30);
  };

  /* hearth-change-18-hearth-evening-plan-copy-cleanup
     Removed the duplicate Look Back CTA injection so this stage keeps one clear action:
     “Now turn what happened last week…” + “Plan next week.” */

  // Repair lingering copy in the memory sheet after any dynamic render.
  window.addEventListener('DOMContentLoaded', ()=>{
    const meta=document.querySelector('#memorySheet .sheet-meta');
    if(meta) meta.textContent='Save a shared moment to their Memory Book. You can add the story behind it anytime through Hearth.';
  });
})();


/* ── Hearth final QA: functional Hearth Gathering, group activities, theme-safe reachout, no visible Tell icons/statuses ── */
(function(){
  const cleanEmoji = value => String(value || '').replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF]/gu,'').replace(/\s{2,}/g,' ').trim();

  function getGroupPlanPeople(pl){
    if(pl.personIds && pl.personIds.length) return pl.personIds.map(id=>PEOPLE.find(p=>String(p.id)===String(id))).filter(Boolean);
    if(pl.groupKey) return PEOPLE.filter(p=>p.cat===pl.groupKey);
    return [];
  }
  function groupLabel(key){ return CATEGORIES[key] || 'People you care about'; }
  function groupColors(key){ return CAT_COLORS[key] || CAT_COLORS._default; }
  function planLabel(pl){
    if(pl && pl.groupActivity) return pl.groupName || groupLabel(pl.groupKey);
    const p=PEOPLE.find(x=>String(x.id)===String(pl.personId));
    return p ? p.name : 'Someone';
  }
  function planInitials(pl){
    if(pl && pl.groupActivity){
      const words=(pl.groupName||groupLabel(pl.groupKey)||'Group').split(/\s+/);
      return words.map(w=>w[0]).slice(0,2).join('').toUpperCase();
    }
    const p=PEOPLE.find(x=>String(x.id)===String(pl.personId));
    return p ? initials(p.name) : 'H';
  }
  function planColor(pl){
    if(pl && pl.groupActivity) return groupColors(pl.groupKey);
    const p=PEOPLE.find(x=>String(x.id)===String(pl.personId));
    return p ? catColors(p) : CAT_COLORS._default;
  }
  function planAvatar(pl, cls='sm'){
    const cc=planColor(pl);
    if(pl && pl.groupActivity){
      return `<div class="avatar ${cls} group-avatar" style="background:linear-gradient(135deg,${cc.solid},${cc.soft});color:#fff">${escapeHtml(planInitials(pl))}</div>`;
    }
    const p=PEOPLE.find(x=>String(x.id)===String(pl.personId));
    return p ? `<div class="avatar ${cls}" style="${avatarBG(p,cc)}">${avatarInner(p)}</div>` : `<div class="avatar ${cls}" style="background:linear-gradient(135deg,${cc.solid},${cc.soft})">H</div>`;
  }

  // Make My Folks reach arrows inherit each person's category accent in both modes.
  if(typeof circleItem === 'function'){
    const _circleItemTheme = circleItem;
    window.circleItem = function(p){
      const el=_circleItemTheme(p);
      const cc=catColors(p);
      if(el){ el.style.setProperty('--person-accent', cc.solid); }
      return el;
    };
  }
  /* The per-sheet dictation buttons are gone — there is one hearth and it is always on
     screen — so what is left to keep honest is the memory review, which is typed and
     explicit and was never a place to speak. */
  function scrubTellIcons(){
    const f=document.getElementById('fsTellLabel'); if(f) f.textContent='Review memory';
    const hint=document.getElementById('detailHint'); if(hint) hint.textContent='Share only what feels useful. Hearth can use it to make future reminders more thoughtful.';
  }
  window.addEventListener('DOMContentLoaded', scrubTellIcons);
  setTimeout(scrubTellIcons, 50);

  if(typeof fsSave === 'function'){
    const _fsSaveFinal = fsSave;
    window.fsSave = function(){
      _fsSaveFinal();
      const capture=document.getElementById('hearthCapture');
      if(capture){ capture.classList.remove('recording'); capture.classList.add('has-reflection'); }
      scrubTellIcons();
    };
  }
  if(typeof openHearthReview === 'function'){
    const _openHearthReviewFinal = openHearthReview;
    window.openHearthReview = function(mode, personName){
      _openHearthReviewFinal(mode, personName);
      const capture=document.getElementById('hearthCapture');
      if(capture) capture.classList.remove('recording','has-reflection');
      scrubTellIcons();
    };
  }
  if(typeof closeHearthReview === 'function'){
    const _closeHearthReviewFinal = closeHearthReview;
    window.closeHearthReview = function(){
      _closeHearthReviewFinal();
      const capture=document.getElementById('hearthCapture');
      if(capture) capture.classList.remove('recording','has-reflection');
      scrubTellIcons();
    };
  }
  /* Two near-copies of `cadenceFor` and `hearthCandidateAction` sat here, added while
     removing visible relationship status chips and described as "internal compatibility
     only". Both silently overrode the originals and both dropped a branch on the way.
     Deleted; the originals carry the null-safety these had added. (The branch they
     dropped was the `deepen` intent, which was itself retired on 2026-08-19 for never
     having had a writer — so the shadowing hid a path that led nowhere.) */
  if(typeof openPerson === 'function'){
    const _openPersonFinal = openPerson;
    window.openPerson = function(id){
      _openPersonFinal(id);
      const p=PEOPLE.find(x=>String(x.id)===String(id));
      if(p){
        /* Two more writes used to sit here, into the hidden #sheetMeta and #sheetGoal.
           Both elements are gone, and with them the class of bug where the source you
           read was not the element the user saw. The cover's own meta line is the one
           remaining fallback, for a person whose `meta` was written after first paint. */
        const coverMeta=document.querySelector('#personBookCover .cover-meta'); if(coverMeta) coverMeta.textContent=p.meta||'Someone important';
      }
      scrubTellIcons();
    };
  }
  if(typeof renderBookCover === 'function'){
    const _renderBookCoverFinal = renderBookCover;
    window.renderBookCover = function(p, mems){
      _renderBookCoverFinal(p, mems);
      const coverMeta=document.querySelector('#personBookCover .cover-meta');
      if(coverMeta) coverMeta.textContent=p?.meta||'Someone important';
    };
  }




  // A plan only earns a calendar affordance once it has an exact moment attached.
  // Loose time buckets stay drafts — there is nothing honest to put in a file yet.
  // See docs/DECISIONS.md, 2026-07-22 (plans can be exported as local Calendar files).
  function planHasRealTime(pl){
    if(!pl) return false;
    if(typeof pl.whenTimestamp==='number' && Number.isFinite(pl.whenTimestamp)) return true;
    const reviewed=pl.calendarEvent;
    return !!(reviewed && reviewed.startAt && Number.isFinite(Date.parse(reviewed.startAt)));
  }
  window.hearthPlanHasExactTime=planHasRealTime;
  const CALENDAR_ICON='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18"/><path d="M8 3v4M16 3v4"/></svg>';

  window.renderPeople = function(){
    const c=document.getElementById('people');
    const restC=document.getElementById('peopleRest');
    if(c){
      c.innerHTML=''; if(restC) restC.innerHTML='';
      const open=tendingOpenPlans().sort((a,b)=>planSortValue(a)-planSortValue(b));
      const sr=document.querySelector('#screen-home .section-row');
      if(!open.length){
        // Empty here is not a backlog cleared — it is an open week. The first-visit
        // version says what Tending is for; the returning one says the week is free.
        const hasPeople=(window.PEOPLE||[]).filter(p=>!p.archived).length>0;
        const title=hasPeople?'Your week is open.':'This is where what you decide to do lives.';
        const sub=hasPeople
          ? 'Nothing is waiting here right now. When you’re ready, the Gathering above brings a few people forward and you choose one small way to show up.'
          : 'Nothing is waiting yet. Add someone who matters, and the first thing you choose to do for them will be held here until the moment comes.';
        // With people, the Gathering entrance sits directly above this — repeating its
        // button here would put two primary actions for one destination on one screen.
        const action=hasPeople?'':'<button class="btn primary" style="margin-top:18px" onclick="openAddPerson()">Add someone</button>';
        c.innerHTML=`<div class="today-empty ui"><div class="today-empty-title">${title}</div><div class="today-empty-sub">${sub}</div>${action}</div>`;
        if(sr) sr.style.display='none';
      }else{
        if(sr) sr.style.display=open.length>1?'flex':'none';
        const next=open[0];
        const cc=planColor(next), title=planLabel(next);
        const hero=document.createElement('article');
        hero.className='t-nudge-card'+(next.groupActivity?' group-plan':'');
        hero.innerHTML=`
          <div class="t-next-row"><span class="t-next-label">Up next</span><span class="t-when">you hoped ${escapeHtml(planDisplayWhen(next))}</span></div>
          <div class="t-person-head" ${next.groupActivity?'':'onclick="openPerson('+next.personId+')"'}>
            ${planAvatar(next,'')}
            <div><div class="t-name">${escapeHtml(title)}</div><div class="t-meta">${escapeHtml(next.groupActivity?'Group activity':(PEOPLE.find(p=>String(p.id)===String(next.personId))?.meta||''))}</div></div>
          </div>
          <div class="t-reason">${escapeHtml(next.what)}</div>
          <div class="t-actions"><button class="btn primary" onclick="event.stopPropagation();completePlan('${next.id}')">${next.groupActivity?'It happened':'I reached out'}</button>${next.groupActivity?'<button class="btn secondary" onclick="event.stopPropagation();openHearthEvening(\'forward\')">Review plan</button>':'<button class="btn secondary" onclick="event.stopPropagation();openPerson('+next.personId+')">Their story</button>'}${(next.groupActivity&&planHasRealTime(next))?`<button class="btn secondary" onclick="event.stopPropagation();hearthOpenCalendarExport('${next.id}')">Review calendar</button>`:''}</div>`;
        c.appendChild(hero);
        if(restC){
          open.slice(1).forEach(pl=>{
            const row=document.createElement('div');
            row.className='t-plan-row'+(pl.groupActivity?' group-plan':'');
            if(!pl.groupActivity) row.onclick=()=>openPerson(pl.personId);
            row.innerHTML=`${planAvatar(pl,'sm')}<div class="t-row-main"><div class="t-row-name">${escapeHtml(planLabel(pl))}</div><div class="t-row-note">${escapeHtml(pl.what)}</div></div><span class="t-when sm">${escapeHtml(planDisplayWhen(pl))}</span>${(pl.groupActivity&&planHasRealTime(pl))?`<button type="button" class="folk-reach t-row-calendar" aria-label="Review the calendar event for ${escapeHtml(planLabel(pl))}" onclick="event.stopPropagation();hearthOpenCalendarExport('${pl.id}')">${CALENDAR_ICON}</button>`:''}`;
            restC.appendChild(row);
          });
        }
      }
    }
    renderCircle();
    renderHearth();
    // The Gathering's entrance lives above the plan list, so it refreshes with it.
    if(typeof window.renderHearthEveningLegend === 'function') window.renderHearthEveningLegend();
    const pc=document.getElementById('profCount'); if(pc) pc.textContent=peopleCountLabel(activePeopleCount());
    const ht=document.getElementById('hearthText'); if(ht) ht.innerHTML=`<b>${peopleCountLabel(activePeopleCount())}</b> live here. Hearth is holding what you told it.`;
    scrubTellIcons();
  };

  window.completePlan = function(planId){
    const pl=(PLANS||[]).find(x=>String(x.id)===String(planId)); if(!pl) return;
    if(!pl.groupActivity && !['reach_out_later','confirmed'].includes(pl.state||'reach_out_later')) return;
    if(typeof setPlanState==='function') setPlanState(pl,pl.groupActivity?'completed':'reflection_pending'); else pl.done=!!pl.groupActivity;
    savePlans();
    if(pl.groupActivity){
      getGroupPlanPeople(pl).forEach(p=>{ tend(p); }); save();
      COMMITMENTS.unshift({ id:Date.now()+Math.random(), personId:null, personName:pl.groupName||groupLabel(pl.groupKey), groupActivity:true, text:pl.what, channel:'Group activity', made:Date.now(), status:'open', outcome:null });
      saveExtras();
      renderPeople();
      showToast(`<b>${escapeHtml(pl.groupName||groupLabel(pl.groupKey))}</b> happened. Hearth will ask what should be remembered.`);
      return;
    }
    const p=PEOPLE.find(x=>String(x.id)===String(pl.personId));
    renderPeople();
    if(p && typeof window.showReachOutOutcome==='function') window.showReachOutOutcome(pl.id);
  };

  window.showReachOutOutcome=function(planId){
    const pl=(PLANS||[]).find(x=>String(x.id)===String(planId));
    const p=pl&&(PEOPLE||[]).find(x=>String(x.id)===String(pl.personId));
    const card=tendingFollowUpCard();
    if(!pl||!p||!card) return;
    const first=escapeHtml(String(p.name||'').split(' ')[0]||'them');
    hhFollowedUp=true;
    card.innerHTML=`<div class="tf-card"><p class="tf-q">What happened when you reached out to <b>${first}</b>?</p><div class="tf-sub">Choose the answer that fits right now.</div><div class="tf-opts reach-outcomes"><button type="button" class="tf-btn" onclick="answerReachOutPlan('${escapeHtml(String(pl.id))}','connected')">We connected</button><button type="button" class="tf-btn ghost" onclick="answerReachOutPlan('${escapeHtml(String(pl.id))}','waiting')">I’m waiting to hear back</button><button type="button" class="tf-btn ghost" onclick="answerReachOutPlan('${escapeHtml(String(pl.id))}','hard')">It felt hard</button><button type="button" class="tf-btn ghost" onclick="answerReachOutPlan('${escapeHtml(String(pl.id))}','not_reached')">I didn’t reach out</button></div></div>`;
  };
  window.answerReachOutPlan=function(planId,outcome){
    const pl=(PLANS||[]).find(x=>String(x.id)===String(planId));
    const p=pl&&(PEOPLE||[]).find(x=>String(x.id)===String(pl.personId));
    if(!pl||!p||!['reflection_pending','waiting_for_reply'].includes(pl.state)) return;
    pl.reachOutOutcome=outcome;
    pl.reflectionPromptDisposition=outcome;
    if(outcome==='waiting'){
      setPlanState(pl,'waiting_for_reply');
      // The reaching out happened; only the reply hasn't. Same reason as answerIntention.
      tend(p); save();
      savePlans(); renderPeople();
      const card=tendingFollowUpCard();
      if(card) card.innerHTML='<div class="tf-card"><p class="tf-q">Hearth can hold the waiting.</p><div class="tf-sub">Nothing else is needed right now.</div><div class="tf-opts"><button type="button" class="tf-btn ghost" onclick="closeFollowUp()">Done</button></div></div>';
      return;
    }
    if(outcome==='not_reached'){
      setPlanState(pl,'reach_out_later');
      savePlans(); renderPeople();
      const card=tendingFollowUpCard();
      if(card) card.innerHTML=`<div class="tf-card"><p class="tf-q">That’s okay.</p><div class="tf-sub">Would you like Hearth to keep the intention?</div><div class="tf-opts"><button type="button" class="tf-btn" onclick="closeFollowUp()">Keep in Tending</button><button type="button" class="tf-btn ghost" onclick="releaseReachOutPlan('${escapeHtml(String(pl.id))}')">Let it go</button></div></div>`;
      return;
    }
    setPlanState(pl,'completed');
    pl.completedAt=Date.now();
    savePlans();
    tend(p); save();
    renderPeople(); closeFollowUp();
    if(typeof window.openHearthReviewForSource==='function'){
      window.openHearthReviewForSource({sourceType:'plan',sourceId:String(pl.id),sourceName:p.name,personIds:[String(p.id)],participantSnapshot:[{id:String(p.id),name:p.name}],idempotencyKey:`memory:plan:${pl.id}`});
      const title=document.getElementById('memoryReviewTitle');
      if(title) title.textContent='Anything from that moment worth remembering?';
      const rest=document.getElementById('fsRest');
      if(rest) rest.textContent='Add a few words if there is something you want Hearth to keep.';
    }
  };
  window.releaseReachOutPlan=function(planId){
    const pl=(PLANS||[]).find(x=>String(x.id)===String(planId)); if(!pl) return;
    setPlanState(pl,'released'); pl.releasedAt=Date.now(); savePlans(); closeFollowUp(); renderPeople();
  };

  // Keep Hearth Gathering staged and navigable.

  // Strip lingering text/copy issues and keep labels clean after renders.
  if(typeof showToast === 'function'){
    const _showToastFinal=showToast;
    window.showToast=function(msg){ return _showToastFinal(cleanEmoji(String(msg||''))); };
  }

  const _renderHearthRewardFinal=renderHearthReward;
  window.renderHearthReward=function(){
    _renderHearthRewardFinal();
    const copy=document.querySelector('#hearthEveningReward .he-reward-copy');
    if(copy) copy.innerHTML=copy.innerHTML.replace(/undefined/g,'');
  };

  // Run a cleanup after dynamic sheets render.
  window.addEventListener('DOMContentLoaded',()=>setTimeout(()=>{
    scrubTellIcons();
  },80));
})();


/* ── Hearth functional stabilization: 4-step Hearth Gathering, clearer recording confirm, modal accessibility ── */
(function(){
  const q = (sel, root=document) => root.querySelector(sel);
  const qa = (sel, root=document) => Array.from(root.querySelectorAll(sel));
  const safe = (fn, fallback='') => { try { return fn(); } catch(e){ console.warn('[Hearth safe]', e); return fallback; } };
  const stripEmojiStrict = value => String(value || '').replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF]/gu,'').replace(/\s{2,}/g,' ').trim();

  window.hearthEveningDistanceLabel = function(){
    return safe(()=>daysUntilHearthEveningLabel(nextHearthEveningDate()), 'Hearth Gathering soon');
  };

  function heEnsureState(){
    if(!window.HE_STAGE) window.HE_STAGE = 'arrive';
    if(!window.HEARTH_EVENING && typeof loadHearthEvening === 'function') loadHearthEvening();
  }
  function heStats(){
    const weekAgo=Date.now()-7*86400000;
    return {
      memories: safe(()=>collectMemoryItems().filter(x=>(x.ts||0)>=weekAgo).length,0),
      completed: safe(()=> (COMMITMENTS||[]).filter(c=>c.status==='closed' && (c.closed||0)>=weekAgo).length,0),
      open: safe(()=> (COMMITMENTS||[]).filter(c=>c.status==='open').length,0),
      candidates: safe(()=>hearthPriorityCandidates().length,0),
      planned: safe(()=>activePlans().length,0)
    };
  }
  function heSettingControls(){
    heEnsureState();
    const next=safe(()=>nextHearthEveningDate(), new Date());
    return `<div class="wrapped-settings he-settings-inline">
      <div>
        <div class="he-field-label">Day</div>
        <select class="he-select" onchange="updateHearthEveningSetting('day',this.value); heSetHearthEveningStage(window.HE_STAGE||'arrive')">
          ${HE_DAYS.map((d,i)=>`<option value="${i}" ${HEARTH_EVENING.day===i?'selected':''}>${d}</option>`).join('')}
        </select>
      </div>
      <div>
        <div class="he-field-label">Time</div>
        <input class="he-time" type="time" value="${HEARTH_EVENING.time||'20:00'}" onchange="updateHearthEveningSetting('time',this.value); heSetHearthEveningStage(window.HE_STAGE||'arrive')">
      </div>
      <div class="he-next-line">Next Hearth Gathering: <b>${escapeHtml(heDateLabel(next))}</b> at <b>${escapeHtml(displayHearthTime(HEARTH_EVENING.time))}</b></div>
    </div>`;
  }
  function heArriveMarkup(){
    const stats=heStats();
    return `<section class="wrapped-hero ui he-stage-panel he-arrive-panel">
      <div class="wrapped-hero-top">
        <div>
          <div class="he-kicker">Hearth Gathering</div>
          <div class="wrapped-hero-title">Take a breath. Hearth has been holding the week.</div>
          <div class="wrapped-hero-sub">First, look back at the memories, promises, and open threads from the past few days. Then choose who and what to tend next.</div>
        </div>
        <div class="wrapped-hero-orb" aria-hidden="true"></div>
      </div>
      <div class="wrapped-stats">
        <div class="wrapped-stat"><b>${stats.memories}</b><span>memories</span></div>
        <div class="wrapped-stat"><b>${stats.completed}</b><span>promises</span></div>
      </div>
      ${heSettingControls()}
      <div class="he-stage-row in-panel">
        <div class="he-stage-note">Here is what Hearth noticed this week. You can change your weekly time anytime.</div>
        <button class="he-stage-btn" onclick="heSetHearthEveningStage('lookback')">Start Hearth Gathering</button>
      </div>
    </section>`;
  }
  function heLookbackMarkup(){
    const stats=heStats();
    return `<div id="hearthLastWeek" class="he-stage-panel"></div>
      <div class="he-stage-row he-stage-row-standalone">
        <div class="he-stage-note">Now turn what happened last week into a few specific acts of care for the week ahead.</div>
        <button class="he-stage-btn" onclick="heSetHearthEveningStage('forward')">Plan next week</button>
      </div>`;
  }
  function heForwardMarkup(){
    return `<section class="wrapped-panel wrapped-forward ui he-stage-panel">
      <div class="wrapped-kicker">Planning forward</div>
      <h3>Who is on your mind this week?</h3>
      <p>These are the people something is coming up for. You choose what showing up looks like.</p>
    </section>
    <div id="hearthPlanner"></div>
    <section class="wrapped-panel wrapped-calendar ui he-stage-panel">
      <div class="wrapped-kicker">Carried into the week</div>
      <h3>Your tending plan</h3>
      <p>Each commitment lands in Tending and is ready to be backed by calendar time. During the week, Hearth reminds you of your own promise.</p>
      <div id="hearthThisWeekPlan"></div>
    </section>`;
  }
  function heRewardMarkup(){
    const plans=safe(()=>activePlans(),[]);
    const names=plans.map(pl=>{
      if(pl.groupActivity) return pl.groupName || (typeof groupLabel==='function'?groupLabel(pl.groupKey):'your people');
      const p=PEOPLE.find(x=>String(x.id)===String(pl.personId));
      return p ? p.name.split(' ')[0] : null;
    }).filter(Boolean).slice(0,4);
    return `<div class="he-reward ui he-stage-panel">
      <div class="he-reward-mark"></div>
      <div class="he-reward-title">This week has care built in.</div>
      <div class="he-reward-copy">You gave the coming week a shape of care${names.length?` — especially for <b>${escapeHtml(names.join(', '))}</b>`:''}. Small, specific attention can change the way someone experiences their week.</div>
      <div class="he-stage-row in-panel reward-row">
        <div class="he-stage-note">Your plans are in Tending now. Come back and tell Hearth how it went.</div>
        <button class="he-stage-btn" onclick="completeHearthEvening()">Return to ${escapeHtml(window.heReturnLabel ? window.heReturnLabel() : 'Tending')}</button>
      </div>
    </div>`;
  }
  /* Moving between stages fades the body, because only the body changed. Opening the
     Gathering passes fade:false — the whole layer is already fading in, and fading the
     body inside that fade made the surface arrive twice. */
  function heRenderBody({fade=true}={}){
    heEnsureState();
    const stage = window.HE_STAGE || 'arrive';
    const body=q('#heStageBody');
    if(!body) return;
    body.classList.remove('he-fade-in');
    if(fade){ void body.offsetWidth; body.classList.add('he-fade-in'); }
    body.innerHTML = stage==='lookback' ? heLookbackMarkup() : stage==='forward' ? heForwardMarkup() : stage==='reward' ? heRewardMarkup() : heArriveMarkup();
    if(stage==='lookback'){
      const stats=heStats();
      const look=q('#hearthLastWeek');
      if(look && typeof renderHearthLookBack === 'function') renderHearthLookBack(look, {memCount:stats.memories, plannedCount:stats.planned, candidateCount:stats.candidates, openCount:stats.open, closedCount:stats.completed});
    }
    if(stage==='forward'){
      if(typeof renderHearthPlanner === 'function') renderHearthPlanner();
      if(typeof renderHearthPlanShelf === 'function') renderHearthPlanShelf(q('#hearthThisWeekPlan'));
    }
    window.scrubTellIconsFinal && window.scrubTellIconsFinal();
    window.syncHiddenStates && window.syncHiddenStates();
  }

  const HE_GATHERING_PROGRESS_KEY='hearth_gathering_progress_v1';
  function gatheringWeekKey(date=new Date()){
    const d=new Date(date); d.setHours(0,0,0,0);
    d.setDate(d.getDate()-((d.getDay()+6)%7));
    return d.toISOString().slice(0,10);
  }
  function readGatheringProgress(){
    try{
      const value=JSON.parse(localStorage.getItem(HE_GATHERING_PROGRESS_KEY)||'null');
      if(value?.weekKey!==gatheringWeekKey()){
        localStorage.removeItem(HE_GATHERING_PROGRESS_KEY);
        return null;
      }
      return value&&value.version===1&&value.inProgress&&['arrive','lookback','forward','reward'].includes(value.stage)
        ? value
        : null;
    }catch(e){ return null; }
  }
  function saveGatheringProgress(){
    try{
      const serialized=JSON.stringify({
        version:1,
        inProgress:true,
        weekKey:gatheringWeekKey(),
        stage:window.HE_STAGE||'arrive',
        gatherStepDone:!!window.HE_GATHER_STEP_DONE,
        currentPersonId:q('#heSwipeCurrentCardV21')?.dataset?.personId||null,
        updatedAt:Date.now()
      });
      if(typeof window.hearthSafeSet==='function') window.hearthSafeSet(HE_GATHERING_PROGRESS_KEY,serialized);
      else localStorage.setItem(HE_GATHERING_PROGRESS_KEY,serialized);
    }catch(e){}
  }
  function clearGatheringProgress(){
    try{ localStorage.removeItem(HE_GATHERING_PROGRESS_KEY); }catch(e){}
  }
  window.hearthGatheringProgress={read:readGatheringProgress,save:saveGatheringProgress,clear:clearGatheringProgress};

  window.renderHearthEveningLegend = function(){
    const el=q('#hearthEveningLegend');
    if(!el) return;
    // Before there is anyone to bring forward, the entrance would promise something
    // the Gathering cannot deliver. The empty state carries the invitation instead.
    if(!(window.PEOPLE||[]).filter(p=>!p.archived).length){ el.hidden=true; el.innerHTML=''; el.onclick=null; return; }
    el.hidden=false;
    el.setAttribute('role','button'); el.setAttribute('tabindex','0'); el.setAttribute('aria-label','Open Hearth Gathering');
    heEnsureState();
    const stats=heStats();
    const distance=String(window.hearthEveningDistanceLabel ? window.hearthEveningDistanceLabel() : 'Hearth Gathering soon');
    const ritualLabel=distance.replace(/^Hearth Gathering\s*/i,'').trim();
    const progress=readGatheringProgress();
    /* The card used to end with a large chevron as well as the line below. Two arrows for
       one tap target, and the chevron sat centred against a four-line block while the words
       it repeated sat at the bottom. The sentence says what happens; that is enough. */
    el.innerHTML=`<div class="he-legend-glow"></div>
      <div class="he-legend-main">
        <div class="he-legend-kicker">${progress?'IN PROGRESS':`HEARTH GATHERING${ritualLabel?` · ${escapeHtml(ritualLabel.toUpperCase())}`:''}`}</div>
        <div class="he-legend-title">This week already has care built in.</div>
        <div class="he-legend-sub">${progress?'Continue where you left off.':(stats.planned?`${stats.planned} tending promise${stats.planned===1?' is':'s are'} warming the week.`:'Look back at the week, and choose who you want to make time for.')}</div>
        <div class="he-legend-cta">${progress?'Continue':'Open'} Hearth Gathering →</div>
      </div>`;
    el.onclick=()=>openHearthEvening();
    el.onkeydown=event=>{ if(event.key==='Enter'||event.key===' '){ event.preventDefault(); openHearthEvening(); } };
  };

  // The Gathering presents over whatever screen it was entered from, and returns
  // the user there. Anything outside the layer is taken out of the reading and
  // focus order while it is up; the navigation stays reachable.
  // The four screens the Gathering can be entered from and returned to. An `insights`
  // entry sat here naming a fifth that was deleted long ago.
  /* The four places the Gathering can be entered from and returned to. `profile: 'You'`
     sat here until You stopped being a destination; Plan took its position in the bar. */
  const HE_SCREEN_NAMES={home:'Tending', circle:'My Folks', tales:'Tales', plan:'Plan'};
  function heCurrentScreen(){
    const open=Array.from(document.querySelectorAll('.screen')).find(el=>el.style.display!=='none');
    return open ? String(open.id||'').replace(/^screen-/,'') : 'home';
  }
  window.heReturnScreen = window.heReturnScreen || 'home';
  let heGatheringReturnFocus=null;
  window.heReturnLabel = function(){ return HE_SCREEN_NAMES[window.heReturnScreen] || 'Tending'; };
  function heSetLayerOpen(open){
    const layer=q('#hearthGatheringLayer');
    if(layer){
      layer.classList.toggle('show', open);
      if(open){ layer.removeAttribute('aria-hidden'); try{ layer.inert=false; }catch(e){} }
      else { layer.setAttribute('aria-hidden','true'); try{ layer.inert=true; }catch(e){} }
    }
    const behind=[q('#appHeader'), ...qa('.screen')];
    behind.forEach(el=>{
      if(!el) return;
      if(open){ el.setAttribute('aria-hidden','true'); try{ el.inert=true; }catch(e){} }
      else { el.removeAttribute('aria-hidden'); try{ el.inert=false; }catch(e){} }
    });
  }
  window.openHearthEvening = function(stage){
    heEnsureState();
    if(typeof stage==='string'&&!TALES_RITUAL_OPEN) window.HE_GATHER_STEP_DONE=false;
    if(!TALES_RITUAL_OPEN){
      window.heReturnScreen = heCurrentScreen();
      heGatheringReturnFocus=document.activeElement&&document.activeElement!==document.body?document.activeElement:q('#hearthEveningLegend');
    }
    TALES_RITUAL_OPEN = true;
    const progress=readGatheringProgress();
    window.HE_STAGE = typeof stage==='string' ? stage : (progress?.stage||'arrive');
    if(progress && typeof stage!=='string'){
      window.HE_GATHER_STEP_DONE=!!progress.gatherStepDone;
      window.HE_RESUME_PERSON_ID=progress.currentPersonId||null;
    }
    const eve=q('#talesEvening');
    if(eve){
      eve.dataset.stage=window.HE_STAGE;
      /* Each stage names itself, and the flow is four screens long — a step rail on top
         of that was built, hidden by a later rule, and then deleted from the DOM again
         by a third. Nobody ever saw it. */
      eve.innerHTML = `<button class="he-back ui" onclick="closeHearthEvening()">← Back to ${escapeHtml(window.heReturnLabel())}</button><div id="heStageBody" class="he-stage-body"></div>`;
    }
    heSetLayerOpen(true);
    heRenderBody({fade:false});
    saveGatheringProgress();
    setTimeout(()=>q('#hearthGatheringScroll')?.scrollTo({top:0,behavior:'auto'}),30);
    requestAnimationFrame(()=>q('#talesEvening .he-back')?.focus({preventScroll:true}));
  };
  window.closeHearthEvening = function(){
    const back=window.heReturnScreen||'home';
    TALES_RITUAL_OPEN = false;
    HEARTH_REWARD_OPEN = false;
    const eve=q('#talesEvening');
    if(eve) eve.dataset.stage=window.HE_STAGE||'arrive';
    heSetLayerOpen(false);
    if(typeof go === 'function' && heCurrentScreen()!==back) go(back);
    if(typeof renderTalesLibrary === 'function') renderTalesLibrary();
    renderHearthEveningLegend();
    const returnFocus=heGatheringReturnFocus; heGatheringReturnFocus=null;
    if(returnFocus&&document.contains(returnFocus)) requestAnimationFrame(()=>returnFocus.focus({preventScroll:true}));
  };
  // Choosing a tab while the Gathering is up leaves it. The user asked to be
  // somewhere else, and a layer left hanging over a screen they did not enter it
  // from is a trap with no obvious way out.
  const _goBeforeGathering = window.go;
  if(typeof _goBeforeGathering === 'function'){
    window.go = function(){
      if(TALES_RITUAL_OPEN){
        TALES_RITUAL_OPEN=false;
        HEARTH_REWARD_OPEN=false;
        heSetLayerOpen(false);
        heGatheringReturnFocus=null;
      }
      return _goBeforeGathering.apply(this, arguments);
    };
  }
  window.heSetHearthEveningStage = function(stage){
    const allowed=new Set(['arrive','lookback','forward','reward']);
    window.HE_STAGE = allowed.has(stage) ? stage : 'arrive';
    const eve=q('#talesEvening');
    if(eve) eve.dataset.stage=window.HE_STAGE;
    heRenderBody();
    saveGatheringProgress();
    setTimeout(()=>q('#hearthGatheringScroll')?.scrollTo({top:0,behavior:'auto'}),30);
    requestAnimationFrame(()=>{
      const heading=q('#heStageBody h1,#heStageBody h2,#heStageBody h3,#heStageBody .wrapped-hero-title,#heStageBody .he-reward-title');
      if(heading){ heading.setAttribute('tabindex','-1'); heading.focus({preventScroll:true}); }
    });
  };
  window.renderHearthEvening = function(){
    renderHearthEveningLegend();
    heSetLayerOpen(TALES_RITUAL_OPEN);
    if(TALES_RITUAL_OPEN){
      if(!q('#heStageBody')) openHearthEvening(window.HE_STAGE||'arrive');
      else heRenderBody();
    }
  };

  // Group-safe plan shelf.
  window.finishHearthEvening = function(){
    HEARTH_REWARD_OPEN=true;
    window.HE_STAGE='reward';
    heSetHearthEveningStage('reward');
  };
  window.completeHearthEvening = function(){
    clearGatheringProgress();
    window.HE_STAGE='arrive';
    window.HE_GATHER_STEP_DONE=false;
    window.HE_SWIPE_UNDO_STACK=[];
    if(window.hearthFirstGathering?.finish) window.hearthFirstGathering.finish();
    closeHearthEvening();
  };

  // Typed manual entry and confirmation. Realtime speech is owned by HearthAgent.
  let fsPending = null;
  window.fsResetTell = function(){
    const btn=q('#fsTell'); if(btn) btn.classList.remove('recording','processing','confirming');
    const label=q('#fsTellLabel'); if(label) label.textContent='Review memory';
    const capture=q('#hearthCapture'); if(capture) capture.classList.remove('recording','processing','confirming');
  };
  function fsSetRest(text){ const rest=q('#fsRest'); if(rest) rest.textContent=text||''; }
  function fsShowConfirm(text, source){
    const capture=q('#hearthCapture'), ref=q('#fsReflect'), ta=q('#fsText');
    const names = (fsMode==='person'||fsMode==='followup') && fsPersonName ? [fsPersonName] : (typeof detectMentioned==='function' ? detectMentioned(text||'') : []);
    const about = names.length ? names[0] : null;
    fsPending = { text: (text||'').trim(), source: source||'typed', personName: about, mode:fsMode };
    window.__hearthLastPending = fsPending;
    if(capture){ capture.classList.remove('recording','processing'); capture.classList.add('confirming'); }
    setHearthCaptureStage('review');
    if(ta) ta.value='';
    fsSetRest('');
    if(ref){
      ref.innerHTML = `<div class="fs-confirm-card"><div class="fs-confirm-kicker">Ready to review</div><div class="fs-confirm-title">${about?`Something about ${escapeHtml(about)} stood out.`:'Something from your day stood out.'}</div><div class="fs-confirm-copy">${about?`Save this to ${escapeHtml(about)}'s Memory Book?`:'Keep this as a memory from the week?'}</div><div class="fs-confirm-actions"><button class="fs-keep" onclick="fsKeepPending()">Keep this</button><button class="fs-letgo" onclick="fsLetGoPending()">Let it go</button></div></div>`;
      ref.classList.add('show');
    }
    const label=q('#fsTellLabel'); if(label) label.textContent='Save this memory?';
    const btn=q('#fsTell'); if(btn){ btn.classList.remove('recording'); btn.classList.add('confirming'); }
  }
  /* ---- Real speech-to-text engine (shared by the review surface + detail sheet) ---- */
  window.hearthSpeech=(function(){
    const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
    let rec=null, finalText='', onUpdate=null, active=false;
    function supported(){ return !!SR; }
    function start(cb){
      if(!SR) return false;
      stopInternal();
      finalText=''; onUpdate=cb; active=true;
      rec=new SR();
      rec.continuous=true; rec.interimResults=true; rec.lang=navigator.language||'en-US';
      rec.onresult=function(e){
        let interim='';
        for(let i=e.resultIndex;i<e.results.length;i++){
          const t=e.results[i][0].transcript;
          if(e.results[i].isFinal) finalText+=t+' '; else interim+=t;
        }
        if(onUpdate) onUpdate((finalText+interim).trim(), null);
      };
      rec.onerror=function(e){
        if(e.error==='not-allowed'||e.error==='service-not-allowed'||e.error==='audio-capture'){
          active=false;
          if(onUpdate) onUpdate(null, e.error);
        }
      };
      rec.onend=function(){ if(active){ try{rec.start();}catch(err){} } }; // Safari ends on silence; keep going until user stops
      try{ rec.start(); }catch(err){ active=false; return false; }
      return true;
    }
    function stopInternal(){ if(rec){ try{rec.onend=null; rec.stop();}catch(e){} rec=null; } }
    function stop(){ active=false; stopInternal(); const out=finalText.trim(); finalText=''; return out; }
    return {supported:supported, start:start, stop:stop};
  })();
  /* ------------------------------------------------------------------------ */

  window.fsPrimary = function(){
    const ta=q('#fsText'); const text=(ta?.value||'').trim();
    if(fsPending){ return; }
    if(text){ fsShowConfirm(text,'text'); return; }
    const rest=q('#fsRest'); if(rest) rest.textContent='Add a few words before reviewing this memory.';
    ta?.focus();
  };
  window.fsKeepPending = function(){
    if(!fsPending){ fsResetTell(); return; }
    const text=fsPending.text || '(voice note)';
    const capture=q('#hearthCapture'), ref=q('#fsReflect');
    let person = null;
    if(fsPending.personName){ person=PEOPLE.find(p=>p.name===fsPending.personName || p.name.split(' ')[0]===fsPending.personName); }
    if(person){
      addMemory(person.id,{text, source:fsPending.source, kind:'memory', tone:'good', detailed:true});
      if(ref){ ref.innerHTML=`<div class="fs-confirm-card saved"><div class="fs-confirm-kicker">Saved to ${escapeHtml(person.name.split(' ')[0])}'s book</div><div class="fs-confirm-title">What should Hearth remember?</div><div class="fs-confirm-copy">This is now in their Memory Book in Tales. You can add more anytime.</div><div class="fs-confirm-actions"><button class="fs-keep" onclick="closeHearthReview()">Done</button><button class="fs-letgo" onclick="fsStartNewReflection()">Add more</button></div></div>`; ref.classList.add('show'); }
      if(typeof renderPeople==='function') renderPeople(); if(typeof renderTalesLibrary==='function') renderTalesLibrary();
    } else {
      const today=new Date().toISOString().slice(0,10);
      STORIES.unshift({ date:today, text, ts:Date.now() }); saveExtras();
      if(ref){ ref.innerHTML=`<div class="fs-confirm-card saved"><div class="fs-confirm-kicker">Kept for this week</div><div class="fs-confirm-title">Hearth will remember this.</div><div class="fs-confirm-copy">This can help shape your next Hearth Gathering and who you choose to tend.</div><div class="fs-confirm-actions"><button class="fs-keep" onclick="closeHearthReview()">Done</button><button class="fs-letgo" onclick="fsStartNewReflection()">Add more</button></div></div>`; ref.classList.add('show'); }
      if(typeof renderHearth==='function') renderHearth(); if(typeof renderTalesLibrary==='function') renderTalesLibrary();
    }
    fsPending=null;
    if(capture){ capture.classList.remove('recording','processing'); capture.classList.add('confirming','has-reflection'); }
    fsResetTell();
  };
  window.fsLetGoPending = function(){
    fsPending=null;
    const ref=q('#fsReflect');
    if(ref){ ref.innerHTML=`<div class="fs-confirm-card"><div class="fs-confirm-kicker">Let go</div><div class="fs-confirm-title">Nothing was saved.</div><div class="fs-confirm-copy">You can always add a memory later.</div><div class="fs-confirm-actions"><button class="fs-keep" onclick="closeHearthReview()">Close</button><button class="fs-letgo" onclick="fsStartNewReflection()">Write another</button></div></div>`; ref.classList.add('show'); }
    fsResetTell();
  };
  const _openHearthReviewStable = window.openHearthReview;
  window.openHearthReview = function(mode, personName){
    _openHearthReviewStable(mode, personName);
    fsPending=null; fsResetTell();
    const rest=q('#fsRest'), ref=q('#fsReflect');
    if(rest){ rest.textContent = (mode==='person'||mode==='followup') && personName ? `Share only what feels worth remembering.` : `What would you like to share?`; }
    if(ref){ ref.classList.remove('show'); ref.innerHTML=''; }
    window.scrubTellIconsFinal && window.scrubTellIconsFinal(); window.syncHiddenStates && window.syncHiddenStates();
  };
  const _closeHearthReviewStable = window.closeHearthReview;
  window.closeHearthReview = function(){
    fsPending=null; fsResetTell();
    _closeHearthReviewStable();
    window.syncHiddenStates && window.syncHiddenStates();
  };

  // Accessibility and hidden overlay integrity.
  window.syncHiddenStates = function(){
    qa('.sheet, .crop-sheet, #overlay').forEach(el=>{
      const open = el.classList.contains('show');
      /* A sheet can be open and still not be the one in front — Edit presents over the
         person profile. Treating "open" as "reachable" here handed interaction back to
         the layer underneath the moment anything called this. */
      const covered = el.classList.contains('sheet-covered');
      if(open){ el.removeAttribute('aria-hidden'); try{ el.inert=covered; }catch(e){} }
      else { el.setAttribute('aria-hidden','true'); try{ el.inert=true; }catch(e){} }
    });
    window.healShellInteractivity && window.healShellInteractivity();
  };
  // Several independent flows (Show Up, remove-person, capture at the fire, calendar export,
  // quick capture) each disable the app shell while their modal is up and restore it
  // on their own close path. If those flows ever nest or close out of order, the nav
  // and screens can be left inert/aria-hidden with nothing visible on top — dead taps.
  // Whenever no modal is actually open, force the shell back to interactive.
  const MODAL_OPEN_SELECTOR='.sheet.show, .crop-sheet.show, #overlay.show, .reach-prompt.show, .he-calendar-export.show, .onboarding-shell.show, .hearth-gathering-layer.show, .settings-layer.show';
  window.healShellInteractivity = function(){
    if(document.querySelector(MODAL_OPEN_SELECTOR)) return;
    qa('.phone, .screen, nav.navbar').forEach(el=>{
      if(el.inert || el.hasAttribute('aria-hidden')){
        try{ el.inert=false; }catch(e){}
        el.removeAttribute('aria-hidden');
      }
    });
  };
  // Last-resort heal: an inert shell swallows taps silently, but the tap still lands
  // on the document — so the first tap after a stuck state repairs it.
  document.addEventListener('pointerdown', ()=>{ window.healShellInteractivity && window.healShellInteractivity(); }, true);
  const observer=new MutationObserver(()=>{ window.syncHiddenStates && window.syncHiddenStates(); });
  window.addEventListener('DOMContentLoaded',()=>{
    window.syncHiddenStates && window.syncHiddenStates();
    qa('.sheet, .crop-sheet, #overlay, .reach-prompt, .he-calendar-export, .onboarding-shell').forEach(el=>observer.observe(el,{attributes:true,attributeFilter:['class','style']}));
  });

  // Remove visible micro-icons and retired labels after every render pass.
  window.scrubTellIconsFinal = function(){
    const tell=q('#fsTell'); if(tell) qa('svg',tell).forEach(svg=>svg.remove());
    const tellLabel=q('#fsTellLabel');
    if(tellLabel && !/Save this/.test(tellLabel.textContent||'')) tellLabel.textContent='Review memory';
    qa('body *').forEach(el=>{
      if(el.children.length===0 && el.textContent){
        const t=el.textContent;
        /* This used to rewrite "the fire" into "Hearth" on every render pass, in every
           leaf element in the document, because the source strings still said it. They
           say Hearth now, so the rename lives in the copy rather than in a sweep that
           quietly repaired it after the fact. */
        const nt=stripEmojiStrict(t).replace(/HearthReview/g,'Hearth');
        if(nt!==t) el.textContent=nt;
      }
    });
  };
  const _renderPeopleClean = window.renderPeople;
  if(typeof _renderPeopleClean === 'function') window.renderPeople=function(){ _renderPeopleClean(); window.scrubTellIconsFinal && window.scrubTellIconsFinal(); window.syncHiddenStates && window.syncHiddenStates(); };
  const _renderTalesClean = window.renderTalesLibrary;
  if(typeof _renderTalesClean === 'function') window.renderTalesLibrary=function(){ _renderTalesClean(); renderHearthEveningLegend(); window.scrubTellIconsFinal && window.scrubTellIconsFinal(); window.syncHiddenStates && window.syncHiddenStates(); };
  if(typeof showToast === 'function'){
    const _toast = showToast;
    window.showToast = function(msg){ return _toast(stripEmojiStrict(String(msg||'').replace(/HearthReview/g,'Hearth'))); };
  }
  window.addEventListener('DOMContentLoaded',()=>setTimeout(()=>{ renderHearthEveningLegend(); window.scrubTellIconsFinal && window.scrubTellIconsFinal(); window.syncHiddenStates && window.syncHiddenStates(); },100));
})();


/* ===== source: <script id="hearth-state-bridge"> (originally line 4422) ===== */

/* Bridge top-level Hearth state into window.* so onboarding can update the real app state. */
(function(){
  const bridge = (name) => {
    try {
      if (Object.prototype.hasOwnProperty.call(window, name)) return;
      Object.defineProperty(window, name, {
        configurable: true,
        get(){ try { return eval(name); } catch(e){ return undefined; } },
        set(v){ try { eval(name + ' = v'); } catch(e){ window['__' + name] = v; } }
      });
    } catch(e) {}
  };
  ['PEOPLE','nextId','GROUPS','STORIES','EVENTS','COMMITMENTS','PLANS','HEARTH_EVENING','CATEGORIES'].forEach(bridge);
})();

/* One private Group sheet, reached from My Folks and from a person's page.

   It opens on the people in the group, because that is what opening a group is for: who is in
   Startup Network, and a tap through to any of them. Edit turns the same sheet into the editor —
   rename, choose who is in it, delete it — which is the fallback for everything a sentence to
   Hearth can also do. The caller supplies the people the user may choose; a caller may
   intentionally supply only some people deliberately added there, never a whole Contacts
   import. A group needs only a name: people can come later, one at a time, the way they are
   met. */
(function(){
  const q=id=>document.getElementById(id);
  let editorState=null;
  function candidatePeople(){
    const allowed=new Set((editorState?.candidateIds||[]).map(String));
    return (window.PEOPLE||[]).filter(person=>!person.archived&&allowed.has(String(person.id)));
  }
  function selectedIds(){
    return Array.from(q('hearthGroupEditorPeople')?.querySelectorAll('input[type="checkbox"]:checked')||[]).map(input=>String(input.value));
  }
  function syncSave(){
    const save=q('hearthGroupEditorSave'); if(!save) return;
    save.disabled=!hearthNormalizeGroupName(q('hearthGroupEditorName')?.value);
    save.textContent=editorState?.groupId?'Save changes':'Create group';
  }
  /* Who is in it first, then everyone else, each by name — so editing a group of fourteen
     starts on the fourteen rather than somewhere in a list of everybody. */
  function renderPeopleChoices(chosen){
    const mount=q('hearthGroupEditorPeople'); if(!mount) return;
    const checked=new Set((chosen||[]).map(String));
    const byName=(a,b)=>String(a.name||'').localeCompare(String(b.name||''),undefined,{sensitivity:'base'});
    const people=candidatePeople();
    const ordered=[...people.filter(person=>checked.has(String(person.id))).sort(byName),...people.filter(person=>!checked.has(String(person.id))).sort(byName)];
    mount.innerHTML='';
    ordered.forEach(person=>{
      const label=document.createElement('label'); label.className='hearth-group-member-choice';
      const input=document.createElement('input'); input.type='checkbox'; input.value=String(person.id); input.checked=checked.has(String(person.id));
      const text=document.createElement('span'); text.textContent=person.name;
      input.addEventListener('change',syncSave); label.append(input,text); mount.appendChild(label);
    });
    if(!ordered.length){
      const empty=document.createElement('p'); empty.className='hearth-group-editor-empty'; empty.textContent='No one is in My Folks yet. You can name the group now and add people later.'; mount.appendChild(empty);
    }
  }
  /* The group as it is now: its people, each a way through to their page. Read fresh every
     time, so a change made in conversation while the sheet is open is what it shows. */
  function renderView(){
    const group=editorState?.groupId?window.HearthGroups?.get(editorState.groupId):null;
    if(!group||group.state!=='active'){ window.closeHearthGroupEditor(); return; }
    const people=hearthGroupMemberPeople(group);
    q('hearthGroupEditorTitle').textContent=group.name;
    q('hearthGroupViewEdit').setAttribute('aria-label',`Edit ${group.name}`);
    q('hearthGroupEditorCopy').textContent=people.length?`${hearthPeopleCount(people.length)} · Private to your Hearth`:'Private to your Hearth';
    const mount=q('hearthGroupViewMembers'); mount.innerHTML='';
    people.forEach(person=>{
      const row=document.createElement('button'); row.type='button'; row.className='hearth-group-view-person';
      row.dataset.personId=String(person.id);
      const name=document.createElement('span'); name.className='hearth-group-view-person-name'; name.textContent=person.name;
      const meta=document.createElement('span'); meta.className='hearth-group-view-person-meta'; meta.textContent=CATEGORIES[person.cat]||person.meta||'';
      row.append(name,meta);
      /* Their page opens, and focus goes with it: the row that was pressed is inside a sheet
         that is closing, and a focus left there lands nowhere a screen reader can use. */
      row.addEventListener('click',()=>{
        window.closeHearthGroupEditor({restoreFocus:false});
        if(typeof window.openPerson!=='function') return;
        window.openPerson(person.id);
        requestAnimationFrame(()=>document.querySelector('#sheet .sheet-close')?.focus({preventScroll:true}));
      });
      mount.appendChild(row);
    });
    if(!people.length){
      const talking=!!window.HearthIntelligence?.isAvailable?.();
      const empty=document.createElement('p'); empty.className='hearth-group-editor-empty';
      empty.textContent=`No one is in this group yet. Choose Edit to add someone${talking?', or just tell Hearth':''}.`;
      mount.appendChild(empty);
    }
  }
  /* One sheet, two ways of being open. Viewing shows who is in the group; editing shows the
     name and the people to choose from. Nothing is written by switching. */
  function setMode(mode){
    const viewing=mode==='view';
    editorState.mode=mode;
    const sheet=q('hearthGroupEditor');
    sheet.dataset.mode=mode;
    q('hearthGroupViewMembers').hidden=!viewing;
    q('hearthGroupViewEdit').hidden=!viewing;
    sheet.querySelector('.hearth-group-name-field').hidden=viewing;
    sheet.querySelector('.hearth-group-members').hidden=viewing;
    q('hearthGroupEditorSave').hidden=viewing;
    q('hearthGroupEditorArchive').hidden=viewing||!editorState.groupId;
    showDeleteConfirm(false);
    setStatus(''); setSaved('');
    const group=editorState.groupId?window.HearthGroups?.get(editorState.groupId):null;
    q('hearthGroupEditorKicker').textContent=viewing||group?'Group':'A group, if it helps';
    if(viewing){ renderView(); return; }
    q('hearthGroupEditorTitle').textContent=group?group.name:'Who belongs together?';
    q('hearthGroupEditorCopy').textContent='Groups are private to your Hearth. No one is notified or given access.';
    q('hearthGroupEditorName').value=group?.name||editorState.draftName||'';
    /* Who was in it as editing began: a save may take out only people it showed as members. */
    editorState.openedWith=group?window.HearthGroups.activeMemberIds(group).map(String):null;
    renderPeopleChoices(group?editorState.openedWith:(editorState.draftMemberIds||[]));
    syncSave();
  }
  /* Deleting asks once, in place: the actions give way to the question and its two answers. */
  function showDeleteConfirm(asking){
    const confirm=q('hearthGroupDeleteConfirm'),actions=q('hearthGroupEditor')?.querySelector('.hearth-group-editor-actions');
    if(!confirm||!actions) return;
    confirm.hidden=!asking; actions.hidden=asking;
    if(!asking) return;
    const group=editorState?.groupId?window.HearthGroups?.get(editorState.groupId):null;
    q('hearthGroupDeleteQuestion').textContent=`Delete ${group?.name||'this group'}?`;
    requestAnimationFrame(()=>q('hearthGroupDeleteQuestion')?.focus({preventScroll:true}));
  }
  function toggleBackground(open){
    const onboarding=q('hearthOnboarding');
    const phone=document.querySelector('.phone');
    if(open){
      if(onboarding) onboarding.inert=true;
      if(phone) phone.inert=true;
      return;
    }
    if(onboarding) onboarding.inert=editorState?.priorOnboardingInert===true;
    if(phone) phone.inert=editorState?.priorPhoneInert===true;
  }
  function keydown(event){
    const sheet=q('hearthGroupEditor'); if(!sheet?.classList.contains('show')) return;
    if(event.key==='Escape'){event.preventDefault();window.closeHearthGroupEditor();return;}
    if(event.key!=='Tab') return;
    const focusable=Array.from(sheet.querySelectorAll('button,input,[tabindex]:not([tabindex="-1"])')).filter(element=>!element.disabled&&!element.hidden&&element.offsetParent!==null);
    if(!focusable.length) return;
    const first=focusable[0],last=focusable[focusable.length-1],title=q('hearthGroupEditorTitle');
    if(event.shiftKey&&(document.activeElement===first||document.activeElement===title)){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }
  function setStatus(message){const status=q('hearthGroupEditorStatus');if(status)status.textContent=message||'';}
  /* A save that keeps the sheet open says so inside it, politely. A toast would sit under the
     sheet, unseen and unheard. */
  function setSaved(message){const saved=q('hearthGroupEditorSaved');if(saved)saved.textContent=message||'';}
  function loadExisting(groupId){
    const group=groupId?window.HearthGroups?.get(groupId):null;
    if(!group) return null;
    editorState.groupId=group.id;
    editorState.openedWith=window.HearthGroups.activeMemberIds(group).map(String);
    q('hearthGroupEditorKicker').textContent='Group';
    q('hearthGroupEditorTitle').textContent=group.name;
    q('hearthGroupEditorName').value=group.name;
    renderPeopleChoices(editorState.openedWith);
    q('hearthGroupEditorArchive').hidden=false;
    syncSave();
    return group;
  }
  function present({mode,groupId,options}){
    const sheet=q('hearthGroupEditor'),overlay=q('hearthGroupEditorOverlay'); if(!sheet||!overlay||!window.HearthGroups) return;
    const source=options.source||'folks';
    const group=groupId?window.HearthGroups.get(groupId):null;
    if(mode==='view'&&(!group||group.state!=='active')) return;
    const defaultCandidates=(window.PEOPLE||[]).filter(person=>!person.archived).map(person=>String(person.id));
    const candidateIds=[...new Set((options.personIds||defaultCandidates).map(String))];
    const draft=options.draft&&typeof options.draft==='object'?options.draft:null;
    editorState={source,mode,openedToView:mode==='view',groupId:group?.id||draft?.groupId||null,
      draftName:String(draft?.name||''),draftMemberIds:Array.isArray(draft?.memberIds)?draft.memberIds:[],
      candidateIds,returnFocus:document.activeElement,priorPhoneInert:document.querySelector('.phone')?.inert===true,priorOnboardingInert:q('hearthOnboarding')?.inert===true};
    setMode(mode);
    overlay.classList.add('show'); sheet.classList.add('show'); sheet.removeAttribute('aria-hidden'); sheet.inert=false;
    toggleBackground(true);
    document.addEventListener('keydown',keydown,true);
    overlay.onclick=()=>window.closeHearthGroupEditor();
    q('hearthGroupEditorBack').onclick=goBack;
    q('hearthGroupViewEdit').onclick=()=>{ setMode('edit'); requestAnimationFrame(()=>q('hearthGroupEditorName')?.focus({preventScroll:true})); };
    q('hearthGroupEditorSave').onclick=saveEditor;
    q('hearthGroupEditorArchive').onclick=()=>showDeleteConfirm(true);
    q('hearthGroupDeleteYes').onclick=deleteGroup;
    q('hearthGroupDeleteNo').onclick=()=>{ showDeleteConfirm(false); requestAnimationFrame(()=>q('hearthGroupEditorArchive')?.focus({preventScroll:true})); };
    q('hearthGroupEditorName').oninput=syncSave;
    requestAnimationFrame(()=>q('hearthGroupEditorTitle')?.focus({preventScroll:true}));
  }
  /* Opening a group: who is in it. */
  window.openHearthGroup=function(groupId,options={}){ present({mode:'view',groupId,options}); };
  /* Straight to the editor: a new group, or a caller that already knows it wants to edit. */
  window.openHearthGroupEditor=function(groupId=null,options={}){ present({mode:'edit',groupId,options}); };
  /* Back steps out of editing into the group it was opened on, and out of the sheet otherwise. */
  function goBack(){
    if(editorState?.mode==='edit'&&editorState.openedToView&&editorState.groupId){ setMode('view'); requestAnimationFrame(()=>q('hearthGroupEditorTitle')?.focus({preventScroll:true})); return; }
    window.closeHearthGroupEditor();
  }
  /* Where focus goes back to when the sheet closes on a group: the control that opened it if it
     is still there, and otherwise that group's own row — on the person's page when that is
     open, on My Folks when it is not — because a save redraws both and detaches the original. */
  function groupReturnTarget(groupId){
    if(!groupId) return null;
    const onPerson=q('sheet')?.classList.contains('show');
    const rows=onPerson?document.querySelectorAll('#personKnowledge [data-person-group-id]'):document.querySelectorAll('.hearth-group-card');
    return Array.from(rows).find(element=>(onPerson?element.dataset.personGroupId:element.dataset.hearthGroupId)===String(groupId))||null;
  }
  window.closeHearthGroupEditor=function(options={}){
    const state=editorState;
    const sheet=q('hearthGroupEditor'),overlay=q('hearthGroupEditorOverlay');
    overlay?.classList.remove('show'); if(overlay) overlay.onclick=null;
    if(sheet){sheet.classList.remove('show');sheet.setAttribute('aria-hidden','true');sheet.inert=true;}
    document.removeEventListener('keydown',keydown,true); toggleBackground(false); editorState=null;
    if(options.restoreFocus===false) return;
    const opener=state?.returnFocus&&state.returnFocus!==document.body&&document.contains(state.returnFocus)?state.returnFocus:null;
    requestAnimationFrame(()=>(opener||groupReturnTarget(state?.groupId))?.focus?.({preventScroll:true}));
  };
  /* Whatever shows a group redraws from the store: My Folks, the person whose page is open, and
     this sheet when it is showing a group rather than an edit in progress. Called after any
     change, including one made in conversation while the user is looking at it. */
  window.hearthRefreshGroupViews=function(){
    if(typeof renderCircle==='function') renderCircle();
    if(q('sheet')?.classList.contains('show')&&typeof openPersonId!=='undefined'&&openPersonId!==null) window.hearthRenderPersonKnowledge?.(openPersonId);
    if(editorState?.mode==='view') renderView();
  };
  function saveEditor(){
    if(!editorState) return;
    const name=hearthNormalizeGroupName(q('hearthGroupEditorName')?.value);
    const members=selectedIds();
    const editing=!!editorState.groupId;
    const result=editing?window.HearthGroups.update(editorState.groupId,name,members,editorState.openedWith):window.HearthGroups.create(name,members);
    if(!result.ok&&result.duplicateId){
      loadExisting(result.duplicateId);
      setStatus('This group is already in your Hearth. You can edit it here.');
      q('hearthGroupEditorStatus')?.focus({preventScroll:true});
      return;
    }
    if(!result.ok){
      setStatus('Hearth couldn’t save this group. Nothing was changed. You can try again.');
      q('hearthGroupEditorStatus')?.focus({preventScroll:true});
      return;
    }
    window.hearthRefreshGroupViews();
    if(editing&&editorState.openedToView){
      setMode('view');
      setSaved('Saved.');
      requestAnimationFrame(()=>q('hearthGroupEditorTitle')?.focus({preventScroll:true}));
      return;
    }
    window.closeHearthGroupEditor({restoreFocus:false});
    if(typeof showToast==='function') showToast(`${result.group.name} is now in your Hearth.`);
    requestAnimationFrame(()=>Array.from(document.querySelectorAll('.hearth-group-card')).find(button=>button.dataset.hearthGroupId===String(result.group.id))?.focus({preventScroll:true}));
  }
  /* Deleting a group takes the group away and leaves every person in it exactly where they
     were: in My Folks, in their other groups, with everything Hearth holds about them. Focus
     lands where the user now is — the person's page if the group was opened from it, where
     their remaining groups are, and My Folks otherwise. */
  function deleteGroup(){
    if(!editorState?.groupId) return;
    const result=window.HearthGroups.remove(editorState.groupId);
    if(!result.ok){
      showDeleteConfirm(false);
      setStatus('Hearth couldn’t delete this group. Nothing was changed.');
      q('hearthGroupEditorStatus')?.focus({preventScroll:true});
      return;
    }
    window.closeHearthGroupEditor({restoreFocus:false});
    window.hearthRefreshGroupViews();
    if(typeof showToast==='function') showToast(`${result.group.name} is deleted. Its people are still in your Hearth.`);
    const onPerson=q('sheet')?.classList.contains('show');
    requestAnimationFrame(()=>(onPerson
      ?(document.querySelector('#personKnowledge [data-person-group-id]')||document.querySelector('#sheet .sheet-close'))
      :q('myFolksCreateGroup'))?.focus({preventScroll:true}));
  }
})();

/* ── The first Hearth Gathering: the guided one, right after onboarding ──
   Onboarding hands off with this pending. While it is, the Gathering teaches
   with buttons instead of assuming gestures, offers the shortest honest path to
   a first plan, and ends by finally asking for a weekly time. */
(function(){
  const PENDING_KEY='hearth_first_gathering_v1';
  const PERSON_KEY='hearth_first_gathering_person_v1';
  const read=(key)=>{try{return localStorage.getItem(key);}catch(e){return null;}};
  const write=(key,value)=>{try{localStorage.setItem(key,value);}catch(e){}};
  const remove=(key)=>{try{localStorage.removeItem(key);}catch(e){}};
  window.hearthFirstGathering={
    pending(){ return read(PENDING_KEY)==='pending'; },
    personId(){ return read(PERSON_KEY); },
    /* The id is the whole point of this record: the first Gathering has to open on
       the person onboarding just named. Without one, clear any id left behind by an
       earlier run rather than letting a stale name lead the Gathering. */
    begin(personId){
      write(PENDING_KEY,'pending');
      const id = personId===undefined||personId===null ? '' : String(personId);
      if(id) write(PERSON_KEY,id); else remove(PERSON_KEY);
    },
    finish(){ if(read(PENDING_KEY)==='pending') write(PENDING_KEY,'done'); remove(PERSON_KEY); }
  };
})();

/* ===== The first meeting =====

   Onboarding used to live here: five screens that asked for a person, what they were to the
   user, an optional second and third, and then handed off into a guided first Gathering. It
   now lives in `js/onboarding/`, because what it does changed rather than how it is written.
   Hearth is no longer introduced as a place to put people; it is introduced by being talked
   to. See `docs/DECISIONS.md`, 2026-08-17.

   Nothing replaced it in this file. The navigation guard that kept the app hidden until
   onboarding finished moved with it, into `onboarding-flow.js`, and reads the same
   `hearth_has_onboarded` key it always did. */

/* ===== source: <script unnamed block, originally at line 4761> (originally line 4761) ===== */

/* ── Change 20: Plan Next Week people-first planning with group activity ── */
(function(){
  const q=(sel,root=document)=>root.querySelector(sel);
  const qa=(sel,root=document)=>Array.from(root.querySelectorAll(sel));
  const safe=(fn,fallback='')=>{try{return fn();}catch(e){console.warn('[Hearth change 20]',e);return fallback;}};
  const esc=(v)=> typeof escapeHtml==='function' ? escapeHtml(v==null?'':String(v)) : String(v==null?'':v).replace(/[&<>"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]));
  const calendarOn=()=> localStorage.getItem('hearth_calendar_context')==='on';
  const PLAN_TIMES=()=> (window.PLAN_BUCKETS||['Today','Tomorrow','This weekend','Next week','Pick a time']).slice(0,5);
  const GROUP_IDEAS=['Dinner','Game night','Group call','Study night','Walk','Custom'];

  function catOptionMarkup(){
    const cats=window.CATEGORIES||{};
    const keys=Object.keys(cats);
    return keys.length ? keys.map(k=>`<option value="${esc(k)}">${esc(cats[k])}</option>`).join('') : '<option value="friends">Friends</option>';
  }
  function peopleForCategory(cat, centeredId){
    const people=(window.PEOPLE||[]).filter(p=>!p.archived && (!cat || p.cat===cat)).slice(0,7);
    const centered=(window.PEOPLE||[]).find(p=>String(p.id)===String(centeredId));
    let list=people;
    if(centered && !list.find(p=>String(p.id)===String(centered.id))) list=[centered,...people].slice(0,7);
    return list;
  }
  function planCalendarCopy(){
    return calendarOn()
      ? 'Your calendar is connected. Hearth can suggest open time, and put a plan on it when you say so.'
      : 'Optional. Connect your calendar and Hearth can suggest a time that fits your week.';
  }

  window.heToggleCalendarContextV20=function(){
    const next=calendarOn()?'off':'on';
    localStorage.setItem('hearth_calendar_context', next);
    const copy=q('#heCalendarContextCopy'); if(copy) copy.textContent=planCalendarCopy();
    const btn=q('#heCalendarContextBtn'); if(btn) btn.textContent=next==='on'?'Calendar on':'Use calendar';
    if(typeof showToast==='function') showToast(next==='on'?'Your calendar is connected.':'Hearth is no longer using your calendar.');
  };
  window.heChooseCareStyle=function(personId,style){
    const p=(window.PEOPLE||[]).find(x=>String(x.id)===String(personId)); if(!p) return;
    const card=q(`#heCandidate-${personId}`) || qa('#heSwipeCurrentCardV21').find(el=>String(el.dataset.personId)===String(personId));
    if(!card) return;
    qa('.he-care-choice',card).forEach(btn=>btn.classList.toggle('primary-choice', btn.dataset.style===style));
    const composer=q(`#heCareComposer-${personId}`,card); if(!composer) return;
    composer.innerHTML = style==='group' ? groupComposerMarkup(p) : oneComposerMarkup(p);
    composer.classList.add('show');
    setTimeout(()=>composer.querySelector('input,select,textarea,button')?.focus({preventScroll:true}),40);
  };
  window.heSelectActivityV20=function(personId,idea){
    const root=q(`#heCareComposer-${personId}`); if(!root) return;
    qa('.he-chip-btn[data-idea]',root).forEach(b=>b.classList.toggle('selected', b.dataset.idea===idea));
    const field=q(`#heGroupPersonAction-${personId}`);
    if(field && idea!=='Custom') field.value=`Plan a ${idea.toLowerCase()} this week`;
    if(field && idea==='Custom') field.focus();
  };
  window.heTogglePersonChipV20=function(btn){
    btn.classList.toggle('selected');
  };
  /* "This weekend", and only ever that — it does not read the calendar, so it must not say
     that it did. The two branches here used to be identical, and the one shown when a
     calendar was connected claimed "Hearth found a gentle window this weekend" over a
     function that had looked at nothing. A suggestion Hearth has not checked is still a
     useful starting point; a suggestion that pretends to be a finding is not, and it is
     precisely the promise the calendar work exists to keep honestly. An exact time lives on
     the calendar, which is where the sentence points. */
  window.heSuggestTimeV20=function(selectId){
    const sel=q(`#${selectId}`); if(sel) sel.value='This weekend';
    if(typeof showToast!=='function') return;
    showToast(calendarOn()
      ? 'Held for the weekend. Choose an exact time from Tending and Hearth will open your calendar.'
      : 'Held for the weekend. Connect your calendar in Settings and Hearth can find a time that fits.');
  };
  window.heExportPlanV20=function(planId){
    if(typeof window.hearthOpenCalendarExport==='function') window.hearthOpenCalendarExport(planId);
  };
  window.hePlanPersonV20=function(personId){
    const p=(window.PEOPLE||[]).find(x=>String(x.id)===String(personId)); if(!p) return;
    // Searched across everyone, not just this week's five — otherwise a person who was
    // planned for from further down the list lost their own sentence to the fallback.
    const c=safe(()=>hearthPriorityCandidates(null,0).find(x=>String(x.p.id)===String(personId)), null) || {suggested:`Reach out to ${p.name}`, reason:'Chosen during Hearth Gathering.'};
    const action=(q(`#heOneAction-${personId}`)?.value||c.suggested||`Reach out to ${p.name}`).trim();
    const when=q(`#heOneWhen-${personId}`)?.value || 'This weekend';
    const existing=safe(()=>activePlans().find(pl=>String(pl.personId)===String(personId) && !pl.groupActivity), null);
    if(existing){ if(typeof showToast==='function') showToast(`<b>${esc(p.name)}</b> is already in Tending for this week.`); return; }
    window.PLANS = window.PLANS || [];
    PLANS.unshift({id:'he-'+Date.now()+'-'+Math.random().toString(16).slice(2), personId:p.id, what:action, when, reasonKind:c.event?'event':'hearth_evening', reason:c.reason||'Chosen during Hearth Gathering.', planned:Date.now(), done:false, source:'hearth_evening', careStyle:'one_on_one'});
    if(typeof saveExtras==='function') saveExtras();
    if(typeof renderPeople==='function') renderPeople();
    if(typeof renderTalesLibrary==='function') renderTalesLibrary();
    window.HE_STAGE='forward';
    if(window.TALES_RITUAL_OPEN && typeof openHearthEvening==='function') openHearthEvening('forward');
    if(typeof showToast==='function') showToast(`<b>${esc(p.name)}</b> added to Tending.`);
  };
  window.hePlanGatherForPersonV20=function(personId){
    const p=(window.PEOPLE||[]).find(x=>String(x.id)===String(personId)); if(!p) return;
    const action=(q(`#heGroupPersonAction-${personId}`)?.value||`Plan something small with ${p.name}`).trim();
    const when=q(`#heGroupPersonWhen-${personId}`)?.value || 'This weekend';
    const people=qa(`#heCareComposer-${personId} .he-people-chips .selected`).map(b=>b.dataset.personId).filter(Boolean);
    if(!people.includes(String(personId))) people.unshift(String(personId));
    const groupName=(q(`#heGroupPersonName-${personId}`)?.value||`${p.name.split(' ')[0]}'s circle`).trim();
    const duplicate=safe(()=>activePlans().find(pl=>pl.groupActivity && String(pl.centeredPersonId)===String(p.id) && String(pl.what||'').toLowerCase()===action.toLowerCase()),null);
    if(duplicate){ if(typeof showToast==='function') showToast(`That group plan around <b>${esc(p.name.split(' ')[0])}</b> is already in Tending.`); return; }
    window.PLANS = window.PLANS || [];
    const personIds=people.map(x=>isNaN(Number(x))?x:Number(x));
    PLANS.unshift({id:'heg-'+Date.now()+'-'+Math.random().toString(16).slice(2), groupActivity:true, centeredPersonId:p.id, groupKey:p.cat, groupName, personIds, participantSnapshot:participantSnapshotFor(personIds), what:action, when, reasonKind:'group_activity', reason:`Planned around ${p.name} during Hearth Gathering.`, planned:Date.now(), done:false, source:'hearth_evening', careStyle:'gather_people'});
    if(typeof saveExtras==='function') saveExtras();
    if(typeof renderPeople==='function') renderPeople();
    if(typeof renderTalesLibrary==='function') renderTalesLibrary();
    window.HE_STAGE='forward';
    if(window.TALES_RITUAL_OPEN && typeof openHearthEvening==='function') openHearthEvening('forward');
    if(typeof showToast==='function') showToast(`Group activity added around <b>${esc(p.name.split(' ')[0])}</b>.`);
  };
  window.hePlanGroupV20=function(){
    const key=q('#heGroupSelectV20')?.value || Object.keys(window.CATEGORIES||{})[0] || 'friends';
    const action=(q('#heGroupActionV20')?.value||'Plan a small gathering this week').trim();
    const when=q('#heGroupWhenV20')?.value || 'This weekend';
    const custom=(q('#heGroupNameV20')?.value||'').trim();
    const groupName=custom || ((window.CATEGORIES&&CATEGORIES[key]) || 'People you care about');
    const selected=qa('#heActivityFirstPeople .selected').map(b=>b.dataset.personId).filter(Boolean);
    const fallback=(window.PEOPLE||[]).filter(p=>p.cat===key).map(p=>p.id).slice(0,6);
    const people=(selected.length?selected:fallback).map(x=>isNaN(Number(x))?x:Number(x));
    if(!people.length){ if(typeof showToast==='function') showToast('Choose at least one person before adding this group activity.'); return; }
    const duplicate=safe(()=>activePlans().find(pl=>pl.groupActivity && String(pl.groupName||'').toLowerCase()===groupName.toLowerCase() && String(pl.what||'').toLowerCase()===action.toLowerCase()),null);
    if(duplicate){ if(typeof showToast==='function') showToast(`<b>${esc(groupName)}</b> is already in Tending.`); return; }
    window.PLANS=window.PLANS||[];
    PLANS.unshift({id:'heg-'+Date.now()+'-'+Math.random().toString(16).slice(2), groupActivity:true, groupKey:key, groupName, personIds:people, participantSnapshot:participantSnapshotFor(people), what:action, when, reasonKind:'group_activity', reason:'Planned during Hearth Gathering as a shared act of care.', planned:Date.now(), done:false, source:'hearth_evening', careStyle:'gather_people'});
    if(typeof saveExtras==='function') saveExtras();
    if(typeof renderPeople==='function') renderPeople();
    if(typeof renderTalesLibrary==='function') renderTalesLibrary();
    window.HE_STAGE='forward';
    if(window.TALES_RITUAL_OPEN && typeof openHearthEvening==='function') openHearthEvening('forward');
    if(typeof showToast==='function') showToast(`<b>${esc(groupName)}</b> added to Tending.`);
  };
  window.heUpdateActivityFirstPeople=function(){
    const key=q('#heGroupSelectV20')?.value || Object.keys(window.CATEGORIES||{})[0] || 'friends';
    const wrap=q('#heActivityFirstPeople'); if(!wrap) return;
    const people=peopleForCategory(key).slice(0,8);
    wrap.innerHTML=people.map((p,i)=>`<button type="button" class="he-chip-btn ${i<3?'selected':''}" data-person-id="${esc(p.id)}" onclick="heTogglePersonChipV20(this)">${esc(p.name.split(' ')[0])}</button>`).join('') || '<span class="he-group-sub">Add people in My Folks first.</span>';
  };

  function oneComposerMarkup(p){
    const c=safe(()=>hearthPriorityCandidates(null,0).find(x=>String(x.p.id)===String(p.id)), null) || {suggested:`Reach out to ${p.name}`};
    return `<div class="he-composer-label">One-on-one care</div>
      <div class="he-composer-grid">
        <textarea class="he-composer-textarea" id="heOneAction-${esc(p.id)}">${esc(c.suggested||`Reach out to ${p.name}`)}</textarea>
        <div class="he-composer-row">
          <select class="he-composer-select" id="heOneWhen-${esc(p.id)}">${PLAN_TIMES().map(b=>`<option value="${esc(b)}">${esc(b)}</option>`).join('')}</select>
          <button class="he-composer-action calendar" type="button" onclick="heSuggestTimeV20('heOneWhen-${esc(p.id)}')">Find a time</button>
        </div>
        <div class="he-composer-actions">
          <button class="he-composer-action" type="button" onclick="heToggleCalendarContextV20()">Use calendar</button>
          <button class="he-composer-action primary" type="button" onclick="hePlanPersonV20(${Number(p.id) || `'${esc(p.id)}'`})">Add to Tending</button>
        </div>
      </div>`;
  }
  function groupComposerMarkup(p){
    const people=peopleForCategory(p.cat,p.id);
    return `<div class="he-composer-label">Gather people around ${esc(p.name.split(' ')[0])}</div>
      <div class="he-composer-grid">
        <div class="he-activity-chips">${GROUP_IDEAS.map((idea,i)=>`<button type="button" class="he-chip-btn ${i===0?'selected':''}" data-idea="${esc(idea)}" onclick="heSelectActivityV20('${esc(p.id)}','${esc(idea)}')">${esc(idea)}</button>`).join('')}</div>
        <input class="he-composer-input" id="heGroupPersonName-${esc(p.id)}" value="${esc(p.name.split(' ')[0])}'s circle">
        <textarea class="he-composer-textarea" id="heGroupPersonAction-${esc(p.id)}">Plan a dinner this week</textarea>
        <div class="he-people-chips">${people.map((x,i)=>`<button type="button" class="he-chip-btn ${String(x.id)===String(p.id)||i<3?'selected':''}" data-person-id="${esc(x.id)}" onclick="heTogglePersonChipV20(this)">${esc(x.name.split(' ')[0])}</button>`).join('')}</div>
        <div class="he-composer-row">
          <select class="he-composer-select" id="heGroupPersonWhen-${esc(p.id)}">${PLAN_TIMES().map(b=>`<option value="${esc(b)}">${esc(b)}</option>`).join('')}</select>
          <button class="he-composer-action calendar" type="button" onclick="heSuggestTimeV20('heGroupPersonWhen-${esc(p.id)}')">Find a time</button>
        </div>
        <div class="he-composer-actions">
          <button class="he-composer-action" type="button" onclick="heToggleCalendarContextV20()">Use calendar</button>
          <button class="he-composer-action primary" type="button" onclick="hePlanGatherForPersonV20(${Number(p.id) || `'${esc(p.id)}'`})">Add group plan</button>
        </div>
      </div>`;
  }

  function activityFirstCardMarkup(){
    const key=Object.keys(window.CATEGORIES||{})[0] || 'friends';
    const people=peopleForCategory(key).slice(0,8);
    return `<div class="he-group-kicker">Or bring people together</div>
      <div class="he-group-card v20 ui">
        <div class="he-group-head"><div class="he-group-dot"></div><div><div class="he-group-title">Gather people</div><div class="he-group-sub">Start with dinner, a call, or an activity — then choose who it strengthens.</div></div></div>
        <div class="he-group-grid">
          <div class="he-group-row"><select id="heGroupSelectV20" onchange="heUpdateActivityFirstPeople()">${catOptionMarkup()}</select><select id="heGroupWhenV20">${PLAN_TIMES().map(b=>`<option value="${esc(b)}">${esc(b)}</option>`).join('')}</select></div>
          <div class="he-activity-chips">${GROUP_IDEAS.map((idea,i)=>`<button type="button" class="he-chip-btn ${i===0?'selected':''}" data-idea="${esc(idea)}" onclick="qa=document.querySelectorAll ? null : null; document.getElementById('heGroupActionV20').value='Plan a ${esc(idea.toLowerCase())} this week'; this.closest('.he-group-card').querySelectorAll('[data-idea]').forEach(b=>b.classList.remove('selected')); this.classList.add('selected');">${esc(idea)}</button>`).join('')}</div>
          <input id="heGroupNameV20" class="he-group-action" placeholder="Optional name, e.g. Sunday dinner">
          <input id="heGroupActionV20" class="he-group-action" value="Plan a dinner this week">
          <div id="heActivityFirstPeople" class="he-people-chips">${people.map((p,i)=>`<button type="button" class="he-chip-btn ${i<3?'selected':''}" data-person-id="${esc(p.id)}" onclick="heTogglePersonChipV20(this)">${esc(p.name.split(' ')[0])}</button>`).join('')}</div>
          <div class="he-composer-actions"><button class="he-composer-action calendar" type="button" onclick="heSuggestTimeV20('heGroupWhenV20')">Find a time</button><button class="he-composer-action primary" type="button" onclick="hePlanGroupV20()">Add group activity</button></div>
        </div>
      </div>`;
  }

  /* `candidateCardMarkup` stood here: the v20 Gathering card, with its own head, its own
     "Why now" line, a Context/Last touch tile pair and the two care-style buttons. The
     Gathering has drawn `swipeCard` for a long time and nothing ever called this. It was
     also the only place in the product still printing a raw day count, which is how it
     came to be mistaken for a live surface — see docs/COPY.md. */


  if(typeof window.heForwardMarkup !== 'function'){
    // private in the original closure, so this intentionally adjusts the rendered body after stage render.
  }
  const _heSetStage=window.heSetHearthEveningStage;
  if(typeof _heSetStage==='function'){
    window.heSetHearthEveningStage=function(stage){
      _heSetStage(stage);
      if(stage==='forward') enhanceForwardIntro();
    };
  }
  const _openHE=window.openHearthEvening;
  if(typeof _openHE==='function'){
    window.openHearthEvening=function(stage){
      _openHE(stage);
      if((stage||window.HE_STAGE)==='forward') enhanceForwardIntro();
    };
  }
  /* The forward stage's heading, written here and re-asserted by cleanForwardCopy() —
     so it lives in one place and both callers ask for it.

     Onboarding's last screen ends by saying "Let's plan something for {First} this
     week." Opening the Gathering it hands to with a different question makes the seam
     visible, so on a first Gathering the heading carries the same person forward. Any
     other week, and any first run whose promised person can no longer be resolved,
     keeps the ordinary heading rather than rendering half a sentence. */
  window.hearthForwardHeadingText=function(){
    const generic='Who is on your mind this week?';
    try{
      if(!window.hearthFirstGathering?.pending?.()) return generic;
      const id=window.hearthFirstGathering.personId?.();
      if(!id) return generic;
      const person=(window.PEOPLE||[]).find(p=>String(p.id)===String(id)&&!p.archived);
      const first=String(person?.name||'').trim().split(/\s+/)[0];
      return first ? `Let’s plan something for ${first}.` : generic;
    }catch(e){ return generic; }
  };
  function enhanceForwardIntro(){
    const panel=q('#talesEvening[data-stage="forward"] .wrapped-forward');
    if(!panel || panel.dataset.v20==='1') return;
    panel.dataset.v20='1';
    /* A heading and nothing else. Each stage below now states its own instruction — the
       Gather step, the triage counter and card hint, the yes pile — so a paragraph here
       could only repeat one of them, and it repeated them at the cost of pushing the
       actual decision off the bottom of the screen. */
    panel.innerHTML=`<div class="wrapped-kicker">Planning forward</div>
      <h3>${esc(window.hearthForwardHeadingText())}</h3>`;
  }

  window.renderHearthPlanShelf=function(el){
    if(!el) return;
    const plans=safe(()=>activePlans().sort((a,b)=>planSortValue(a)-planSortValue(b)),[]);
    if(!plans.length){
      el.innerHTML='<div class="he-empty ritual-empty">No care planned yet. Choose one person above, or gather a small group, and Hearth will carry it into Tending.</div>';
      return;
    }
    el.innerHTML=`<div class="he-plan-shelf">${plans.map(pl=>{
      const group=!!pl.groupActivity;
      const person=(window.PEOPLE||[]).find(p=>String(p.id)===String(pl.personId || pl.centeredPersonId));
      const title=group ? (pl.groupName || (window.CATEGORIES&&CATEGORIES[pl.groupKey]) || 'Group activity') : (person?.name || 'Someone');
      const cc= group ? ((window.CAT_COLORS&&CAT_COLORS[pl.groupKey]) || (window.CAT_COLORS&&CAT_COLORS._default) || {solid:'#e0713e',soft:'#f0a167'}) : (person && typeof catColors==='function' ? catColors(person) : {solid:'#e0713e',soft:'#f0a167'});
      const av= group ? `<div class="avatar sm group-avatar" style="background:linear-gradient(135deg,${esc(cc.solid)},${esc(cc.soft)});color:#fff">${esc(title.split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase())}</div>` : (person?`<div class="avatar sm" style="${typeof avatarBG==='function'?avatarBG(person,cc):`background:${cc.solid}`}">${typeof avatarInner==='function'?avatarInner(person):esc((person.name||'?')[0])}</div>`:'');
      const calendarMeta=window.hearthCalendarExportMeta?window.hearthCalendarExportMeta(pl):{tag:'Choose a time',cta:'Choose a time',copy:'Pick an exact time before preparing a calendar file.'};
      return `<div class="he-plan-row v20 ${group?'group-plan':''}" style="--person-accent:${esc(cc.solid)}"><div class="he-plan-main">${av}<div><div class="he-plan-name">${esc(title)} · ${esc(planDisplayWhen(pl))}</div><div class="he-plan-note">${esc(pl.what)}</div><div class="he-plan-meta-row"><span class="he-plan-tag">${group?'Gather people':'One-on-one'}</span><span class="he-plan-tag calendar-ready">${esc(calendarMeta.tag)}</span></div></div></div><div class="he-plan-export-row"><div class="he-plan-export-copy">${esc(calendarMeta.copy)}</div><button class="he-export-btn he-calendar-export-action" type="button" onclick="heExportPlanV20('${esc(pl.id)}')">${esc(calendarMeta.cta)}</button></div></div>`;
    }).join('')}</div><div class="he-stage-row"><div class="he-stage-note">These promises are now in Tending. Calendar export is available plan by plan.</div><button class="he-stage-btn" onclick="finishHearthEvening()">Finish Hearth Gathering</button></div>`;
  };

  setTimeout(()=>{ if(window.HE_STAGE==='forward') enhanceForwardIntro(); },80);
})();

/* ===== source: <script unnamed block, originally at line 5009> (originally line 5009) ===== */

/* ── Change 21: Button-led weekly planning queue + group route + suggested timing UI ── */
(function(){
  const q=(sel,root=document)=>root.querySelector(sel);
  const qa=(sel,root=document)=>Array.from(root.querySelectorAll(sel));
  const esc=(v)=> typeof escapeHtml==='function' ? escapeHtml(v==null?'':String(v)) : String(v==null?'':v).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const safe=(fn,fallback)=>{try{return fn();}catch(e){console.warn('[Hearth change 21]',e);return fallback;}};
  const jsArg=(v)=> /^-?\d+$/.test(String(v)) ? String(Number(v)) : JSON.stringify(String(v));
  const calendarOn=()=> localStorage.getItem('hearth_calendar_context')==='on';
  const planTimes=()=> (window.PLAN_BUCKETS||['Today','Tomorrow','This weekend','Next week','Pick a time']).slice(0,5);
  const groupIdeas=['Dinner','Game night','Group call','Study night','Walk','Custom'];
  const SWIPE_SKIP_KEY='hearth_swipe_skipped_v1';
  function loadSkippedPeople(){
    const now=Date.now();
    const stored=safe(()=>JSON.parse(localStorage.getItem(SWIPE_SKIP_KEY)||'{}'),{}) || {};
    const active=Object.keys(stored).filter(id=>Number(stored[id])>now);
    const cleaned={}; active.forEach(id=>{cleaned[id]=Number(stored[id]);});
    safe(()=>localStorage.setItem(SWIPE_SKIP_KEY,JSON.stringify(cleaned)));
    return new Set(active);
  }
  window.HE_SWIPE_SKIPPED = loadSkippedPeople();
  /* Answering about someone — either way — is the moment Hearth spent its attention on
     them, so it is recorded on the answer rather than on the render. A card that merely
     scrolled past has not asked the user anything. See `daysSinceConsidered`: this is
     what lets the rest of the hearth get a turn instead of the same five names. */
  function markConsidered(personId){
    const person=(window.PEOPLE||[]).find(p=>String(p.id)===String(personId));
    if(!person || typeof considerNow!=='function') return;
    considerNow(person);
    safe(()=>save&&save());
  }
  window.hearthRememberSwipeSkip=function(personId){
    const id=String(personId);
    markConsidered(id);
    window.HE_SWIPE_SKIPPED.add(id);
    const stored=safe(()=>JSON.parse(localStorage.getItem(SWIPE_SKIP_KEY)||'{}'),{}) || {};
    stored[id]=Date.now()+(7*86400000);
    safe(()=>localStorage.setItem(SWIPE_SKIP_KEY,JSON.stringify(stored)));
  };
  window.hearthForgetSwipeSkip=function(personId){
    const id=String(personId);
    window.HE_SWIPE_SKIPPED.delete(id);
    const stored=safe(()=>JSON.parse(localStorage.getItem(SWIPE_SKIP_KEY)||'{}'),{}) || {};
    delete stored[id];
    safe(()=>localStorage.setItem(SWIPE_SKIP_KEY,JSON.stringify(stored)));
  };

  /* The people this week got a yes. Triage decides *who*; planning decides *how*, and it
     happens afterwards over the whole pile — which is the only point at which "should any
     of these be one evening together?" is answerable. A yes is attention, not a promise:
     it expires with the week like a pass does, and nothing is scheduled by saying it. */
  const SWIPE_KEEP_KEY='hearth_swipe_kept_v1';
  function loadKeptPeople(){
    const now=Date.now();
    const stored=safe(()=>JSON.parse(localStorage.getItem(SWIPE_KEEP_KEY)||'{}'),{}) || {};
    const active=Object.keys(stored).filter(id=>Number(stored[id])>now);
    const cleaned={}; active.forEach(id=>{cleaned[id]=Number(stored[id]);});
    safe(()=>localStorage.setItem(SWIPE_KEEP_KEY,JSON.stringify(cleaned)));
    return new Set(active);
  }
  window.HE_SWIPE_KEPT = loadKeptPeople();
  window.hearthRememberSwipeKeep=function(personId){
    const id=String(personId);
    markConsidered(id);
    window.HE_SWIPE_KEPT.add(id);
    const stored=safe(()=>JSON.parse(localStorage.getItem(SWIPE_KEEP_KEY)||'{}'),{}) || {};
    stored[id]=Date.now()+(7*86400000);
    safe(()=>localStorage.setItem(SWIPE_KEEP_KEY,JSON.stringify(stored)));
  };
  /* When this week's yes was said. The mid-week nudge is pinned to it so the moment it
     names is fixed, rather than being re-derived from "now" and sliding out of reach. */
  window.hearthSwipeKeptAt=function(personId){
    const stored=safe(()=>JSON.parse(localStorage.getItem(SWIPE_KEEP_KEY)||'{}'),{}) || {};
    const expiry=Number(stored[String(personId)]);
    return Number.isFinite(expiry) ? expiry-(7*86400000) : null;
  };
  window.hearthForgetSwipeKeep=function(personId){
    const id=String(personId);
    window.HE_SWIPE_KEPT.delete(id);
    const stored=safe(()=>JSON.parse(localStorage.getItem(SWIPE_KEEP_KEY)||'{}'),{}) || {};
    delete stored[id];
    safe(()=>localStorage.setItem(SWIPE_KEEP_KEY,JSON.stringify(stored)));
  };
  // The yes pile, resolved against real candidates so a person removed elsewhere drops out.
  window.hearthKeptCandidates=function(){
    const planned=plannedPeopleSet();
    return candidatesAll().filter(c=>c && c.p && window.HE_SWIPE_KEPT.has(String(c.p.id)) && !planned.has(String(c.p.id)));
  };
  window.HE_SWIPE_INDEX = window.HE_SWIPE_INDEX || 0;
  // Dating-app-style undo: a stack of this session's completed swipe decisions (skip or show-up plan).
  window.HE_SWIPE_UNDO_STACK = window.HE_SWIPE_UNDO_STACK || [];
  window.heUndoLastSwipe=function(){
    const last=window.HE_SWIPE_UNDO_STACK.pop();
    if(!last) return;
    if(last.kind==='skip'){
      if(typeof window.hearthForgetSwipeSkip==='function') window.hearthForgetSwipeSkip(last.personId);
    } else if(last.kind==='keep'){
      if(typeof window.hearthForgetSwipeKeep==='function') window.hearthForgetSwipeKeep(last.personId);
    } else if(last.kind==='plan' && last.planId && typeof window.releaseProposedPlan==='function'){
      window.releaseProposedPlan(last.planId);
    }
    window.HE_SWIPE_INDEX=0;
    if(typeof window.renderHearthPlanner==='function') window.renderHearthPlanner();
    const card=document.getElementById('heSwipeCurrentCardV21');
    if(card && String((card.dataset||{}).personId)===String(last.personId)) card.classList.add('swipe-undo-in');
  };

  function currentPlans(){ return safe(()=>activePlans(),[]) || []; }
  function plannedPeopleSet(){
    return currentPlans().reduce((set,pl)=>{ if(pl.personId && !pl.groupActivity) set.add(String(pl.personId)); if(pl.centeredPersonId) set.add(String(pl.centeredPersonId)); return set; }, new Set());
  }
  /* The whole ranked hearth, not the top five. The five are taken further down, *after*
     the people who have already been dealt with are removed — see `visibleCandidates`.
     Taking them first meant that passing on five people emptied the Gathering for the
     week no matter how many others were waiting, and told the user there was no one. */
  function candidatesAll(){
    let preferredId=null;
    try{ if(window.hearthFirstGathering?.pending?.()) preferredId=window.hearthFirstGathering.personId?.(); }catch(e){}
    return safe(()=>hearthPriorityCandidates(preferredId,0),[]) || [];
  }
  // Anyone a group plan already carries this week is cared for, so asking about them
  // one at a time would be asking a question the user has answered.
  function groupCoveredPeople(){
    return currentPlans().reduce((set,pl)=>{
      if(!pl || !pl.groupActivity) return set;
      (Array.isArray(pl.personIds)?pl.personIds:[]).forEach(id=>set.add(String(id)));
      return set;
    }, new Set());
  }
  /* How many people the Gathering will ask about in one sitting. Capacity is finite, so
     attention has to feel finite — this is the number that makes a week answerable. */
  const HE_WEEKLY_ASK = 5;
  // Still awaiting a yes or no. Anyone already triaged — passed, kept, planned, or
  // carried by a group plan — has left the queue, and only then are five taken.
  function visibleCandidates(){
    const planned=plannedPeopleSet();
    const grouped=groupCoveredPeople();
    return candidatesAll().filter(c=>c && c.p
      && !planned.has(String(c.p.id))
      && !grouped.has(String(c.p.id))
      && !window.HE_SWIPE_SKIPPED.has(String(c.p.id))
      && !window.HE_SWIPE_KEPT.has(String(c.p.id)))
      .slice(0,HE_WEEKLY_ASK);
  }
  /* ── The person onboarding promised, already on the yes pile ──
     Onboarding's last screen says "Let's plan something for {First} this week", and the
     user tapped Begin underneath it. Opening their first Gathering by asking "not this
     week / this week" about her puts the question they just answered back in front of
     them — and makes the first control of the whole product an offer to empty it.

     So the first Gathering starts from the intention they already stated: she arrives on
     the yes pile, and the first question is how to show up rather than whether to. This
     is not a commitment and not pressure. A yes schedules nothing, it expires with the
     week exactly as a pass does, and "Not this week" sits on her row one tap away.

     Seeded once and recorded against her id, so a decision the user has since made —
     including setting her aside — is never overwritten on a re-render or a reopened
     Gathering. */
  const FIRST_GATHERING_SEED_KEY='hearth_first_gathering_seeded_v1';
  function firstGatheringPersonId(){
    let promised=null;
    try{ if(window.hearthFirstGathering?.pending?.()) promised=window.hearthFirstGathering.personId?.(); }catch(e){ return null; }
    if(!promised) return null;
    const person=(window.PEOPLE||[]).find(p=>String(p.id)===String(promised)&&!p.archived);
    return person?String(person.id):null;
  }
  function seedFirstGatheringKeep(){
    const id=firstGatheringPersonId();
    if(!id) return;
    if(safe(()=>localStorage.getItem(FIRST_GATHERING_SEED_KEY),null)===id) return;
    safe(()=>localStorage.setItem(FIRST_GATHERING_SEED_KEY,id));
    if(window.HE_SWIPE_KEPT?.has(id)||window.HE_SWIPE_SKIPPED?.has(id)) return;
    if(plannedPeopleSet().has(id)||groupCoveredPeople().has(id)) return;
    if(typeof window.hearthRememberSwipeKeep==='function') window.hearthRememberSwipeKeep(id);
  }
  /* A yes is not a door that only opens one way. "Not this week" means the same thing
     here that it means in triage — she leaves this week, nothing is owed, and she comes
     back next time — so it is available for anyone on the pile, seeded or chosen. */
  window.heSetAsideFromPileV21=function(personId){
    const id=String(personId==null?'':personId); if(!id) return;
    if(typeof window.hearthForgetSwipeKeep==='function') window.hearthForgetSwipeKeep(id);
    if(typeof window.hearthRememberSwipeSkip==='function') window.hearthRememberSwipeSkip(id);
    window.HE_SWIPE_UNDO_STACK=window.HE_SWIPE_UNDO_STACK||[];
    window.HE_SWIPE_UNDO_STACK.push({personId:id, kind:'skip'});
    if(typeof window.renderHearthPlanner==='function') window.renderHearthPlanner();
    window.hearthGatheringProgress?.save?.();
    requestAnimationFrame(()=>q('#hearthPlanner .he-showup-go, #hearthPlanner .he-swipe-control.skip, #hearthPlanner .he-swipe-control.undo')?.focus({preventScroll:true}));
  };
  function peopleForCategory(cat, centeredId){
    const all=window.PEOPLE||[];
    let list=all.filter(p=>!p.archived && (!cat || p.cat===cat)).slice(0,8);
    const centered=all.find(p=>String(p.id)===String(centeredId));
    if(centered && !list.find(p=>String(p.id)===String(centered.id))) list=[centered,...list].slice(0,8);
    return list;
  }
  function categoryOptions(){
    const cats=window.CATEGORIES||{};
    const keys=Object.keys(cats);
    return keys.length ? keys.map(k=>`<option value="${esc(k)}">${esc(cats[k])}</option>`).join('') : '<option value="friends">Friends</option>';
  }
  function recommendationFor(kind, idea){
    const ideaText=(idea||'care').toLowerCase();
    if(calendarOn()){
      if(ideaText.includes('call')) return 'Recommended: Sunday evening. Your history suggests calls land better when the week slows down.';
      if(ideaText.includes('dinner') || ideaText.includes('game')) return 'Recommended: Friday or Sunday evening. Hearth is looking for open social windows.';
      if(ideaText.includes('study')) return 'Recommended: a weekday evening. Your calendar helps Hearth stay clear of class and work.';
      if(kind==='one') return 'Recommended: Sunday evening, from the open time on your calendar.';
      return 'Recommended: this weekend. Hearth can help find a gentle opening once calendar access is connected.';
    }
    return 'Suggested: this weekend. Connect your calendar in Settings and Hearth can find a time that fits.';
  }
  function setSelectToRecommended(selectId, kind, idea){
    const sel=q(`#${selectId}`);
    if(sel){
      const desired = (idea||'').toLowerCase().includes('study') ? 'Tomorrow' : 'This weekend';
      sel.value = Array.from(sel.options).some(o=>o.value===desired) ? desired : (sel.options[0]?.value||'This weekend');
    }
    const rec=q(`[data-time-rec-for="${selectId}"]`);
    if(rec) rec.innerHTML=`<b>Suggested time</b> · ${esc(recommendationFor(kind, idea))}`;
    if(typeof showToast==='function') showToast(calendarOn()?'Suggested from the open time on your calendar.':'Suggested a gentle default. Connect your calendar in Settings for a time that fits your week.');
  }

  window.heSwipeShowIndexV21=function(index){
    const all=visibleCandidates();
    if(!all.length){ window.HE_SWIPE_INDEX=0; if(typeof renderHearthPlanner==='function') renderHearthPlanner(); return; }
    window.HE_SWIPE_INDEX=Math.max(0,Math.min(index,all.length-1));
    if(typeof renderHearthPlanner==='function') renderHearthPlanner();
  };
  window.heOpenGroupRouteV21=function(){
    const comp=q('#heGroupRouteComposerV21');
    if(comp){ comp.classList.add('show'); comp.closest('.he-group-route-v21')?.classList.add('open'); setTimeout(()=>comp.focus({preventScroll:true}),60); }
  };
  window.heSetGroupIdeaV21=function(btn, inputId){
    const card=btn.closest('.he-group-route-composer,.he-care-composer,.he-group-card');
    if(card) qa('[data-idea]',card).forEach(b=>b.classList.toggle('selected', b===btn));
    const idea=btn.dataset.idea||'Custom';
    const input=q(`#${inputId}`);
    if(input && idea!=='Custom') input.value=`Plan a ${idea.toLowerCase()} this week`;
    const selectId=inputId.includes('Person') ? inputId.replace('Action','When') : 'heGroupWhenV20';
    const rec=q(`[data-time-rec-for="${selectId}"]`);
    if(rec) rec.innerHTML=`<b>Suggested time</b> · ${esc(recommendationFor('group', idea))}`;
    if(input && idea==='Custom') input.focus();
  };
  window.heSuggestTimeV21=function(selectId, kind, idea){ setSelectToRecommended(selectId, kind||'group', idea||''); };
  window.heUpdateActivityFirstPeopleV21=function(){
    const key=q('#heGroupSelectV20')?.value || Object.keys(window.CATEGORIES||{})[0] || 'friends';
    const wrap=q('#heActivityFirstPeople'); if(!wrap) return;
    const people=peopleForCategory(key).slice(0,8);
    wrap.innerHTML=people.map((p,i)=>`<button type="button" class="he-chip-btn ${i<3?'selected':''}" data-person-id="${esc(p.id)}" onclick="heTogglePersonChipV20(this)">${esc((p.name||'Someone').split(' ')[0])}</button>`).join('') || '<span class="he-group-sub">Add people in My Folks first.</span>';
  };
  window.heSwipeSkipCurrentV21=function(){
    const all=visibleCandidates();
    const c=all[window.HE_SWIPE_INDEX] || all[0];
    const card=q('#heSwipeCurrentCardV21');
    if(!c || !c.p) return;
    if(card) card.classList.add('swipe-left');
    setTimeout(()=>{
      window.hearthRememberSwipeSkip(c.p.id);
      window.HE_SWIPE_INDEX=Math.min(window.HE_SWIPE_INDEX, Math.max(0,visibleCandidates().length-1));
      renderHearthPlanner();
    },190);
  };
  /* An earlier `heSwipePlanCurrentV21` stood here, opening the one-on-one composer on the
     triage card. It was replaced further down by the version that simply records the yes
     and advances — the triage card carries no actions of its own — so this body had not
     run in a long time. Deleting it leaves `heChooseCareStyle` and the two composer
     builders with no caller; see the note on them. */

  const oldChoose=window.heChooseCareStyle;
  if(typeof oldChoose==='function'){
    window.heChooseCareStyle=function(personId,style){
      oldChoose(personId,style);
      setTimeout(()=>{
        const p=(window.PEOPLE||[]).find(x=>String(x.id)===String(personId));
        const composer=q(`#heCareComposer-${CSS.escape(String(personId))}`);
        if(!composer) return;
        if(style==='one'){
          const id=`heOneWhen-${personId}`;
          if(!q(`[data-time-rec-for="${esc(id)}"]`,composer)){
            composer.insertAdjacentHTML('beforeend', `<div class="he-time-recommendation" data-time-rec-for="${esc(id)}"><b>Suggested time</b> · ${esc(recommendationFor('one',''))}</div>`);
          }
          const btn=composer.querySelector('.he-composer-action.calendar');
          if(btn){ btn.classList.add('recommended'); btn.textContent='Suggest time'; btn.setAttribute('onclick',`heSuggestTimeV21('heOneWhen-${esc(personId)}','one','')`); }
        }else{
          const id=`heGroupPersonWhen-${personId}`;
          if(!q(`[data-time-rec-for="${esc(id)}"]`,composer)){
            composer.insertAdjacentHTML('beforeend', `<div class="he-time-recommendation" data-time-rec-for="${esc(id)}"><b>Suggested time</b> · ${esc(recommendationFor('group','Dinner'))}</div>`);
          }
          const btn=composer.querySelector('.he-composer-action.calendar');
          if(btn){ btn.classList.add('recommended'); btn.textContent='Suggest time'; btn.setAttribute('onclick',`heSuggestTimeV21('heGroupPersonWhen-${esc(personId)}','group', document.querySelector('#heGroupPersonAction-${esc(personId)}')?.value || '')`); }
          const actionId=`heGroupPersonAction-${personId}`;
          qa('.he-chip-btn[data-idea]',composer).forEach(chip=>chip.setAttribute('onclick',`heSetGroupIdeaV21(this,'${esc(actionId)}')`));
        }
      },20);
    };
  }

  /* The pile row has one line. Truncating the full "why now" sentence cut it mid-quote —
     leaving the generic opener standing and dropping the recorded detail, which is the
     only part of the sentence that is about this person. `shortReason` is the same fact
     said in the space available, so the row keeps what the card was worth reading for. */
  function oneLineReason(c){
    const reason=((c&&(c.shortReason||c.reason))||'Something small would land here.').replace(/\s+/g,' ').trim();
    return reason.length>82 ? reason.slice(0,79)+'…' : reason;
  }
  /* The pile asks a different question from the card that fed it. Triage was "is this
     person this week", answered against "why now"; by the time someone is on the pile
     that is settled, and the only thing left to decide is what to actually do. So the
     row carries the suggested action rather than repeating the reason — which also
     stops the recorded detail being quoted twice in the same row, once as the reason it
     came up and once inside the suggestion drawn from it. */
  function pileRowLine(c){
    const line=((c&&c.suggested)||'').replace(/\s+/g,' ').trim();
    if(!line) return oneLineReason(c);
    return line.length>82 ? line.slice(0,79)+'…' : line;
  }
  /* The triage card carries no actions of its own. Its whole job is to let the user
     recognise a person and answer one question — this week, or not. Everything about
     *how* to show up waits until the pile is complete, so nothing here competes with
     that single decision and the card fits on one screen. */
  function swipeCard(c,i,total){
    const p=c.p;
    const cc=(typeof catColors==='function'?catColors(p):{solid:'#e0713e',soft:'#f0a167'});
    const first=(p.name||'Someone').split(' ')[0];
    // The timing phrase joins the relationship line rather than sitting in its own tile:
    // it is context for the reason above it, not a second measurement of the person. It
    // carries the event's own name, because without it the line ended on a dangling
    // "· in 13 days" — a countdown to nothing, on the card the Gathering is built around.
    const timeLabel=c.event
      ? `${c.event.label} ${c.event.days<0?'just passed':c.event.days===0?'is today':c.event.days===1?'is tomorrow':'in '+c.event.days+' days'}`
      : (typeof connectionRecencyPhrase==='function'?connectionRecencyPhrase(c.days):'nothing written down yet');
    const closeness=(window.CATEGORIES&&CATEGORIES[p.cat])||'Personal';
    return `<div class="he-candidate v20 priority he-swipe-card triage" id="heSwipeCurrentCardV21" data-person-id="${esc(p.id)}" style="--person-accent:${esc(cc.solid)}">
      <div class="he-candidate-head">
        <div class="he-triage-avatar" style="${typeof avatarBG==='function'?avatarBG(p,cc):`background:${cc.solid}`}">${typeof avatarInner==='function'?avatarInner(p):esc(first[0]||'?')}</div>
        <div class="he-triage-who"><div class="he-candidate-name">${esc(p.name)}</div><div class="he-candidate-meta">${esc(p.meta||closeness)} &middot; ${esc(timeLabel)}</div></div>
        <div class="he-candidate-score"><span class="he-priority-pill">${i===0?'Up first':`${i+1} of ${total}`}</span></div>
      </div>
      <div class="he-care-sentence v20">There is a small way to show up for ${esc(first)} this week.</div>
      <div class="he-reason v20"><span>Why now:</span> ${esc(c.reason||'Something small would land here.')}</div>
    </div>`;
  }
  function progressDots(total,index){
    const max=Math.min(total,8);
    return Array.from({length:max}).map((_,i)=>`<span class="he-swipe-dot ${i<index?'done':i===index?'active':''}"></span>`).join('');
  }
  /* `priorityListMarkup` stood here — a full-pile list toggled by `heTogglePriorityList`.
     Nothing rendered it. `oneLineReason`, which it used, is still live in the pile row. */
  function groupRouteMarkup(){
    const key=Object.keys(window.CATEGORIES||{})[0] || 'friends';
    const people=peopleForCategory(key).slice(0,8);
    /* This card used to restate the question above it — its own heading, and its own list
       of the same examples ("dinner, game night, a call"). The step asked one thing three
       times over. The invitation stays above; here there is only the way to accept it. */
    return `<div class="he-group-route-v21 ui">
      <button class="he-group-route-btn" type="button" onclick="heOpenGroupRouteV21()"><span class="he-group-route-icon" aria-hidden="true">＋</span>Gather people</button>
      <div id="heGroupRouteComposerV21" class="he-group-route-composer" role="group" aria-label="Gather people" tabindex="-1">
        <div class="he-group-grid">
          <div class="he-group-row"><select id="heGroupSelectV20" onchange="heUpdateActivityFirstPeopleV21()">${categoryOptions()}</select><select id="heGroupWhenV20">${planTimes().map(b=>`<option value="${esc(b)}">${esc(b)}</option>`).join('')}</select></div>
          <div class="he-activity-chips">${groupIdeas.map((idea,i)=>`<button type="button" class="he-chip-btn ${i===0?'selected':''}" data-idea="${esc(idea)}" onclick="heSetGroupIdeaV21(this,'heGroupActionV20')">${esc(idea)}</button>`).join('')}</div>
          <input id="heGroupNameV20" class="he-group-action" placeholder="Optional name, e.g. Sunday dinner">
          <input id="heGroupActionV20" class="he-group-action" value="Plan a dinner this week">
          <div id="heActivityFirstPeople" class="he-people-chips">${people.map((p,i)=>`<button type="button" class="he-chip-btn ${i<3?'selected':''}" data-person-id="${esc(p.id)}" onclick="heTogglePersonChipV20(this)">${esc((p.name||'Someone').split(' ')[0])}</button>`).join('')}</div>
          <div class="he-time-recommendation" data-time-rec-for="heGroupWhenV20"><b>Suggested time</b> · ${esc(recommendationFor('group','Dinner'))}</div>
          <div class="he-composer-actions"><button class="he-composer-action recommended" type="button" onclick="heSuggestTimeV21('heGroupWhenV20','group',document.getElementById('heGroupActionV20')?.value||'Dinner')">Suggest time</button><button class="he-composer-action primary" type="button" onclick="hePlanGroupV20()">Add group activity</button></div>
        </div>
      </div>
    </div>`;
  }
  /* The yes pile, once triage is done. A list rather than a forced march through one
     sheet per person: planning two and leaving two is a legitimate week, and the copy
     says so. Anyone left unplanned still carries into Tending as someone on your mind. */
  function showUpListMarkup(kept){
    const rows=kept.map(c=>{
      const p=c.p;
      const cc=(typeof catColors==='function'?catColors(p):{solid:'#e0713e',soft:'#f0a167'});
      const first=(p.name||'Someone').split(' ')[0];
      return `<div class="he-showup-row" style="--person-accent:${esc(cc.solid)}">
        <div class="he-showup-avatar" style="${typeof avatarBG==='function'?avatarBG(p,cc):`background:${cc.solid}`}">${typeof avatarInner==='function'?avatarInner(p):esc(first[0]||'?')}</div>
        <div class="he-showup-who"><div class="he-showup-name">${esc(p.name)}</div><div class="he-showup-why">${esc(pileRowLine(c))}</div></div>
        <div class="he-showup-actions">
          <button class="he-showup-aside" type="button" onclick="heSetAsideFromPileV21(${jsArg(p.id)})" aria-label="Not this week for ${esc(first)}">Not this week</button>
          <button class="he-showup-go" type="button" onclick="heShowUpFromPileV21(${jsArg(p.id)})" aria-label="Show up for ${esc(first)}">Show up</button>
        </div>
      </div>`;
    }).join('');
    return `<div class="he-showup-list">${rows}</div>`;
  }

  function triageDoneMarkup(kept,undoBtn){
    if(!kept.length){
      /* Nobody in Hearth at all is a different situation from having passed on
         everyone, and it needs a way out. Saying "Hearth will bring these people
         back" when there are no people, over a step offering three things none of
         which are possible, left the user staring at a question with no answer. */
      const hasPeople=(window.PEOPLE||[]).some(p=>!p.archived);
      if(!hasPeople){
        return `<div class="he-empty ritual-empty">There's no one here yet. Add one person you'd like to stay close to, and Hearth will start bringing them forward.</div>
          <div class="he-swipe-controls solo"><button class="he-swipe-control plan" type="button" onclick="closeHearthEvening();openAddPerson()">Add someone</button></div>`;
      }
      return `<div class="he-empty ritual-empty">You left this week open. That is a real answer — Hearth will bring these people back next time.</div>
        ${undoBtn?`<div class="he-swipe-controls solo">${undoBtn}</div>`:''}`;
    }
    const count=kept.length;
    return `<div class="he-showup-intro ui">
        <div class="he-swipe-eyebrow">On your mind</div>
        <div class="he-swipe-title">${count===1?'One person, and a way to show up.':`${esc(count)} people are on your mind.`}</div>
        <div class="he-swipe-sub">Plan as many as you have room for. The rest stay in Tending, with nothing owed.</div>
      </div>
      ${showUpListMarkup(kept)}
      ${undoBtn?`<div class="he-swipe-controls solo">${undoBtn}</div>`:''}`;
  }

  /* ── Gather, before anyone is considered one at a time ──
     Whether something should be one evening together is only answerable across people,
     never from inside a single person's card — so it is asked first, over the week as a
     whole. Settling it here also shrinks the queue that follows: anyone carried by a group
     plan never comes up for individual triage at all.

     Hearth only ever names the user's own categories here and lets them pick the faces.
     It must not propose that two named people belong in a room together: the categories
     are relationship kinds, not social circles, and Hearth cannot know who has met whom. */
  window.HE_GATHER_STEP_DONE = window.HE_GATHER_STEP_DONE || false;
  window.heGatherContinueV21=function(){
    window.HE_GATHER_STEP_DONE=true;
    window.hearthGatheringProgress?.save?.();
    if(typeof window.renderHearthPlanner==='function') window.renderHearthPlanner();
  };
  function upcomingGroupPlans(){
    return currentPlans().filter(pl=>pl && pl.groupActivity);
  }
  /* Worth asking only when a gathering is actually possible — and never as the first
     thing a new user meets. Onboarding ends by promising one person and one small way
     to show up; opening instead on a group question, with nobody on the screen, reads
     as Hearth having found no one. The first Gathering goes straight to the people
     unless there is already something to gather around. */
  function gatherStepApplies(){
    const people=(window.PEOPLE||[]).filter(p=>!p.archived);
    const alreadyGathering=upcomingGroupPlans().length>0;
    if(alreadyGathering) return true;
    let firstRun=false;
    try{ firstRun=!!(window.hearthFirstGathering && window.hearthFirstGathering.pending()); }catch(e){}
    if(firstRun) return false;
    return people.length>1;
  }
  function existingGroupPlansMarkup(plans){
    if(!plans.length) return '';
    const rows=plans.map(pl=>{
      const title=pl.groupName || (window.CATEGORIES&&CATEGORIES[pl.groupKey]) || 'Group activity';
      const when=typeof planDisplayWhen==='function'?planDisplayWhen(pl):'';
      return `<div class="he-gather-plan"><div class="he-gather-plan-main"><div class="he-gather-plan-name">${esc(title)}</div><div class="he-gather-plan-when">${esc(when)}</div></div><span class="he-gather-plan-tag">Already on</span></div>`;
    }).join('');
    return `<div class="he-gather-plans">${rows}</div>`;
  }
  /* The one or two things on the coming week that look like occasions rather than the
     user's own rhythm — see hearthCalendar.gatherings() for how that is decided. Often
     there is nothing, and then this section does not appear at all.
     Rendered asynchronously because the calendar read is a native round-trip — the step
     paints immediately and this fills in if and when it arrives. */
  function calendarEventsMarkup(){
    return `<div id="heGatherCalendarV21" class="he-gather-plans" hidden></div>`;
  }
  function whenLabel(ts){
    const d=new Date(ts), now=new Date();
    const days=Math.round((new Date(d).setHours(0,0,0,0)-new Date(now).setHours(0,0,0,0))/86400000);
    const day=days===0?'Today':days===1?'Tomorrow':d.toLocaleDateString(undefined,{weekday:'long'});
    return `${day} · ${d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}`;
  }
  function fillCalendarEvents(){
    const box=q('#heGatherCalendarV21');
    if(!box || typeof window.hearthCalendar?.gatherings!=='function') return;
    Promise.resolve(safe(()=>window.hearthCalendar.gatherings(),[])).then(events=>{
      const list=Array.isArray(events)?events:[];
      const target=q('#heGatherCalendarV21');
      if(!target || !list.length) return;
      target.hidden=false;
      target.innerHTML=`<div class="he-gather-caption">Already on your week</div>`+list.map(ev=>
        `<div class="he-gather-plan"><div class="he-gather-plan-main"><div class="he-gather-plan-name">${esc(ev.title)}</div><div class="he-gather-plan-when">${esc(whenLabel(ev.start))}</div></div><button class="he-gather-plan-add" type="button" onclick="heGatherAroundEventV21(${Number(ev.start)||0})">Bring someone</button></div>`
      ).join('');
    }).catch(()=>{});
  }
  /* Opens the group composer with the event's own name as the starting point. Hearth
     does not add anyone to the real calendar event — it plans alongside it, and who
     comes is the user's choice, as it is everywhere else here. */
  window.heGatherAroundEventV21=function(startTs){
    const box=q('#heGatherCalendarV21');
    const name=box?.querySelector(`[onclick*="${Number(startTs)||0}"]`)?.closest('.he-gather-plan')?.querySelector('.he-gather-plan-name')?.textContent || '';
    window.heOpenGroupRouteV21();
    setTimeout(()=>{
      const nameField=q('#heGroupNameV20');
      if(nameField && name) nameField.value=name;
    },40);
  };
  function gatherStepMarkup(){
    const plans=upcomingGroupPlans();
    const title=plans.length
      ? (plans.length===1?'Something is already on this week.':'A few things are already on this week.')
      : 'Anything worth doing together?';
    const sub=plans.length
      ? 'You can plan something else here, or carry on to the people Hearth noticed.'
      : 'Dinner, a game night, a call — one evening can hold several people at once. Or carry on.';
    return `<div class="he-planner-v21 gather-stage">
      <div class="he-showup-intro ui">
        <div class="he-swipe-eyebrow">Gathering people</div>
        <div class="he-swipe-title">${esc(title)}</div>
        <div class="he-swipe-sub">${esc(sub)}</div>
      </div>
      ${existingGroupPlansMarkup(plans)}
      ${calendarEventsMarkup()}
      ${groupRouteMarkup()}
      <!-- Carrying on is the quiet way past this step. It used to wear the accent that
           marks a choice, so it competed with Gather people for the same glance. The
           capture-phase router matches he-gather-next first, so the accent class was
           never what made the button work. -->
      <div class="he-gather-continue">
        <button class="he-swipe-control he-gather-next" type="button" onclick="heGatherContinueV21()">Next →</button>
      </div>
    </div>`;
  }

  /* The planner's three stages — gathering people, the queue, the pile at the end —
     each replace this whole box, and used to cut straight from one to the next. Moving
     to the next person does not: that card carries its own movement, and fading the
     stage around it would announce a change of place where there was only a change of
     card. First paint does not fade either — arriving at the stage is already a fade of
     its own, and doing both makes the surface arrive twice. */
  function fadePlannerStage(box, kind){
    const previous=box.dataset.plannerStage;
    box.dataset.plannerStage=kind;
    if(!previous || previous===kind) return;
    box.classList.remove('he-fade-in');
    void box.offsetWidth;
    box.classList.add('he-fade-in');
  }

  window.renderHearthPlanner=function(){
    const box=q('#hearthPlanner'); if(!box) return;
    /* "Who is on your mind this week?" is the heading for the queue of people. While
       the gather step is up, nobody is on screen yet — so it asked a question this step
       does not answer, above the one it does. The stage carries the flag; the heading
       comes back with the people it belongs to. */
    const stage=q('#talesEvening');
    // Gather first: settling a group here removes those people from the queue below.
    if(!window.HE_GATHER_STEP_DONE && gatherStepApplies()){
      if(stage) stage.classList.add('he-gather-step');
      box.innerHTML=gatherStepMarkup();
      fadePlannerStage(box,'gather');
      fillCalendarEvents();
      return;
    }
    if(stage) stage.classList.remove('he-gather-step');
    seedFirstGatheringKeep();
    const all=visibleCandidates();
    if(window.HE_RESUME_PERSON_ID){
      const resumeIndex=all.findIndex(c=>String(c.p?.id)===String(window.HE_RESUME_PERSON_ID));
      if(resumeIndex>=0) window.HE_SWIPE_INDEX=resumeIndex;
      window.HE_RESUME_PERSON_ID=null;
    }
    if(window.HE_SWIPE_INDEX>=all.length) window.HE_SWIPE_INDEX=Math.max(0,all.length-1);
    const current=all[window.HE_SWIPE_INDEX];
    const remaining=all.length;
    const planned=currentPlans().length;
    const skipped=(window.HE_SWIPE_SKIPPED&&window.HE_SWIPE_SKIPPED.size)||0;
    const kept=window.hearthKeptCandidates();
    const undoBtn=(window.HE_SWIPE_UNDO_STACK&&window.HE_SWIPE_UNDO_STACK.length)?`<button class="he-swipe-control undo" type="button" onclick="heUndoLastSwipe()" aria-label="Undo last decision"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h9a5 5 0 0 1 0 10H8"/><path d="M7 5 3 10l4 5"/></svg></button>`:'';

    // Triage finished — move to planning the pile.
    if(!current){
      box.innerHTML=`<div class="he-planner-v21 planning-stage">${triageDoneMarkup(kept,undoBtn)}</div>`;
      fadePlannerStage(box,'done');
      return;
    }

    /* One counter, no instructions: the stage header already says what to do, and the
       card's own hint teaches the gesture. Repeating either here was most of what made
       this screen scroll. */
    const intro=`<div class="he-swipe-intro ui compact"><div class="he-swipe-intro-top"><div class="he-swipe-eyebrow">People to consider</div><div class="he-swipe-count">${esc(remaining)} left · ${esc(kept.length)} this week</div></div></div>`;
    box.innerHTML=`<div class="he-planner-v21">${intro}<div class="he-swipe-stage">${swipeCard(current,window.HE_SWIPE_INDEX,all.length)}</div><div class="he-swipe-controls${undoBtn?' with-undo':''}"><button class="he-swipe-control skip" type="button" onclick="heSwipeSkipCurrentV21()">Not this week</button>${undoBtn}<button class="he-swipe-control plan" type="button" onclick="heSwipePlanCurrentV21()">This week</button></div><div class="he-swipe-progress">${progressDots(Math.max(all.length,1),window.HE_SWIPE_INDEX)}</div></div>`;
    fadePlannerStage(box,'queue');
  };

  const _hePlanPerson=window.hePlanPersonV20;
  if(typeof _hePlanPerson==='function'){
    window.hePlanPersonV20=function(personId){
      _hePlanPerson(personId);
      window.hearthForgetSwipeSkip(personId);
      setTimeout(()=>{ if(window.HE_STAGE==='forward' && typeof renderHearthPlanner==='function') renderHearthPlanner(); },60);
    };
  }
  const _hePlanGather=window.hePlanGatherForPersonV20;
  if(typeof _hePlanGather==='function'){
    window.hePlanGatherForPersonV20=function(personId){
      _hePlanGather(personId);
      window.hearthForgetSwipeSkip(personId);
      setTimeout(()=>{ if(window.HE_STAGE==='forward' && typeof renderHearthPlanner==='function') renderHearthPlanner(); },60);
    };
  }
})();

/* ===== source: <script id="hearth-change-21b-swipe-button-font-fix-script"> (originally line 5282) ===== */

/* ── Change 21b: reliable tap handlers for swipe queue controls ── */
(function(){
  const qs=(sel,root=document)=>root.querySelector(sel);
  const cssEscape=(value)=>{
    const s=String(value==null?'':value);
    if(window.CSS && typeof window.CSS.escape==='function') return window.CSS.escape(s);
    return s.replace(/[^a-zA-Z0-9_-]/g, ch=>'\\'+ch);
  };
  function plannerContains(node){
    return !!node?.closest?.('#hearthPlanner');
  }
  function currentCard(){ return qs('#heSwipeCurrentCardV21'); }
  function currentPersonId(){ return currentCard()?.dataset?.personId || null; }
  function rerender(){ if(typeof window.renderHearthPlanner==='function') window.renderHearthPlanner(); }

  window.heSwipeSkipCurrentV21=function(){
    if(Date.now()<(window.HE_DECISION_LOCK_UNTIL||0)) return;
    window.HE_DECISION_LOCK_UNTIL=Date.now()+250;
    const personId=currentPersonId();
    if(!personId) return;
    window.HE_SWIPE_SKIPPED = window.HE_SWIPE_SKIPPED || new Set();
    if(!(window.HE_SWIPE_SKIPPED instanceof Set)) window.HE_SWIPE_SKIPPED = new Set(Array.from(window.HE_SWIPE_SKIPPED||[]));
    if(typeof window.hearthRememberSwipeSkip==='function') window.hearthRememberSwipeSkip(personId);
    else window.HE_SWIPE_SKIPPED.add(String(personId));
    window.HE_SWIPE_UNDO_STACK.push({personId, kind:'skip'});
    if(typeof window.HE_SWIPE_INDEX !== 'number') window.HE_SWIPE_INDEX=0;
    rerender();
    window.hearthGatheringProgress?.save?.();
    requestAnimationFrame(()=>qs('#hearthPlanner .he-swipe-control.skip, #hearthPlanner .he-showup-go')?.focus({preventScroll:true}));
  };

  /* A yes is triage, not a commitment: it moves the person onto the pile and moves the
     queue on. How to show up is chosen afterwards, over everyone at once. */
  window.heSwipePlanCurrentV21=function(){
    if(Date.now()<(window.HE_DECISION_LOCK_UNTIL||0)) return;
    window.HE_DECISION_LOCK_UNTIL=Date.now()+250;
    const personId=currentPersonId();
    if(!personId) return;
    if(typeof window.hearthRememberSwipeKeep==='function') window.hearthRememberSwipeKeep(personId);
    window.HE_SWIPE_UNDO_STACK.push({personId, kind:'keep'});
    if(typeof window.HE_SWIPE_INDEX !== 'number') window.HE_SWIPE_INDEX=0;
    rerender();
    window.hearthGatheringProgress?.save?.();
    requestAnimationFrame(()=>qs('#hearthPlanner .he-swipe-control.skip, #hearthPlanner .he-showup-go')?.focus({preventScroll:true}));
  };

  window.heOpenGroupRouteV21=function(opener){
    const planner=opener?.closest?.('#hearthPlanner')||Array.from(document.querySelectorAll('#hearthPlanner')).find(node=>node.offsetParent!==null)||qs('#hearthPlanner');
    const comp=qs('#heGroupRouteComposerV21',planner||document);
    if(!comp) return;
    comp.classList.add('show');
    /* The wrapper is invisible until there is something to hold: a card drawn around a
       single button is a card inside a card for no reason. */
    comp.closest('.he-group-route-v21')?.classList.add('open');
    /* Focus lands on the composer itself, never on the first field inside it. Focusing
       a select or a text input on iOS summons its picker or the keyboard the instant the
       composer appears — the user is asked to answer before they have read the question,
       and half the step is hidden behind a wheel they did not ask for. The region is
       focusable so keyboard and VoiceOver still arrive at what just opened. */
    setTimeout(()=>comp.focus({preventScroll:true}),70);
  };

  /* Two `heTogglePriorityListV21` definitions stood here and just above, the later
     shadowing the earlier. Both toggled `#heSwipePriorityListV21`, which was built only
     by `priorityListMarkup` — itself never rendered — so neither could ever find its
     element. The click branch that reached them went with them. */

  /* This runs in the capture phase and stops the event, so anything it matches never
     reaches its own onclick. The gather step's continue button borrows the same
     .he-swipe-control.plan styling, so it was being read as "plan the current person",
     which returns silently when no card is on screen — the button simply did nothing.
     Route it here by its own class rather than leaving it to an onclick that cannot
     fire. */
  document.addEventListener('click', function(e){
    const target=e.target;
    if(!plannerContains(target)) return;
    const next=target.closest('.he-gather-next');
    const skip=target.closest('.he-swipe-control.skip');
    const plan=target.closest('.he-swipe-control.plan');
    const group=target.closest('.he-swipe-link.strong,.he-group-route-btn');
    if(next){ e.preventDefault(); e.stopPropagation(); window.heGatherContinueV21(); return; }
    if(skip){ e.preventDefault(); e.stopPropagation(); window.heSwipeSkipCurrentV21(); return; }
    if(plan){ e.preventDefault(); e.stopPropagation(); window.heSwipePlanCurrentV21(); return; }
    if(group){ e.preventDefault(); e.stopPropagation(); window.heOpenGroupRouteV21(group); return; }
  }, true);
})();

/* ===== source: <script id="hearth-change-22-hearth-evening-swipe-calendar-cleanup-script"> (originally line 5355) ===== */

/* ── Change 22: remove stage chips, make calendar one-time, make planning swipe-first ── */
(function(){
  const q=(sel,root=document)=>root.querySelector(sel);
  const qa=(sel,root=document)=>Array.from(root.querySelectorAll(sel));
  const on=()=>localStorage.getItem('hearth_calendar_context')==='on';
  function syncCalendarState(){
    const eve=q('#talesEvening');
    if(eve) eve.classList.toggle('he-calendar-connected', on());
    qa('#talesEvening .he-calendar-context').forEach(card=>{
      if(on()) card.remove();
    });
    const profileRows=qa('#hearthSettingsLayer .prow');
    profileRows.forEach(row=>{
      const label=(row.textContent||'').trim().toLowerCase();
      if(!label.startsWith('calendar')) return;
      const tog=row.querySelector('.ptog');
      if(!tog) return;
      tog.classList.toggle('on', on());
      tog.setAttribute('role','switch');
      tog.setAttribute('aria-checked', on()?'true':'false');
      /* State only. This used to replace the row's own `onclick` with the Gathering's
         toggle, so the Calendar switch silently ran a different function from the one
         it declares — and `hearthToggleCalendar`, which is the newer path that explains the
         ask, records which scope was agreed to, and updates the status line beneath the
         row, could never run from the row it was written for. The Gathering keeps the
         switch looking right; what the switch does belongs to Settings. */
    });
  }
  /* So the Calendar switch in Settings can keep the Gathering in step without owning its
     internals. */
  window.hearthSyncCalendarSurfaces=function(){ syncCalendarState(); cleanForwardCopy(); };
  function cleanForwardCopy(){
    const panel=q('#talesEvening[data-stage="forward"] .wrapped-forward');
    if(!panel || panel.dataset.change22==='1') return;
    panel.dataset.change22='1';
    const h=panel.querySelector('h3');
    // One source for this heading: enhanceForwardIntro() writes it, this re-asserts it.
    const heading=typeof window.hearthForwardHeadingText==='function'?window.hearthForwardHeadingText():'';
    if(h&&heading) h.textContent=heading;
    // Any leftover paragraph from an earlier build of this panel: the stages below
    // carry their own instructions now, so a second copy here only costs screen.
    panel.querySelectorAll('p').forEach(el=>el.remove());
  }
  function afterRender(){
    syncCalendarState();
    cleanForwardCopy();
  }
  window.heToggleCalendarContextV22=function(force){
    const next = typeof force==='boolean' ? force : !on();
    localStorage.setItem('hearth_calendar_context', next?'on':'off');
    if(next && typeof window.hearthRecordCalendarScope==='function') window.hearthRecordCalendarScope();
    syncCalendarState();
    cleanForwardCopy();
    const copy=q('#heCalendarContextCopy');
    if(copy) copy.textContent = next ? 'Your calendar is connected. You can change this anytime in Settings.' : 'Optional. Connect your calendar and Hearth can suggest a time that fits your week.';
    const btn=q('#heCalendarContextBtn');
    if(btn) btn.textContent = next ? 'Calendar on' : 'Use calendar';
    if(next){
      qa('#talesEvening .he-calendar-context').forEach(card=>{
        card.style.transition='opacity .22s ease, transform .22s ease';
        card.style.opacity='0';
        card.style.transform='translateY(-8px)';
        setTimeout(()=>{ card.remove(); syncCalendarState(); },230);
      });
    }
    if(typeof showToast==='function') showToast(next?'Your calendar is connected. You can change this anytime in Settings.':'Hearth is no longer using your calendar.');
  };
  window.heToggleCalendarContextV20=window.heToggleCalendarContextV22;

  const _open=window.openHearthEvening;
  if(typeof _open==='function'){
    window.openHearthEvening=function(stage){
      const result=_open.apply(this,arguments);
      setTimeout(afterRender,0);
      setTimeout(afterRender,80);
      return result;
    };
  }
  const _set=window.heSetHearthEveningStage;
  if(typeof _set==='function'){
    window.heSetHearthEveningStage=function(stage){
      const result=_set.apply(this,arguments);
      setTimeout(afterRender,0);
      setTimeout(afterRender,80);
      return result;
    };
  }
  const _render=window.renderHearthEvening;
  if(typeof _render==='function'){
    window.renderHearthEvening=function(){
      const result=_render.apply(this,arguments);
      setTimeout(afterRender,0);
      setTimeout(afterRender,80);
      return result;
    };
  }
  const _planner=window.renderHearthPlanner;
  if(typeof _planner==='function'){
    window.renderHearthPlanner=function(){
      const result=_planner.apply(this,arguments);
      setTimeout(afterRender,0);
      return result;
    };
  }

  document.addEventListener('click',function(e){
    const btn=e.target.closest && e.target.closest('#heCalendarContextBtn');
    if(btn){ e.preventDefault(); e.stopPropagation(); window.heToggleCalendarContextV22(true); }
  },true);
  document.addEventListener('DOMContentLoaded',()=>setTimeout(afterRender,80));
  const mo=new MutationObserver(()=>afterRender());
  mo.observe(document.documentElement,{childList:true,subtree:true});
  setTimeout(afterRender,120);
})();

/* ===== source: <script id="hearth-top-scroll-mask-no-cut-js"> (originally line 5473) ===== */

(function(){
  const FADE_AFTER_PX = 10;

  function isHearthPage(){
    return document.body.classList.contains('on-hearth');
  }

  function updateScrollFade(scroller){
    if(!scroller || !scroller.classList || !scroller.classList.contains('scroll')) return;
    const shouldFade = !isHearthPage() && scroller.scrollTop > FADE_AFTER_PX;
    scroller.classList.toggle('hearth-top-fade-active', shouldFade);
  }

  function bindScroller(scroller){
    if(!scroller || scroller.dataset.hearthTopFadeBound === '1') return;
    scroller.dataset.hearthTopFadeBound = '1';
    scroller.addEventListener('scroll', () => updateScrollFade(scroller), {passive:true});
    updateScrollFade(scroller);
  }

  function refreshAll(){
    document.querySelectorAll('.scroll').forEach(scroller => {
      bindScroller(scroller);
      updateScrollFade(scroller);
    });
  }

  document.addEventListener('DOMContentLoaded', refreshAll);
  window.addEventListener('load', refreshAll);

  const mo = new MutationObserver(refreshAll);
  mo.observe(document.documentElement, {childList:true, subtree:true, attributes:true, attributeFilter:['class']});

  // Some screens are rendered/swapped after taps; refresh shortly after navigation too.
  document.addEventListener('click', () => setTimeout(refreshAll, 80), true);
  setTimeout(refreshAll, 120);
})();

/* ===== source: <script id="hearth-evening-compact-bottom-nav-js"> (originally line 5515) ===== */

(function(){
  /* Whether the Gathering is up is now a question about its own layer. This used to
     read #talesEvening's inline display, which the Gathering carried while it lived
     inside the Tales screen; it has none there any more, so the test was true from
     the first frame and both classes never came off. The Arrive copy this block also
     used to patch is written by softenGatheringArrive(), which owns that stage. */
  function sync(stage){
    const open=!!document.querySelector('#hearthGatheringLayer.show');
    document.body.classList.toggle('he-ritual-open', open);
    const eve=document.querySelector('#talesEvening');
    const st=stage || (eve && eve.getAttribute('data-stage')) || window.HE_STAGE || 'arrive';
    document.body.classList.toggle('he-ritual-arrive', open && st==='arrive');
  }
  function wrap(){
    if(window.__heCompactBottomNavWrapped) return;
    const open=window.openHearthEvening;
    if(typeof open==='function'){
      window.openHearthEvening=function(stage='arrive'){
        const r=open.apply(this,arguments);
        setTimeout(()=>sync(stage),0); setTimeout(()=>sync(stage),80);
        return r;
      };
    }
    const close=window.closeHearthEvening;
    if(typeof close==='function'){
      window.closeHearthEvening=function(){
        const r=close.apply(this,arguments);
        document.body.classList.remove('he-ritual-open','he-ritual-arrive');
        return r;
      };
    }
    const set=window.heSetHearthEveningStage;
    if(typeof set==='function'){
      window.heSetHearthEveningStage=function(stage){
        const r=set.apply(this,arguments);
        setTimeout(()=>sync(stage),0); setTimeout(()=>sync(stage),80);
        return r;
      };
    }
    const render=window.renderHearthEvening;
    if(typeof render==='function'){
      window.renderHearthEvening=function(){
        const r=render.apply(this,arguments);
        setTimeout(()=>sync(),0);
        return r;
      };
    }
    window.__heCompactBottomNavWrapped=true;
    sync();
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',wrap); else wrap();
  document.addEventListener('click',()=>setTimeout(()=>sync(),80),true);
})();

/* ===== source: <script id="hearth-change-23-this-weeks-warmth-finish"> (originally line 5583) ===== */

/* ── Change 23: move full plan review to Finish, rename it This Week's Warmth, add adjustment fallback ── */
(function(){
  const q=(sel,root=document)=>root.querySelector(sel);
  const esc=(v)=> typeof escapeHtml==='function' ? escapeHtml(v==null?'':String(v)) : String(v==null?'':v).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const safe=(fn,fallback)=>{try{return fn();}catch(e){console.warn('[Hearth warmth finish]',e);return fallback;}};
  const js=(v)=>JSON.stringify(String(v));
  function plans(){ return safe(()=> typeof activePlans==='function' ? activePlans() : (window.PLANS||[]).filter(p=>!p.done), []) || []; }
  function persist(){ safe(()=>{ if(typeof savePlans==='function') savePlans(); }); safe(()=>{ if(typeof saveExtras==='function') saveExtras(); }); }
  function personFor(pl){ return (window.PEOPLE||[]).find(p=>String(p.id)===String(pl.personId || pl.centeredPersonId)); }
  function planTitle(pl){
    if(pl.groupActivity) return pl.groupName || ((window.CATEGORIES||{})[pl.groupKey]) || 'Group activity';
    return personFor(pl)?.name || 'Someone';
  }
  function initials(name){ return String(name||'?').split(/\s+/).filter(Boolean).map(w=>w[0]).slice(0,2).join('').toUpperCase() || '?'; }
  function planAccent(pl){
    const p=personFor(pl);
    if(pl.groupActivity){ return ((window.CAT_COLORS||{})[pl.groupKey]) || ((window.CAT_COLORS||{})._default) || {solid:'#e0713e',soft:'#f0a167'}; }
    return p && typeof catColors==='function' ? catColors(p) : {solid:'#e0713e',soft:'#f0a167'};
  }
  function avatar(pl){
    const p=personFor(pl), cc=planAccent(pl), title=planTitle(pl);
    if(!pl.groupActivity && p){
      return `<div class="avatar sm" style="${typeof avatarBG==='function'?avatarBG(p,cc):`background:${esc(cc.solid)}`}">${typeof avatarInner==='function'?avatarInner(p):esc(initials(p.name))}</div>`;
    }
    return `<div class="avatar sm group-avatar" style="background:linear-gradient(135deg,${esc(cc.solid)},${esc(cc.soft)});color:#fff">${esc(initials(title))}</div>`;
  }
  function soft(pl){ return typeof planDisplayWhen==='function' ? planDisplayWhen(pl) : (typeof softWhen==='function' ? softWhen(pl.when||'This week') : (pl.when||'this week')); }
  function planRow(pl){
    const group=!!pl.groupActivity, id=String(pl.id), cc=planAccent(pl);
    const calendarMeta=window.hearthCalendarExportMeta?window.hearthCalendarExportMeta(pl):{tag:'Choose a time',cta:'Choose a time'};
    const timingOptions=[...PLAN_BUCKETS];
    if(pl.when&&!timingOptions.includes(pl.when)) timingOptions.splice(Math.min(4,timingOptions.length),0,pl.when);
    return `<div class="he-warmth-row ${group?'group-plan':''}" style="--person-accent:${esc(cc.solid)}">
      <div class="he-warmth-main">
        ${avatar(pl)}
        <div class="he-warmth-info">
          <div class="he-warmth-name">${esc(planTitle(pl))} · ${esc(soft(pl))}</div>
          <div class="he-warmth-note">${esc(pl.what || 'A small act of care')}</div>
          <div class="he-warmth-tags"><span class="he-warmth-tag">${group?'Gather people':'One-on-one'}</span><span class="he-warmth-tag">${esc(calendarMeta.tag)}</span></div>
        </div>
      </div>
      <div class="he-warmth-actions">
        <button class="he-warmth-action" type="button" onclick="heMoveWarmthPlan(${js(id)})">Move</button>
        <button class="he-warmth-action" type="button" onclick="heLaterWarmthPlan(${js(id)})">Later</button>
        <button class="he-warmth-action" type="button" onclick="heRemoveWarmthPlan(${js(id)})">Remove</button>
      </div>
      <button class="he-calendar-export-action he-warmth-calendar-action" type="button" onclick="heExportPlanV20(${js(id)})">${esc(calendarMeta.cta)}</button>
      <div class="he-care-composer" id="heWarmthEdit-${esc(id)}">
        <div class="he-composer-grid">
          <textarea class="he-composer-textarea" id="heWarmthAction-${esc(id)}">${esc(pl.what||'A small act of care')}</textarea>
          <select class="he-composer-select" id="heWarmthWhen-${esc(id)}">${timingOptions.map(option=>`<option value="${esc(option)}" ${option===(pl.when||'This week')?'selected':''}>${esc(option)}</option>`).join('')}</select>
          <div class="he-composer-actions"><button class="he-composer-action" type="button" onclick="heCancelWarmthPlan()">Cancel</button><button class="he-composer-action primary" type="button" onclick="heSaveWarmthPlan(${js(id)})">Save change</button></div>
        </div>
      </div>
    </div>`;
  }
  function applyForwardSummary(){
    const eve=q('#talesEvening[data-stage="forward"]'); if(!eve) return;
    const old=q('.wrapped-calendar',eve); if(old) old.remove();
    /* Reuse the panel if it is already there rather than bailing out. Bailing meant the
       summary was written once, when the week was still empty, and never spoke again —
       so it went on saying "nothing carried forward" over a pile the user had just built. */
    const existing=q('.he-forward-summary',eve);
    const count=plans().length;
    const wrap=existing || document.createElement('section');
    wrap.className='he-forward-summary ui '+(count?'':'empty');
    // With nobody in Hearth, none of "one person, a group, a quiet week" is available.
    const anyPeople=(window.PEOPLE||[]).some(p=>!p.archived);
    /* People given a yes but not yet planned live in the pile directly above this panel.
       Counting only plans made it announce "Nothing carried forward yet" while the person
       the user had just chosen sat a few pixels higher up the same screen. */
    const kept=(typeof window.hearthKeptCandidates==='function')
      ? (function(){ try{ return window.hearthKeptCandidates().length; }catch(e){ return 0; } })() : 0;
    const emptySub=!anyPeople
      ? 'Once someone is in your Hearth, whatever you choose for them will be held here.'
      : kept
        ? `Choose a way to show up above, whenever you're ready. Anyone you leave stays on your mind, with nothing owed.`
        : 'Plan for one person, gather a group, or finish with a quiet week.';
    const emptyTitle = kept
      ? `${kept===1?'One person is':`${kept} people are`} on your mind`
      : 'Nothing carried forward yet';
    wrap.innerHTML=`<div class="he-forward-summary-main"><div class="he-forward-summary-label">This Week's Warmth</div><div class="he-forward-summary-title">${count?`${count} small promise${count===1?'':'s'} added to your week`:emptyTitle}</div><div class="he-forward-summary-sub">${count?'Review and adjust everything before you finish.':emptySub}</div></div><button class="he-forward-summary-btn" type="button" onclick="finishHearthEvening()">${count?'Review before finishing →':'Finish quietly →'}</button>`;
    if(!existing){
      const planner=q('#hearthPlanner',eve);
      if(planner) planner.insertAdjacentElement('afterend',wrap);
    }
  }
  // The pile changes on every triage decision, so the summary is refreshed with it.
  ['heSwipePlanCurrentV21','heSwipeSkipCurrentV21','heUndoLastSwipe','renderHearthPlanner']
    .forEach(name=>{
      const prev=window[name];
      if(typeof prev!=='function' || prev.__summarySynced) return;
      const fn=function(){ const r=prev.apply(this,arguments); setTimeout(applyForwardSummary,220); return r; };
      fn.__summarySynced=true;
      window[name]=fn;
    });
  /* After a first Gathering — and only then — Hearth asks for a weekly time.
     By now the user has seen exactly what they would be scheduling. */
  const DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  let scheduleStep='ask';
  function currentEvening(){
    const eve=(window.HEARTH_EVENING)||{};
    return {day:Number(eve.day)||0, time:eve.time||'20:00'};
  }
  function scheduleMarkup(){
    const eve=currentEvening();
    if(scheduleStep==='notify'){
      return `<div class="he-reward-schedule-title">Hearth can send one quiet nudge when it’s time.</div>
        <div class="he-reward-schedule-sub">Just the one. No badges, no counting.</div>
        <div class="he-reward-schedule-actions"><button type="button" class="he-reward-schedule-go" data-schedule="allow">Allow nudges</button><button type="button" class="he-reward-schedule-skip" data-schedule="skip-notify">Not now</button></div>`;
    }
    if(scheduleStep==='done'){
      const shown=safe(()=>displayHearthTime(eve.time), eve.time);
      return `<div class="he-reward-schedule-done">Your Hearth Gathering: <b>${esc(DAYS[eve.day]||'Sunday')} at ${esc(shown)}</b>. You can change it in Settings.</div>`;
    }
    if(scheduleStep==='skipped'){
      return `<div class="he-reward-schedule-done">No weekly time for now. You can choose one in Settings whenever you like.</div>`;
    }
    /* The first Gathering ends here, and until now nothing had ever said what a Hearth
       Gathering is — the panel went straight to asking the user to schedule a weekly one
       by name. Explaining it here rather than earlier is deliberate: they have just been
       through one, so this describes something they have done instead of promising
       something abstract, and the ask comes after the answer to "what am I agreeing to?" */
    return `<div class="he-reward-schedule-title">That was a Hearth Gathering.</div>
      <div class="he-reward-schedule-sub">Once a week, Hearth brings a few of the people on your mind back to you, and helps you choose one small way to show up. There is nothing to catch up on and no list to clear — just a few quiet minutes.</div>
      <div class="he-reward-schedule-ask">Would you like it to come back each week?</div>
      <div class="he-reward-schedule-row">
        <label class="he-reward-schedule-field"><span>Day</span><select id="heRewardDay">${DAYS.map((d,i)=>`<option value="${i}"${i===eve.day?' selected':''}>${d}</option>`).join('')}</select></label>
        <label class="he-reward-schedule-field"><span>Time</span><input id="heRewardTime" type="time" value="${esc(eve.time)}"></label>
      </div>
      <div class="he-reward-schedule-actions"><button type="button" class="he-reward-schedule-go" data-schedule="set">Set my weekly Gathering</button><button type="button" class="he-reward-schedule-skip" data-schedule="skip">Not yet</button></div>`;
  }
  function renderSchedule(){
    const host=q('#heRewardSchedule');
    if(host) host.innerHTML=scheduleMarkup();
  }
  document.addEventListener('click',e=>{
    const target=e.target;
    if(!target || !target.closest) return;
    // Carrying forward ends the first Gathering, whatever the user chose.
    if(target.closest('.he-warmth-primary')){ safe(()=>window.hearthFirstGathering&&window.hearthFirstGathering.finish()); return; }
    const btn=target.closest('[data-schedule]');
    if(!btn) return;
    const action=btn.getAttribute('data-schedule');
    if(action==='set'){
      const dayEl=document.getElementById('heRewardDay'), timeEl=document.getElementById('heRewardTime');
      window.HEARTH_EVENING={day:Number(dayEl&&dayEl.value)||0, time:(timeEl&&timeEl.value)||'20:00'};
      scheduleStep='notify';
      safe(()=>window.saveHearthEvening&&window.saveHearthEvening());
      // Saving refreshes the whole Gathering view on the next frame, which
      // rebuilds this panel — so redraw it once that has happened.
      const redraw=()=>{ if((window.HE_STAGE||'')==='reward') renderFinish(); };
      if(typeof requestAnimationFrame==='function') requestAnimationFrame(()=>requestAnimationFrame(redraw));
      else setTimeout(redraw,0);
      return;
    } else if(action==='skip'){
      scheduleStep='skipped';
    } else if(action==='allow'){
      safe(()=>window.requestGentleNotificationPermission&&window.requestGentleNotificationPermission());
      scheduleStep='done';
    } else if(action==='skip-notify'){
      scheduleStep='done';
    } else return;
    renderSchedule();
  });
  function renderFinish(){
    const eve=q('#talesEvening[data-stage="reward"]'), body=q('#heStageBody'); if(!eve||!body) return;
    const list=plans().sort((a,b)=> (typeof planSortValue==='function'?planSortValue(a)-planSortValue(b):0));
    const names=list.map(planTitle).filter(Boolean).slice(0,4);
    const firstRun=safe(()=>window.hearthFirstGathering&&window.hearthFirstGathering.pending(),false);
    body.classList.remove('he-fade-in'); void body.offsetWidth; body.classList.add('he-fade-in');
    body.innerHTML=`<section class="he-warmth-finish ui he-stage-panel">
      <div class="he-warmth-kicker">Finish</div>
      <div class="he-warmth-title">This week has care built in.</div>
      <div class="he-warmth-copy">Hearth will keep these small promises warm${names.length?` — especially for <b>${esc(names.join(', '))}</b>`:''}. You can still move, soften, or remove anything before carrying it forward.</div>
      <div class="he-warmth-kicker">This Week's Warmth</div>
      ${list.length?`<div class="he-warmth-list">${list.map(planRow).join('')}</div>`:`<div class="he-warmth-empty">Nothing is locked in. You can carry forward a quiet week, or go back and choose one small act of care.</div>`}
      ${firstRun?`<div class="he-reward-schedule" id="heRewardSchedule">${scheduleMarkup()}</div>`:''}
      <div class="he-warmth-footer"><button class="he-warmth-secondary" type="button" onclick="heSetHearthEveningStage('forward')">Make a change</button><button class="he-warmth-primary" type="button" onclick="heCarryWarmthForward()">Carry it forward</button></div>
    </section>`;
  }
  function apply(){ if((window.HE_STAGE||'')==='forward') applyForwardSummary(); if((window.HE_STAGE||'')==='reward') renderFinish(); }

  window.heMoveWarmthPlan=function(planId){
    const pl=(window.PLANS||[]).find(p=>String(p.id)===String(planId));
    if(pl && pl.source==='show_up' && typeof pl.whenTimestamp==='number' && typeof rescheduleProposedPlan==='function'){
      rescheduleProposedPlan(planId);
      return;
    }
    const editor=document.getElementById('heWarmthEdit-'+String(planId));
    if(!editor) return;
    q('.he-care-composer.show')?.classList.remove('show');
    editor.classList.add('show');
    setTimeout(()=>editor.querySelector('input,select,textarea,button')?.focus({preventScroll:true}),40);
  };
  window.heCancelWarmthPlan=function(){ renderFinish(); };
  window.heSaveWarmthPlan=function(planId){
    const pl=(window.PLANS||[]).find(p=>String(p.id)===String(planId)); if(!pl) return;
    const action=document.getElementById('heWarmthAction-'+String(planId));
    const when=document.getElementById('heWarmthWhen-'+String(planId));
    if(action&&action.value.trim()) pl.what=action.value.trim();
    if(when&&when.value) pl.when=when.value;
    persist(); renderFinish();
    if(typeof renderPeople==='function') renderPeople();
    if(typeof showToast==='function') showToast('That promise has been updated.');
  };
  window.heLaterWarmthPlan=function(planId){
    const pl=(window.PLANS||[]).find(p=>String(p.id)===String(planId));
    if(pl && pl.source==='show_up' && typeof pl.whenTimestamp==='number' && typeof rescheduleProposedPlan==='function'){
      rescheduleProposedPlan(planId);
      return;
    }
    if(pl){ pl.when = String(pl.when||'').toLowerCase().includes('next') ? 'Someday' : 'Next week'; persist(); }
    renderFinish();
    if(typeof showToast==='function') showToast('Moved later. It will still be here.');
  };
  window.heRemoveWarmthPlan=function(planId){
    window.PLANS=(window.PLANS||[]).filter(p=>String(p.id)!==String(planId)); persist();
    renderFinish();
    if(typeof renderPeople==='function') renderPeople();
    if(typeof showToast==='function') showToast('Removed from this week.');
  };
  window.heCarryWarmthForward=function(){
    if(typeof showToast==='function') showToast('This week has care built in.');
    // Closing returns the user to the screen the Gathering was entered from.
    if(typeof closeHearthEvening==='function') closeHearthEvening();
  };

  const oldSet=window.heSetHearthEveningStage;
  if(typeof oldSet==='function'){
    window.heSetHearthEveningStage=function(stage){ const result=oldSet.apply(this,arguments); setTimeout(apply,40); return result; };
  }
  const oldOpen=window.openHearthEvening;
  if(typeof oldOpen==='function'){
    window.openHearthEvening=function(stage){ const result=oldOpen.apply(this,arguments); setTimeout(apply,60); return result; };
  }
  const oldFinish=window.finishHearthEvening;
  if(typeof oldFinish==='function'){
    window.finishHearthEvening=function(){ const result=oldFinish.apply(this,arguments); setTimeout(renderFinish,70); return result; };
  }
  window.addEventListener('DOMContentLoaded',()=>setTimeout(apply,120));
  setTimeout(apply,150);
})();

/* ===== source: <script id="hearth-change-24-gathering-rename-refine-script"> (originally line 5698) ===== */

(function(){
  const q=(sel,root=document)=>root.querySelector(sel);
  /* This used to begin by walking every element in the document, rewriting any text node
     still saying "Hearth Evening" — and it ran again on every click anywhere in the app.
     The rename is finished: no source string says "Hearth Evening" any more, so the walk
     found nothing and the click listener paid for it on every tap. What remains is
     targeted at the two places this pass actually adjusts, and runs on the renders that
     produce them. */
  function refineGathering(){
    const legend=q('#hearthEveningLegend');
    if(legend){
      const progress=window.hearthGatheringProgress?.read?.();
      const kicker=q('.he-legend-kicker',legend);
      const title=q('.he-legend-title',legend);
      const sub=q('.he-legend-sub',legend);
      const cta=q('.he-legend-cta',legend);
      if(kicker){
        const raw=(kicker.textContent||'').replace(/Hearth Gathering/i,'').trim();
        kicker.textContent=progress?'IN PROGRESS':'Hearth Gathering';
        if(!progress&&raw) kicker.setAttribute('aria-label',`Hearth Gathering ${raw}`);
      }
      if(title){
        const raw=(typeof window.hearthEveningDistanceLabel==='function' ? window.hearthEveningDistanceLabel() : '').replace(/Hearth Gathering\s*/i,'').trim();
        title.textContent=raw ? `Weekly gathering · ${raw.toLowerCase()}` : 'Weekly gathering';
      }
      if(progress&&sub){
        sub.textContent='Continue where you left off.';
      }else if(sub && /tending promise|Look back|care built/i.test(sub.textContent||'')){
        const stats = (typeof window.hearthEveningStats==='function') ? window.hearthEveningStats() : null;
        const planned = stats && Number(stats.planned||0);
        sub.textContent = planned ? `${planned} small promise${planned===1?' is':'s are'} warming the week.` : 'Look back, gather warmth, and choose what to carry forward.';
      }
      if(cta) cta.textContent=`${progress?'Continue':'Open'} Hearth Gathering →`;
    }

    const arrive=q('#talesEvening[data-stage="arrive"]');
    if(arrive){
      const kicker=q('.he-kicker',arrive);
      const btn=q('.he-stage-btn',arrive);
      if(kicker) kicker.textContent='Hearth Gathering';
      if(btn && /look back|Start Hearth/i.test(btn.textContent||'')) btn.textContent='Start Hearth Gathering';
    }
  }

  const wrap=(name)=>{
    const old=window[name];
    if(typeof old!=='function' || old.__gatheringWrapped) return;
    const fn=function(){
      const r=old.apply(this,arguments);
      setTimeout(refineGathering,0);
      setTimeout(refineGathering,90);
      return r;
    };
    fn.__gatheringWrapped=true;
    window[name]=fn;
  };
  function boot(){
    /* The legend and the arrive stage are the only things refined here, so these are the
       renders that can change them. renderHearthEveningLegend is the single writer of the
       legend, which is what the old document-wide click listener was really waiting for. */
    ['renderHearthEveningLegend','openHearthEvening','renderHearthEvening','heSetHearthEveningStage'].forEach(wrap);
    refineGathering();
    setTimeout(refineGathering,120);
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
})();

/* ===== source: <script id="hearth-change-25-gather-what-mattered-script"> (originally line 5776) ===== */

(function(){
  const q=(sel,root=document)=>root.querySelector(sel);
  const qa=(sel,root=document)=>Array.from(root.querySelectorAll(sel));
  const safe=(fn,fallback)=>{try{return fn()}catch(e){return fallback}};
  function weekStats(){
    const weekAgo=Date.now()-7*86400000;
    return {
      memories:safe(()=>collectMemoryItems().filter(x=>(x.ts||0)>=weekAgo).length,0),
      candidates:safe(()=>hearthPriorityCandidates().length,0)
    };
  }
  function plural(n,one,many){return Number(n)===1?one:many;}
  function softenGatheringArrive(){
    const arrive=q('#talesEvening[data-stage="arrive"]');
    if(!arrive) return;
    const title=q('.wrapped-hero-title',arrive);
    const sub=q('.wrapped-hero-sub',arrive);
    const btn=q('.he-stage-btn',arrive);
    const note=q('.he-stage-note',arrive);
    if(title) title.textContent='Take a breath. Your week is gathered.';
    if(sub) sub.textContent='Look back at what happened, then choose who and what to tend next.';
    if(btn) btn.textContent='Begin the Gathering';
    if(note) note.textContent='';
    const stats=q('.wrapped-stats',arrive);
    if(stats && !q('.he-arrive-summary',arrive)){
      const s=weekStats();
      const summary=document.createElement('div');
      summary.className='he-arrive-summary ui';
      const memoryText=`${s.memories} ${plural(s.memories,'moment','moments')} worth remembering`;
      const candidateText=`${s.candidates} small ${plural(s.candidates,'way','ways')} to tend the week ahead`;
      summary.innerHTML=`Hearth noticed <b>${memoryText}</b> and <b>${candidateText}</b>.`;
      stats.insertAdjacentElement('afterend',summary);
    }
  }
  function softenLegend(){
    const legend=q('#hearthEveningLegend');
    if(!legend) return;
    const title=q('.he-legend-title',legend);
    const sub=q('.he-legend-sub',legend);
    if(title && /Weekly ritual/i.test(title.textContent||'')) title.textContent='Gather what mattered';
    if(sub && /Look back|small promise|warming the week/i.test(sub.textContent||'')){
      const planned=safe(()=>activePlans().length,0);
      sub.textContent = planned ? `${planned} small ${plural(planned,'promise is','promises are')} warming the week.` : 'Look back, gather warmth, and choose what to carry forward.';
    }
  }
  function apply(){softenGatheringArrive(); softenLegend();}
  function wrap(name){
    const old=window[name];
    if(typeof old!=='function' || old.__gwmWrapped) return;
    const fn=function(){
      const r=old.apply(this,arguments);
      setTimeout(apply,0); setTimeout(apply,80); setTimeout(apply,180);
      return r;
    };
    fn.__gwmWrapped=true;
    window[name]=fn;
  }
  function boot(){
    ['openHearthEvening','renderHearthEvening','heSetHearthEveningStage','renderTales','renderTalesLibrary'].forEach(wrap);
    apply(); setTimeout(apply,100); setTimeout(apply,300);
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
  document.addEventListener('click',()=>setTimeout(apply,80),true);
})();

/* ===== source: <script id="hearth-change-26-fullscreen-reward-script"> (originally line 5845) ===== */

(function(){
  const q=(sel,root=document)=>root.querySelector(sel);
  const safe=(fn,fallback)=>{try{return fn()}catch(e){return fallback}};
  function personForPlan(pl){ return safe(()=>PEOPLE.find(p=>String(p.id)===String(pl.personId)), null); }
  function titleForPlan(pl){
    if(pl && pl.groupActivity) return pl.groupName || safe(()=>CATEGORIES[pl.groupKey], 'your people') || 'your people';
    const p=personForPlan(pl);
    return p ? p.name.split(' ')[0] : 'Someone';
  }
  function whenForPlan(pl){ return safe(()=>planDisplayWhen(pl), pl?.when || 'soon'); }
  function escape(v){ return (typeof escapeHtml==='function') ? escapeHtml(v) : String(v||'').replace(/[&<>"]/g, m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m])); }
  function active(){ return safe(()=>activePlans().sort((a,b)=>planSortValue(a)-planSortValue(b)), []); }
  function buildMiniPlans(plans){
    if(!plans.length) return '';
    return `<div class="he-reward-week"><div class="he-reward-week-title">This Week's Warmth</div>${plans.slice(0,4).map(pl=>`<div class="he-reward-mini"><b>${escape(titleForPlan(pl))}</b><span>${escape(whenForPlan(pl))}</span></div>`).join('')}${plans.length>4?`<div class="he-reward-mini"><b>${plans.length-4} more small ${plans.length-4===1?'promise':'promises'}</b><span>kept warm</span></div>`:''}</div>`;
  }
  function refineReward(){
    const eve=q('#talesEvening[data-stage="reward"]');
    if(!eve) return;
    const reward=q('.he-reward',eve);
    if(!reward || reward.dataset.fullReward==='1') return;
    const plans=active();
    const names=plans.map(titleForPlan).filter(Boolean).slice(0,3);
    reward.dataset.fullReward='1';
    reward.innerHTML=`
      <div class="he-reward-mark" aria-hidden="true"></div>
      <div class="he-reward-kicker">Care carried forward</div>
      <div class="he-reward-title">${plans.length?'You made room for love this week.':'A quiet week is a fine answer.'}</div>
      <div class="he-reward-copy">${plans.length
        ? `That matters. You chose small, specific ways to show up${names.length?` — especially for <b>${escape(names.join(', '))}</b>`:''}. Hearth will keep them close in Tending, so your promises do not have to live only in your head.`
        : `Nothing was chosen, and nothing is owed. Everyone you passed on stays exactly where they were, and Hearth will bring a few of them forward again when you have room.`}</div>
      ${buildMiniPlans(plans)}
      <div class="he-reward-actions">
        <button class="he-reward-primary" onclick="heCarryForwardToTending()">Carry it into Tending</button>
        <button class="he-reward-secondary" onclick="heSetHearthEveningStage('forward')">Make a change</button>
      </div>`;
  }
  function wrap(name){
    const old=window[name];
    if(typeof old!=='function' || old.__fullRewardWrapped) return;
    const fn=function(){
      const r=old.apply(this,arguments);
      setTimeout(refineReward,0); setTimeout(refineReward,90); setTimeout(refineReward,220);
      return r;
    };
    fn.__fullRewardWrapped=true;
    window[name]=fn;
  }
  function boot(){
    ['heSetHearthEveningStage','finishHearthEvening','renderHearthEvening','openHearthEvening'].forEach(wrap);
    refineReward();
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
  document.addEventListener('click',()=>setTimeout(refineReward,80),true);
})();

/* ===== source: <script id="hearth-change-27-affirmation-popup-script"> (originally line 5903) ===== */

(function(){
  const q=(sel,root=document)=>root.querySelector(sel);
  function escape(v){ return (typeof escapeHtml==='function') ? escapeHtml(v) : String(v||'').replace(/[&<>"]/g, m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m])); }
  function safe(fn,fallback){ try{return fn()}catch(e){return fallback} }
  function activeCount(){ return safe(()=>activePlans().length, 0); }
  function closeAffirmation(){
    const overlay=q('#heCarryOverlay');
    if(!overlay) return;
    overlay.classList.add('closing');
    overlay.classList.remove('show');
    setTimeout(()=>{ overlay.remove(); document.body.classList.remove('he-carrying-to-tending'); }, 1120);
  }
  window.heCloseCarryAffirmation=closeAffirmation;
  window.heCarryForwardToTending=function(){
    let overlay=q('#heCarryOverlay');
    if(overlay) overlay.remove();
    /* A Gathering where nothing was chosen used to close on "You made room for love this
       week… Hearth will keep them warm" — praise for an act that did not happen, and a
       "them" with no one behind it. Passing on everyone is a healthy answer, so this says
       so plainly instead of congratulating the user for it. Keeping the warm line
       truthful is also what keeps it worth anything on the weeks it is earned. */
    const count=activeCount();
    const title=count
      ? `You made room for love this week.`
      : `A quiet week is a fine answer.`;
    const countLine=count
      ? `${count} small ${count===1?'promise is':'promises are'} now waiting in Tending. Hearth will keep them warm until the moment feels right.`
      : `Nothing is owed, and no one has been forgotten. Your people are still here whenever you have room.`;
    overlay=document.createElement('div');
    overlay.id='heCarryOverlay';
    overlay.className='he-carry-overlay';
    overlay.setAttribute('role','dialog');
    overlay.setAttribute('aria-modal','true');
    overlay.setAttribute('aria-label','Care carried forward');
    overlay.innerHTML=`
      <div class="he-carry-card">
        <button class="he-carry-close" type="button" aria-label="Close affirmation" onclick="heCloseCarryAffirmation()">&times;</button>
        <div class="he-carry-title">${escape(title)}</div>
        <div class="he-carry-sub">${escape(countLine)}</div>
        <div class="he-carry-note">Carried into Tending</div>
      </div>`;
    document.body.appendChild(overlay);
    document.body.classList.add('he-carrying-to-tending');
    requestAnimationFrame(()=>overlay.classList.add('show'));
    // While the affirmation is still visible, quietly close the Gathering behind it.
    // Closing returns the user to the screen they entered from.
    setTimeout(()=>{
      try{ if(typeof closeHearthEvening==='function') closeHearthEvening(); }catch(e){}
    }, 1250);
  };
})();

/* ===== source: <script id="hearth-change-28-affirmation-popup-fix-script"> (originally line 5951) ===== */

(function(){
  function q(sel,root){return (root||document).querySelector(sel);}
  function safe(fn,fallback){try{return fn();}catch(e){return fallback;}}
  function esc(v){return (typeof escapeHtml==='function')?escapeHtml(v):String(v||'').replace(/[&<>\"]/g,function(m){return {'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[m]||m;});}
  function countPlans(){return safe(function(){return activePlans().length;},0);}
  // Closing the Gathering returns the user to the screen they entered it from.
  function moveBehindPopupToTending(){
    try{
      if(typeof completeHearthEvening==='function') completeHearthEvening();
      else if(typeof closeHearthEvening==='function') closeHearthEvening();
    }catch(e){}
  }
  function showCarryAffirmation(){
    var existing=q('#heCarryOverlay');
    if(existing) existing.remove();
    /* This is the affirmation that actually ships — it replaces the earlier
       heCarryForwardToTending below its definition — so the truthful empty-week wording
       has to live here too. A Gathering where nothing was chosen was being met with
       "You made room for love this week" and a "them" with no one behind it. Passing is
       a healthy answer, and praise that is handed out for it is worth nothing on the
       weeks it is earned. */
    var count=countPlans();
    var title=count ? 'You made room for love this week.' : 'A quiet week is a fine answer.';
    var countLine=count
      ? (count + ' small ' + (count===1?'promise is':'promises are') + ' now waiting in Tending. Hearth will keep them warm until the moment feels right.')
      : 'Nothing is owed, and no one has been forgotten. Your people are still here whenever you have room.';
    var overlay=document.createElement('div');
    overlay.id='heCarryOverlay';
    overlay.className='he-carry-overlay';
    overlay.setAttribute('role','dialog');
    overlay.setAttribute('aria-modal','true');
    overlay.setAttribute('aria-label','Care carried forward');
    overlay.innerHTML='\
      <div class="he-carry-card">\
        <button class="he-carry-close" type="button" aria-label="Close affirmation" onclick="heCloseCarryAffirmation()">&times;</button>\
        <div class="he-carry-title">'+esc(title)+'</div>\
        <div class="he-carry-sub">'+esc(countLine)+'</div>\
        <div class="he-carry-note">Carried into Tending</div>\
      </div>';
    document.body.appendChild(overlay);
    document.body.classList.add('he-carrying-to-tending');
    requestAnimationFrame(function(){ overlay.classList.add('show'); });
    setTimeout(moveBehindPopupToTending, 1350);
  }
  function closeCarryAffirmation(){
    var overlay=q('#heCarryOverlay');
    if(!overlay) return;
    overlay.classList.add('closing');
    overlay.classList.remove('show');
    setTimeout(function(){
      if(overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      document.body.classList.remove('he-carrying-to-tending');
    }, 1250);
  }
  window.heCarryForwardToTending=showCarryAffirmation;
  window.heCarryWarmthForward=showCarryAffirmation;
  window.heCloseCarryAffirmation=closeCarryAffirmation;

  // If an older Finish renderer still produces the old button, make that path use the popup too.
  function polishFinishButtons(){
    document.querySelectorAll('button').forEach(function(btn){
      var label=(btn.textContent||'').trim().toLowerCase();
      var on=(btn.getAttribute('onclick')||'');
      if(on.indexOf('heCarryWarmthForward')>-1 || label==='carry it forward'){
        btn.textContent='Carry it into Tending';
        btn.setAttribute('onclick','heCarryForwardToTending()');
      }
    });
  }
  var oldSet=window.heSetHearthEveningStage;
  if(typeof oldSet==='function'){
    window.heSetHearthEveningStage=function(){
      var result=oldSet.apply(this,arguments);
      setTimeout(polishFinishButtons,60);
      return result;
    };
  }
  var oldOpen=window.openHearthEvening;
  if(typeof oldOpen==='function'){
    window.openHearthEvening=function(){
      var result=oldOpen.apply(this,arguments);
      setTimeout(polishFinishButtons,80);
      return result;
    };
  }
  document.addEventListener('DOMContentLoaded',function(){setTimeout(polishFinishButtons,120);});
})();

/* ===== source: <script id="hearth-mvp-gentle-reminders-script"> (originally line 6038) ===== */

(function(){
  const STORAGE_KEY='hearth_gentle_reminders_v1';
  const defaultSettings={enabled:true,promise:true,followup:true,gathering:true};

  function loadSettings(){
    try{return Object.assign({},defaultSettings,JSON.parse(localStorage.getItem(STORAGE_KEY)||'{}'));}
    catch(e){return Object.assign({},defaultSettings);}
  }
  function saveSettings(settings){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(settings));}catch(e){}}
  function setToggle(id,on){
    const el=document.getElementById(id);
    if(el){ el.classList.toggle('on',!!on); el.setAttribute('aria-checked',on?'true':'false'); }
  }
  function peopleList(){return window.PEOPLE || (typeof PEOPLE!=='undefined'?PEOPLE:[]);}
  function plansList(){return window.PLANS || (typeof PLANS!=='undefined'?PLANS:[]);}
  function commitmentsList(){return window.COMMITMENTS || (typeof COMMITMENTS!=='undefined'?COMMITMENTS:[]);}
  function personForId(id){return peopleList().find(p=>String(p.id)===String(id));}
  function firstName(name){return (name||'them').split(' ')[0];}

  /* Where a reminder can actually arrive.

     Asking `Notification` alone was asking the one platform that never answers: it is a web
     API, absent from the iOS WKWebView Hearth ships in, so on a phone this always read as
     "no system notifications here" no matter what iOS had been told. The native channel
     answers for the device, the web API still answers in a browser, and `inapp` is the
     honest third state — nowhere for a reminder to go except a Hearth that is already open. */
  function deliveryState(){
    const channel=window.hearthNotificationChannel;
    if(channel&&channel.present()) return channel.state();
    if(!notifSupported()) return 'inapp';
    if(Notification.permission==='granted') return 'granted';
    if(Notification.permission==='denied') return 'blocked';
    return 'unasked';
  }
  function askForDelivery(){
    const channel=window.hearthNotificationChannel;
    if(channel&&channel.present()) return channel.request();
    return window.requestGentleNotificationPermission();
  }

  window.renderGentleToggles=function(){
    const settings=loadSettings();
    /* The switch is the user's own answer, and nothing else.

       It used to show the *effective* state — the preference AND the system permission — so
       a denial from iOS pinned it off and swallowed every tap after that. The one control on
       the screen that could not be moved, and no way to tell a Hearth that had been switched
       off from one that had been refused. Whether a reminder can leave the device is a real
       and separate fact; it belongs in the line underneath, where there is room to say it. */
    setToggle('gentleToggleAll',settings.enabled);
    const row=document.getElementById('gentleToggleAll')?.closest('.prow');
    const sub=row&&row.querySelector('.prow-sub');
    if(sub){
      const delivery=deliveryState();
      sub.textContent = !settings.enabled
        ? 'Off. Nothing here will interrupt you.'
        : delivery==='blocked'
          ? 'Notifications are turned off for Hearth in iOS Settings. These will still appear while Hearth is open.'
          : delivery==='unasked'
            ? 'Hearth hasn’t been allowed to send these yet, so they only appear while it’s open.'
            : delivery==='inapp'
              ? 'These appear while Hearth is open on this device.'
              : 'Hearth nudges you only for intentions you chose — promises, follow-ups, and your weekly gathering.';
    }
    setToggle('gentleTogglePromise',settings.promise);
    setToggle('gentleToggleFollowup',settings.followup);
    setToggle('gentleToggleGathering',settings.gathering);
  };

  window.toggleGentleReminder=function(key){
    const settings=loadSettings();
    /* The tap always lands.

       This used to return early whenever the preference was on and the system had not been
       asked yet: the first tap asked for permission and changed nothing, and if the answer
       was no, every tap after that appeared to do nothing at all — a switch that had quietly
       stopped being a switch. The preference is recorded first, always. Permission is the
       separate question, and it is only worth asking when someone is switching these on. */
    settings[key]=!settings[key];
    saveSettings(settings);
    window.renderGentleToggles();
    const asking = key==='enabled' && settings.enabled && deliveryState()!=='granted';
    if(asking){
      Promise.resolve(askForDelivery()).then(()=>window.renderGentleToggles());
    } else if(typeof showToast==='function'){
      showToast(settings[key]?'Gentle reminder turned on.':'Gentle reminder turned off.');
    }
    window.scheduleGentleNotifications&&window.scheduleGentleNotifications();
  };

  /* A soft time bucket whose hour has already gone by used to be handed back unchanged —
     so a plan written down at three in the afternoon was "due" the moment it was saved,
     and Hearth announced the thing the user had just finished telling it. A passed slot
     waits a couple of hours instead; if that lands at night, `outOfQuietHours` below
     moves it to a kinder one. */
  function notImmediately(ts){ return Math.max(ts, Date.now()+2*60*60*1000); }
  function planDueTime(pl){
    if(pl.remindAt) return pl.remindAt;
    if(pl.planKind==='reach_out_intention' && typeof pl.whenTimestamp==='number'){
      return Math.max(Date.now()+60000,pl.whenTimestamp);
    }
    if(pl.state==='confirmed' && typeof pl.whenTimestamp==='number'){
      return Math.max(Date.now()+60000,pl.whenTimestamp-2*60*60*1000);
    }
    const set=(offset,h)=>{const x=new Date(); x.setDate(x.getDate()+offset); x.setHours(h,0,0,0); return x.getTime();};
    const w=pl.when||'Today';
    if(w==='Tonight') return notImmediately(set(0,18));
    if(w==='Tomorrow') return set(1,10);
    if(w==='This weekend') { const day=new Date().getDay(); return set((6-day+7)%7 || 1,10); }
    if(w==='Next week') return set(7,10);
    return notImmediately(set(0,10));
  }
  /* When a follow-up comes due. `dueAt` is the real answer when there is one — a promise
     that carries "tomorrow" from the sentence it arrived in should come due tomorrow, not
     a fixed day after it was said. `remindAt` stays ahead of the fallback for records
     written before commitments had a due date. */
  function followupDueTime(c){ return c.dueAt || c.remindAt || ((c.made||Date.now()) + 24*60*60*1000); }
  /* Roughly halfway between the yes and the next Gathering, at an hour with room in it —
     late enough that the week has settled, early enough that acting on it is still easy.

     Pinned to the moment the yes was said, not re-derived from "now". The old version
     measured the midpoint of whatever was *left* of the week on every rebuild, so the
     target slid forward each time it was approached and the guard below it pushed the
     time another day out at exactly the moment it came due. Stepped minute by minute
     over a fortnight it produced zero deliveries: the one unprompted nudge in the
     product could not fire. Being absolute also keeps the delivered-once key stable. */
  function midWeekTime(keptAt){
    const said=Number.isFinite(keptAt)?keptAt:Date.now();
    const at=new Date(said+3.5*86400000);
    at.setHours(18,30,0,0);
    return at.getTime();
  }

  /* ── How often Hearth is allowed to speak ────────────────────────────────────────
     Every reminder below is something the user asked for, and all of them together were
     still uncapped, unspaced, and awake at any hour: a week where you say yes to five
     people and make plans for them could produce eleven, several able to land in the
     same minute. Capacity is finite, so being asked for attention has to feel finite
     too. Three rules, applied in that order — nothing at night, nothing on top of
     anything else, and never more than a handful in a week. Nothing is lost by being
     dropped here; it is all still in the app, waiting to be looked at rather than
     announced. */
  const QUIET_START_HOUR=21;
  const QUIET_END_HOUR=8;
  const MIN_GAP_MS=45*60*1000;
  const WEEKLY_LIMIT=7;
  /* Two things keep their hour because the user chose it themselves: a plan they put in
     their calendar, and the evening they set aside for the Gathering. A reminder that
     arrives after the thing it is about is not a reminder, and quiet hours are Hearth's
     idea of a late night, not the user's. Everything else is arranged around these. */
  const UNMOVABLE=new Set(['confirmed_plan','gathering']);
  // When two want the same moment, the one about something already agreed goes first.
  /* `attention` sits above the bookkeeping follow-up because it is only ever built from
     something actually due, actually unanswered, or the day actually ending — see
     js/domain/attention.js, which decides that and nothing here does. */
  const SPEAKING_ORDER=['gathering','confirmed_plan','attention','followup','promise','on_your_mind'];

  function outOfQuietHours(ts){
    const at=new Date(ts);
    const hour=at.getHours();
    if(hour>=QUIET_END_HOUR && hour<QUIET_START_HOUR) return ts;
    if(hour>=QUIET_START_HOUR) at.setDate(at.getDate()+1);
    at.setHours(QUIET_END_HOUR,30,0,0);
    return at.getTime();
  }
  function paceQueue(items){
    const paced=items.slice().sort((a,b)=>(a.scheduledFor||0)-(b.scheduledFor||0));
    let previous=null;
    paced.forEach(item=>{
      if(!UNMOVABLE.has(item.type)){
        item.scheduledFor=outOfQuietHours(item.scheduledFor||Date.now());
        if(previous!==null && item.scheduledFor<previous+MIN_GAP_MS){
          item.scheduledFor=outOfQuietHours(previous+MIN_GAP_MS);
        }
      }
      previous=Math.max(previous===null?0:previous,item.scheduledFor||0);
    });
    return paced.sort((a,b)=>(a.scheduledFor||0)-(b.scheduledFor||0));
  }
  /* The limit governs the week ahead only. Anything already due has either been said or
     is waiting to be said on the user's return, and counting those against the allowance
     would silence the week to pay for a week that has already happened. */
  function withinWeeklyLimit(items){
    const now=Date.now();
    const horizon=now+7*86400000;
    const ahead=item=>{const at=item.scheduledFor||0; return at>now && at<=horizon;};
    const soon=items.filter(ahead);
    if(soon.length<=WEEKLY_LIMIT) return items;
    const rank=item=>{const i=SPEAKING_ORDER.indexOf(item.type); return i<0?SPEAKING_ORDER.length:i;};
    const kept=new Set(soon.slice()
      .sort((a,b)=>rank(a)-rank(b) || (a.scheduledFor||0)-(b.scheduledFor||0))
      .slice(0,WEEKLY_LIMIT)
      .map(item=>item.id));
    return items.filter(item=>!ahead(item) || kept.has(item.id));
  }
  function notificationTitleBody(item){
    if(item.type==='confirmed_plan'){
      return {title:`Time with ${firstName(item.personName)} is coming up`, body:item.whenLabel||'Open Hearth when you want the plan details.'};
    }
    if(item.type==='promise'){
      const p=personForId(item.personId);
      return {title:`A small moment for ${firstName(p&&p.name)} today?`, body:item.action||'Reach out when it feels right.'};
    }
    if(item.type==='followup') return {title:`How did it go with ${firstName(item.personName)}?`, body:'Open Tending when you’re ready to reflect.'};
    return {title:'Ready to tend the week?', body:'Choose who you want to show up for.'};
  }

  /* What Hearth would be willing to say out loud, derived from canonical state rather than
     assembled here as strings. `js/domain/attention.js` decides which items may leave the
     app at all, which is a narrower set than the one Tending shows; this function only
     carries them into the queue that already applies quiet hours, pacing and the weekly cap.
     Two restraints in series, and the one upstream is the stricter. */
  function attentionNotifications(){
    const attention=typeof window.hearthAttention==='function'?window.hearthAttention():null;
    if(!attention) return [];
    try{
      return attention.notifications().map(item=>({
        id:'attention_'+item.id, type:'attention', attentionId:item.attentionId,
        relatedId:item.attentionId, personId:item.personId??null,
        scheduledFor:item.scheduledFor, title:item.title, body:item.body,
        route:item.route, status:'scheduled'
      }));
    }catch(e){ return []; }
  }

  window.buildGentleNotificationQueue=function(){
    const settings=loadSettings();
    if(!settings.enabled) return [];
    const q=[];
    const spoken=attentionNotifications();
    /* Which commitments the canonical layer is already speaking for. The generic follow-up
       below has sent one reminder per open commitment since long before that layer existed;
       leaving both in would be the same promise said twice on the same morning. */
    const spokenCommitments=new Set(spoken
      .map(item=>String(item.attentionId||''))
      .filter(id=>id.startsWith('commitment:'))
      .map(id=>id.slice('commitment:'.length)));
    if(settings.promise){
      (typeof activePlans==='function'?activePlans():plansList().filter(pl=>!pl.done)).forEach(pl=>{
        const p=personForId(pl.personId); if(!p || p.archived) return;
        if(pl.planKind==='proposal_draft' || ['awaiting_response','elapsed_unconfirmed','reflection_pending','waiting_for_reply'].includes(pl.state)) return;
        if(pl.state==='confirmed'){
          if(typeof pl.whenTimestamp!=='number' || pl.whenTimestamp<=Date.now()) return;
          const nb=notificationTitleBody({type:'confirmed_plan',personName:p.name,whenLabel:pl.whenLabel});
          q.push({id:'confirmed_plan_'+pl.id,type:'confirmed_plan',relatedId:pl.id,personId:p.id,scheduledFor:planDueTime(pl),title:nb.title,body:nb.body,status:'scheduled'});
          return;
        }
        const nb=notificationTitleBody({type:'promise',personId:p.id,action:pl.what});
        q.push({id:'promise_'+pl.id,type:'promise',relatedId:pl.id,personId:p.id,scheduledFor:planDueTime(pl),title:nb.title,body:nb.body,status:'scheduled'});
      });
    }
    if(settings.followup){
      commitmentsList().filter(c=>c.status==='open').forEach(c=>{
        const p=personForId(c.personId); if(!p || p.archived) return;
        if(spokenCommitments.has(String(c.id))) return;
        const nb=notificationTitleBody({type:'followup',personName:c.personName});
        q.push({id:'followup_'+c.id,type:'followup',relatedId:c.id,personId:c.personId,scheduledFor:followupDueTime(c),title:nb.title,body:nb.body,status:'scheduled'});
      });
    }
    if(settings.gathering){
      let next=Date.now()+7*86400000;
      try{ if(typeof nextHearthEveningDate==='function') next=nextHearthEveningDate().getTime(); }catch(e){}
      const nb=notificationTitleBody({type:'gathering'});
      q.push({id:'gathering_next',type:'gathering',scheduledFor:next,title:nb.title,body:nb.body,status:'scheduled'});
    }
    /* Someone the user said yes to at the Gathering but never made a plan for. This is
       the user's own stated intention coming back to them, which is why it is allowed at
       all — Hearth does not invent these. One reminder each, mid-week, and it disappears
       when the week's yes expires whether or not anything was planned. Nothing is owed. */
    if(settings.promise){
      const kept=(window.HE_SWIPE_KEPT instanceof Set)?[...window.HE_SWIPE_KEPT]:[];
      const plannedIds=new Set((typeof activePlans==='function'?activePlans():plansList().filter(pl=>!pl.done))
        .flatMap(pl=>[pl.personId, pl.centeredPersonId, ...(Array.isArray(pl.personIds)?pl.personIds:[])])
        .filter(Boolean).map(String));
      kept.forEach(id=>{
        if(plannedIds.has(String(id))) return;
        const p=personForId(id); if(!p || p.archived) return;
        const keptAt=typeof window.hearthSwipeKeptAt==='function' ? window.hearthSwipeKeptAt(id) : null;
        q.push({
          id:'on_your_mind_'+id, type:'on_your_mind', personId:p.id,
          scheduledFor:midWeekTime(keptAt),
          title:`${firstName(p.name)} is still on your mind`,
          body:'No plan needed — a message is plenty, and letting it wait is fine too.',
          status:'scheduled'
        });
      });
    }
    return withinWeeklyLimit(paceQueue(q.concat(spoken)));
  };

  window.scheduleGentleNotifications=function(){
    const q=window.buildGentleNotificationQueue();
    try{localStorage.setItem('hearth_gentle_notification_queue_v1',JSON.stringify(q));}catch(e){}
    return q;
  };

  /* ---- Real delivery engine ------------------------------------------- */
  const DELIVERED_KEY='hearth_gentle_delivered_v1';
  function loadDelivered(){ try{return JSON.parse(localStorage.getItem(DELIVERED_KEY)||'{}');}catch(e){return {};} }
  function saveDelivered(map){
    // prune entries older than 14 days so the map never grows unbounded
    const cutoff=Date.now()-14*86400000;
    Object.keys(map).forEach(k=>{ if(map[k]<cutoff) delete map[k]; });
    try{localStorage.setItem(DELIVERED_KEY,JSON.stringify(map));}catch(e){}
  }
  function notifSupported(){ return typeof window.Notification==='function' && typeof Notification.requestPermission==='function'; }
  function notifGranted(){ return notifSupported() && Notification.permission==='granted'; }

  window.requestGentleNotificationPermission=function(){
    if(!notifSupported()){
      if(typeof showToast==='function') showToast('This device shows reminders while Hearth is open. System notifications arrive with the App Store version.');
      return Promise.resolve('unsupported');
    }
    if(Notification.permission==='granted') return Promise.resolve('granted');
    if(Notification.permission==='denied'){
      if(typeof showToast==='function') showToast('Notifications are blocked in your browser settings. Reminders will appear while Hearth is open.');
      return Promise.resolve('denied');
    }
    return Notification.requestPermission().then(res=>{
      if(res==='granted' && typeof showToast==='function') showToast('Hearth will nudge you gently.');
      if(res!=='granted' && typeof showToast==='function') showToast('No problem — reminders will appear while Hearth is open.');
      deliverDueReminders();
      return res;
    }).catch(()=> 'denied');
  };

  function alreadyVisibleOnTending(item){
    // The Tending hero card already shows this exact plan — a toast repeating it is noise, not news.
    if(item.type!=='promise' && item.type!=='confirmed_plan') return false;
    const onTending=document.getElementById('screen-home')?.style.display!=='none';
    if(!onTending || typeof tendingOpenPlans!=='function') return false;
    const hero=tendingOpenPlans().sort((a,b)=>planSortValue(a)-planSortValue(b))[0];
    return Boolean(hero) && String(hero.id)===String(item.relatedId);
  }
  function deliverOne(item){
    // Foreground: a toast keeps the moment gentle. Background/hidden: system notification if allowed.
    const hidden=document.visibilityState==='hidden';
    if(hidden && notifGranted()){
      try{
        const n=new Notification(item.title,{body:item.body||'',tag:item.id,icon:document.querySelector('link[rel="apple-touch-icon"]')?.href});
        n.onclick=function(){ try{window.focus();}catch(e){} window.handleNotificationOpen&&window.handleNotificationOpen(item); n.close(); };
        return true;
      }catch(e){ /* iOS Safari lacks the Notification constructor — fall through to toast */ }
    }
    if(!hidden && alreadyVisibleOnTending(item)) return true; // counts as delivered — no need to repeat it
    if(!hidden && typeof showToast==='function'){ showToast('<b>'+item.title+'</b><br>'+(item.body||'')); return true; }
    return false; // hidden + no permission: leave it queued; it will surface on return
  }

  /* When the device schedules these itself, iOS has already shown anything that came due
     while Hearth was away — repeating it as a toast on return is the same reminder twice.
     Anything that comes due while Hearth is open is still ours to say, because iOS holds
     its own banner back for a foreground app. This is the line between the two. */
  let foregroundSince=Date.now();
  function nativeAlreadyDelivered(item){
    return !!window.__hearthNativeRemindersActive && item.scheduledFor<foregroundSince;
  }

  /* Recorded where the decision to speak was made, not only in the delivery map beside it.

     The map here is keyed by id and scheduled time, which is right for a queue that rebuilds
     every minute but says nothing about whether the underlying thing changed. The canonical
     layer keys its own ledger by what the item *is*, so a promise moved to next Thursday
     becomes a question worth asking again while an untouched one stays answered. */
  function noteSpoken(item){
    if(!item || item.type!=='attention' || !item.attentionId) return;
    const attention=typeof window.hearthAttention==='function'?window.hearthAttention():null;
    try{ attention&&attention.markNotified(item.attentionId); }catch(e){}
  }

  function deliverDueReminders(){
    const q=window.buildGentleNotificationQueue();
    const delivered=loadDelivered();
    const now=Date.now();
    let changed=false;
    q.forEach(item=>{
      if(!item.scheduledFor || item.scheduledFor>now) return;
      const key=item.id+'@'+item.scheduledFor;
      if(delivered[key]) return;
      // Recorded, not shown: iOS said it, so Hearth does not say it again later either.
      if(nativeAlreadyDelivered(item)){ delivered[key]=now; changed=true; noteSpoken(item); return; }
      if(deliverOne(item)){ delivered[key]=now; changed=true; noteSpoken(item); }
    });
    if(changed) saveDelivered(delivered);
  }
  window.deliverDueReminders=deliverDueReminders;

  let deliveryTimer=null;
  function startDeliveryLoop(){
    if(deliveryTimer) clearInterval(deliveryTimer);
    deliveryTimer=setInterval(deliverDueReminders, 60000);
    deliverDueReminders();
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState!=='visible') return;
    foregroundSince=Date.now();   // everything older than this moment elapsed while Hearth was away
    deliverDueReminders();
  });
  /* --------------------------------------------------------------------- */

  window.handleNotificationOpen=function(payload){
    if(!payload||!payload.type) return;
    /* The Gathering opens over Tending and gives Tending back when it closes.

       It used to be sent through Tales first, from the years when the Gathering was a
       section of Tales. It has presented over whatever screen it was entered from for some
       time now, so all that route still did was decide the user would be standing in the
       memory library when they finished — a place they had not asked for and had no reason
       to be. */
    if(payload.type==='gathering'){
      if(typeof go==='function') go('home');
      setTimeout(()=>{ if(typeof openHearthEvening==='function') openHearthEvening('forward'); },80);
      return;
    }
    /* "Still on your mind" opens the way to act on it, not a screen about it. Show Up is
       the whole point of the nudge, so tapping it arrives there rather than somewhere the
       user has to go looking. */
    if(payload.type==='on_your_mind' && payload.personId!=null){
      if(typeof go==='function') go('circle');
      setTimeout(()=>{ if(typeof window.openShowUpSheet==='function') window.openShowUpSheet(payload.personId); },120);
      return;
    }
    /* Something Hearth raised on its own arrives where it can be answered: the Journal
       invitation opens the sheet it is inviting the user into, and everything else lands on
       Tending, where the row it came from is waiting with its actions. */
    if(payload.type==='attention'){
      /* The Journal lives in Tales, so the invitation to write in it arrives there with the
         Journal section already selected — and then opens the sheet it is inviting the user
         into. Cancelling the sheet leaves them in the Journal rather than on Tending
         wondering where the invitation went. */
      if(payload.route==='journal'){
        if(typeof go==='function') go('tales');
        if(typeof window.setTalesTab==='function') window.setTalesTab('journal');
        setTimeout(()=>{ if(typeof window.openJournalEntry==='function') window.openJournalEntry(); },120);
        return;
      }
      if(typeof go==='function') go('home');
      setTimeout(()=>{ if(typeof window.renderPeople==='function') window.renderPeople(); },80);
      return;
    }
    /* Promise & follow-up reminders land on Tending, where the open intention is waiting
       as a gentle question. The fire is a place to speak, not a place to be sent. */
    if(typeof go==='function') go('home');
    if(payload.personId!=null){
      setTimeout(()=>{ if(typeof window.renderFollowUp==='function') window.renderFollowUp(payload.personId); },120);
    }
  };

  document.addEventListener('DOMContentLoaded',()=>{window.renderGentleToggles(); window.scheduleGentleNotifications(); startDeliveryLoop();});
  window.renderGentleToggles();
  window.scheduleGentleNotifications();
  startDeliveryLoop();
})();

/* ===== source: <script id="hearth-tales-ownership-js"> (originally line 6232) ===== */

(function(){
  function safe(fn,fallback){try{return fn();}catch(e){return fallback;}}
  function people(){return window.PEOPLE || (typeof PEOPLE!=='undefined'?PEOPLE:[]) || [];}
  function stories(){return window.STORIES || (typeof STORIES!=='undefined'?STORIES:[]) || [];}
  function events(){return window.EVENTS || (typeof EVENTS!=='undefined'?EVENTS:[]) || [];}
  function plans(){return window.PLANS || (typeof PLANS!=='undefined'?PLANS:[]) || [];}
  function commitments(){return window.COMMITMENTS || (typeof COMMITMENTS!=='undefined'?COMMITMENTS:[]) || [];}
  function h(s){return (typeof escapeHtml==='function')?escapeHtml(s):String(s||'').replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function short(s,n){return (typeof shortText==='function')?shortText(s,n):String(s||'').slice(0,n||112);}
  function mems(p){return (typeof personMemories==='function')?personMemories(p):(((p&&p.memories)||[]).sort((a,b)=>(b.ts||0)-(a.ts||0)));}
  function dateLabel(ts){return (typeof memoryDateLabel==='function')?memoryDateLabel(ts):(ts?new Date(ts).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'Saved memory');}
  function cats(){return window.CATEGORIES || (typeof CATEGORIES!=='undefined'?CATEGORIES:{}) || {};}
  function catColor(p){return (typeof catColors==='function')?catColors(p):{solid:'var(--ember)',soft:'var(--ember-soft)',light:'var(--tint-8)',c1:'var(--ember)'};}
  function initialsOf(name){return (typeof initials==='function')?initials(name):String(name||'?').trim().split(/\s+/).map(x=>x[0]).join('').slice(0,2).toUpperCase();}
  function avBg(p,cc){return (typeof avatarBG==='function')?avatarBG(p,cc):(p&&p.photo?`background:url('${p.photo}') center/cover`:`background:linear-gradient(135deg,${cc.solid},${cc.soft})`);}
  function avInner(p){return (typeof avatarInner==='function')?avatarInner(p):((p&&p.photo)?'':initialsOf(p&&p.name));}
  function getPerson(id){return people().find(p=>String(p.id)===String(id));}
  function collectItems(){
    if(typeof collectMemoryItems==='function') return collectMemoryItems();
    const items=[]; people().forEach(p=>mems(p).forEach(m=>items.push({kind:'person-memory',p,m,ts:m.ts||0,text:m.text||'You showed up.'})));
    stories().forEach(s=>items.push({kind:'hearth-story',ts:s.ts||Date.now(),text:s.text||'A story told to Hearth.'}));
    return items.sort((a,b)=>(b.ts||0)-(a.ts||0));
  }
  function ensureSheet(){
    if(!document.getElementById('talesMemoryBookSheet')){
      document.body.insertAdjacentHTML('beforeend',`<div class="sheet" id="talesMemoryBookSheet"><div class="grab"></div><div id="talesMemoryBookContent"></div></div>`);
    }
    if(!document.getElementById('memoryDetailSheet')){
      document.body.insertAdjacentHTML('beforeend',`<div class="sheet" id="memoryDetailSheet"><div class="grab"></div><div id="memoryDetailContent"></div></div>`);
    }
  }
  function showSheet(id){
    ensureSheet();
    const overlay=document.getElementById('overlay'); if(overlay) overlay.classList.add('show');
    const el=document.getElementById(id); if(el) el.classList.add('show');
  }
  function closeTalesSheets(){
    ['talesMemoryBookSheet','memoryDetailSheet'].forEach(id=>{const el=document.getElementById(id); if(el) el.classList.remove('show');});
  }
  const oldClose=window.closeSheet;
  window.closeSheet=function(){ if(typeof oldClose==='function') oldClose.apply(this,arguments); closeTalesSheets(); };

  function firstName(p){return String((p&&p.name)||'Someone').split(' ')[0];}
  function relevantFollowups(p){return commitments().filter(c=>String(c.personId)===String(p.id)&&c.status==='open');}
  function relevantPlans(p){return plans().filter(pl=>!pl.done && String(pl.personId)===String(p.id));}

  window.openMemoryBook=function(id){
    ensureSheet();
    const p=getPerson(id); if(!p) return;
    const cc=catColor(p); const personMems=mems(p); const followups=relevantFollowups(p); const active=relevantPlans(p);
    const details=[...(p.details||[])]; if(p.dates&&p.dates.length) details.unshift(...p.dates.map(d=>`${d.occ}: ${typeof formatDate==='function'?formatDate(d.when):d.when}`));
    const latest=personMems[0];
    const body=document.getElementById('talesMemoryBookContent');
    body.innerHTML=`
      <div class="tmb-cover" style="--cat:${cc.solid};--pc:${cc.solid}">
        <div class="tmb-head">
          <div class="avatar sm" style="${avBg(p,cc)}">${avInner(p)}</div>
          <div><div class="tmb-name">${h(firstName(p))}'s Memory Book</div><div class="tmb-meta">${h(p.meta||'Someone who matters')} · ${personMems.length} saved moment${personMems.length===1?'':'s'}</div></div>
        </div>
        <div class="tmb-quote">${latest?`“${h(short(latest.text,132))}”`:'The first saved moment will begin this book.'}</div>
        <div class="tmb-actions">
          <button class="tmb-btn primary" onclick="openTalesAddMemory(${JSON.stringify(String(p.id)).replace(/"/g,'&quot;')})">Add memory</button>
          <button class="tmb-btn" onclick="openPerson(${JSON.stringify(String(p.id)).replace(/"/g,'&quot;')})">Open profile</button>
        </div>
      </div>
      <div class="tmb-section">
        <div class="tmb-section-title">Threads connected to this book</div>
        ${(active.length||followups.length)?[...active.map(pl=>`<div class="tmb-entry" onclick="go('home')"><div class="tmb-entry-top"><span class="tmb-dot"></span><span>Promise · ${h(planDisplayWhen(pl))}</span></div><div class="tmb-entry-body">${h(pl.what||'Show up')}</div></div>`),...followups.map(c=>`<div class="tmb-entry" onclick="go('home')"><div class="tmb-entry-top"><span class="tmb-dot"></span><span>Follow-up · ${h(c.remindAt?dateLabel(c.remindAt):'open')}</span></div><div class="tmb-entry-body">${h(c.text||'Follow up')}</div></div>`)].join(''):`<div class="tmb-empty">No open promises or follow-ups are attached to this book right now. This shelf can stay quiet until there is something worth remembering.</div>`}
      </div>
      <div class="tmb-section">
        <div class="tmb-section-title">Saved memories</div>
        ${personMems.length?personMems.map(m=>`<div class="tmb-entry" onclick="openMemoryDetail({memoryId:${JSON.stringify(String(m.id)).replace(/"/g,'&quot;')}})"><div class="tmb-entry-top"><span class="tmb-dot"></span><span>${h(dateLabel(m.ts))}${m.scope==='group'?' · Group Memory':''}</span></div><div class="tmb-entry-body">${h(m.text||'You showed up.')}</div>${m.scope==='group'?`<div class="tmb-entry-attach">Private in your Hearth. Not shared with attendees.</div>`:(m.attachedTo||[]).length?`<div class="tmb-entry-attach">Also in ${(m.attachedTo||[]).map(h).join(', ')}</div>`:''}</div>`).join(''):`<div class="tmb-empty">No saved memories yet. Tell Hearth what happened, and anything you choose to keep will live here.</div>`}
      </div>
      <div class="tmb-section">
        <div class="tmb-section-title">Little things remembered</div>
        ${details.length?`<div class="tmb-fact-row">${details.slice(0,8).map(d=>`<span class="tmb-fact">${h(d)}</span>`).join('')}</div>`:`<div class="tmb-empty">Stable details will live here after you add them in My Folks or approve them from Hearth later.</div>`}
      </div>`;
    showSheet('talesMemoryBookSheet');
  };

  window.openMemoryBookFromProfile=function(id){
    if(id==null) return;
    safe(()=>window.closeSheet&&window.closeSheet());
    safe(()=>window.go&&window.go('tales'));
    setTimeout(()=>window.openMemoryBook(id),80);
  };

  window.openMemoryDetail=function(ref){
    ensureSheet();
    let item=null, p=null, m=null;
    if(typeof ref==='string') ref={id:ref};
    if(ref && (ref.memoryId!=null||ref.id!=null)){m=window.HearthMemories?.find(ref.memoryId??ref.id);p=m&&m.personIds?.length===1?getPerson(m.personIds[0]):null;item={p,m,ts:m&&m.ts,text:m&&m.text};}
    else if(ref && ref.personId!=null){ p=getPerson(ref.personId); m=mems(p)[Number(ref.memoryIndex)||0]; item={p,m,ts:m&&m.ts,text:m&&m.text}; }
    else if(ref && ref.storyIndex!=null){ const s=stories()[Number(ref.storyIndex)||0]; item={story:s,ts:s&&s.ts,text:s&&s.text}; }
    if(!item || (!item.m && !item.story)) return;
    const associatedNames=(item.m?.participantSnapshot||[]).map(snapshot=>snapshot.name).filter(Boolean);
    const peopleLine=item.m?.scope==='group'?`Group Memory · ${associatedNames.join(', ')||'private association'}`:item.p?`Saved in ${firstName(item.p)}'s Memory Book`:'Saved from Hearth';
    const source=(item.m&&item.m.source)||'Hearth';
    const content=document.getElementById('memoryDetailContent');
    content.innerHTML=`<div class="sheet-name" style="margin-bottom:4px">Saved memory</div>
      <div class="sheet-meta ui">${h(dateLabel(item.ts))} · ${h(peopleLine)}</div>
      <div class="memory-detail-body">${h(item.text||'A moment kept warm.')}</div>
      <div class="memory-detail-meta"><b>${item.m?.scope==='group'?'Group Memory':'Connected memory'}</b><br>This association is private in your Hearth and is not shared with anyone connected to it.</div>
      <div class="tmb-actions"><button class="tmb-btn primary" onclick="${item.p?`openMemoryBook(${JSON.stringify(String(item.p.id)).replace(/"/g,'&quot;')})`:`go('tales')`}">Back to book</button>${item.p?`<button class="tmb-btn" onclick="openPerson(${JSON.stringify(String(item.p.id)).replace(/"/g,'&quot;')})">Open profile</button>`:''}</div>`;
    showSheet('memoryDetailSheet');
  };


  window.openTalesAddMemory=function(personId){
    safe(()=>window.closeSheet&&window.closeSheet());
    if(!personId){
      // No specific person — open the typed surface directly. "Add memory" is a
      // request to write something down, not an instruction to find the fire.
      setTimeout(function(){ if(typeof openHearthReview==='function') openHearthReview('day', null); },160);
      return;
    }
    setTimeout(function(){
      if(typeof openHearthReview==='function') openHearthReview('person', (getPerson(personId)||{}).name);
      const rest=document.getElementById('fsRest'); if(rest) rest.textContent='Write what you want to keep. It can land in Tales after you approve it.';
      const ta=document.getElementById('fsText'); if(ta){ta.placeholder=`One sentence about ${firstName(getPerson(personId))}…`;}
    },160);
  };

  function renderTalesLibraryOwned(q){
    q=(q||document.getElementById('talesSearch')?.value||'').toLowerCase().trim();
    const hero=document.getElementById('talesHero');
    const bookList=document.getElementById('talesBookList');
    const storyList=document.getElementById('storyList');
    const circleBooks=document.getElementById('talesCircleBooks');
    const chapters=document.getElementById('talesChapters');
    const allItems=collectItems();
    const latest=allItems.find(x=>x.p) || null;
    if(hero){
      if(latest && latest.p){ const p=latest.p, m=latest.m, cc=catColor(p), count=mems(p).length; const photo=m&&m.photo?`<img src="${m.photo}" alt="Memory photo">`:(p.photo?`<img src="${p.photo}" alt="${h(p.name)}">`:`<div class="tales-photo-fallback" style="--pc:${cc.solid}">A moment kept warm</div>`);
        /* The last thing the user kept, in their own words.

           This card used to announce that somebody's "Memory Book is glowing" over three
           chips reading "Memory archive", "N saved moments" and "opens in Tales" — a
           sentence Hearth cannot know is true, above the names of its own storage and its
           own navigation. Tales is meant to be reflective, and the most reflective thing
           on this screen is the memory itself, so that is what the card is now: the line
           they wrote, whose it is, and when. */
        hero.innerHTML=`<div class="tales-feature-card" onclick="openMemoryBook(${JSON.stringify(String(p.id)).replace(/"/g,'&quot;')})"><div class="tales-feature-grid"><div class="tales-photo-card">${photo}</div><div class="tales-feature-copy"><div class="tales-kicker">The last thing you kept</div><div class="tales-feature-quote">“${h(short((m&&m.text)||'You showed up.',120))}”</div><div class="tales-feature-body">${h(p.name)}${m&&m.ts?` · ${h(dateLabel(m.ts))}`:''}</div><div class="tales-feature-cta">Open ${h(firstName(p))}’s memories →</div></div></div></div>`;
      } else { hero.innerHTML=`<div class="tales-feature-card" onclick="openTalesAddMemory()"><div class="tales-feature-grid"><div class="tales-photo-card"><div class="tales-photo-fallback" style="--pc:var(--ember)">A moment kept warm</div></div><div class="tales-feature-copy"><div class="tales-kicker">Nothing kept here yet</div><div class="tales-feature-quote">The first one can be small.</div><div class="tales-feature-body">A line about something you don’t want to lose is enough to begin.</div><div class="tales-feature-cta">Add memory →</div></div></div></div>`; }
    }
    if(bookList){
      const ps=people().filter(p=>{ if(!q) return true; const hay=[p.name,p.meta,p.why,cats()[p.cat],...(p.details||[]),...mems(p).map(m=>m.text)].join(' ').toLowerCase(); return hay.includes(q); });
      const bookCard=function(p){ const cc=catColor(p), pm=mems(p), l=pm[0]; const rawDays=safe(()=>daysSinceContact(p),null); const days=Number.isFinite(rawDays)?Math.floor(rawDays):null; /* "1 saved moment · nothing here yet" was the line this produced for a book with a
           memory in it and no recorded contact — the second half appearing to contradict the
           first. With nothing to say about recency it now says nothing. */
        const contactLine=Number.isFinite(days)?softRecencyPhrase(days):''; const meta=`${pm.length} saved moment${pm.length===1?'':'s'}${contactLine?` · ${contactLine}`:''}`; return `<div class="tales-book ${Number.isFinite(days)&&days<=3?'recent':''}" style="--cat:${cc.solid};--cat-soft:${cc.soft};--cat-light:${cc.light}" onclick="openMemoryBook(${JSON.stringify(String(p.id)).replace(/"/g,'&quot;')})"><div class="tales-book-head"><div class="avatar sm" style="${avBg(p,cc)}">${avInner(p)}</div><div><div class="tales-book-name">${h(p.name)}</div><div class="tales-book-meta">${h(meta)}</div></div></div><div class="tales-book-snippet">${l?'Latest: “'+h(short(l.text,92))+'”':'No memories yet. The first saved moment will begin this book.'}</div></div>`; };
      if(!ps.length) bookList.innerHTML=q
        ? `<div class="tales-empty">No books match that search. Try a name, memory, or chapter.</div>`
        : `<div class="tales-empty">Memory Books begin with the people you choose to keep close.<div style="margin-top:14px"><button class="btn primary" onclick="go('circle');setTimeout(()=>openAddPerson(),80)">Add someone</button></div></div>`;
      else { const order=[...Object.keys(cats()),'_other']; bookList.innerHTML=order.map(key=>{ const group=ps.filter(p=>key==='_other'?(!p.cat||!cats()[p.cat]):p.cat===key); if(!group.length) return ''; const label=key==='_other'?'Other people':cats()[key]; const cc=(window.CAT_COLORS&&window.CAT_COLORS[key])||(typeof CAT_COLORS!=='undefined'&&CAT_COLORS[key])||{solid:'var(--ember)',soft:'var(--ember-soft)',light:'var(--tint-8)'}; return `<div class="tales-book-section" style="--cat:${cc.solid};--cat-soft:${cc.soft};--cat-light:${cc.light}"><div class="tales-book-section-head"><span class="tales-book-section-dot"></span><span class="tales-book-section-title">${h(label)}</span><span class="tales-book-section-count">${group.length}</span></div>${group.map(bookCard).join('')}</div>`; }).join(''); }
    }
    if(storyList){
      const filtered=allItems.filter(it=>{ if(!q) return true; const pt=it.p?`${it.p.name} ${it.p.meta} ${cats()[it.p.cat]||''}`:''; return `${pt} ${it.text}`.toLowerCase().includes(q); }).slice(0,12);
      storyList.innerHTML=filtered.length?filtered.map(it=>{const names=(it.m?.participantSnapshot||[]).map(p=>p.name?.split(' ')[0]).filter(Boolean);const location=it.m?.scope==='group'?'Group Memory · private in your Hearth':it.p?`Saved in ${firstName(it.p)}'s Memory Book`:'A private weekly memory';return `<div class="tales-memory" onclick="openMemoryDetail({memoryId:${JSON.stringify(String(it.m.id)).replace(/"/g,'&quot;')}})"><div class="tm-top"><span class="tm-dot"></span><span>${h(names.join(', ')||'Hearth')} · ${h(dateLabel(it.ts))}</span></div><div class="tm-body">${h(short(it.text,150))}</div><div class="tm-attach">${h(location)}</div></div>`;}).join(''):`<div class="tales-empty">Nothing has been kept here yet. Tell Hearth about a moment you do not want to lose.<div style="margin-top:14px"><button class="btn primary" onclick="openTalesAddMemory()">Tell Hearth</button></div></div>`;
    }
    if(circleBooks){
      const groupMemories=(window.HearthMemories?.all()||[]).filter(memory=>memory.scope==='group');
      circleBooks.innerHTML=groupMemories.length?groupMemories.map(memory=>{const names=(memory.participantSnapshot||[]).map(p=>p.name?.split(' ')[0]).filter(Boolean);return `<div class="circle-book" onclick="openMemoryDetail({memoryId:${JSON.stringify(String(memory.id)).replace(/"/g,'&quot;')}})"><div class="circle-title"><span>Group Memory</span><span class="tales-pill">${h(dateLabel(memory.ts))}</span></div><div class="circle-sub">${h(short(memory.text,150))}</div><div class="circle-people">${names.map(name=>`<span class="mini-chip">${h(name)}</span>`).join('')}</div><div class="tm-attach">Private in your Hearth. Not shared with attendees.</div></div>`;}).join(''):`<div class="tales-empty">Memories from time spent together gather here — kept once, privately, and never shared with the people in them.</div>`;
    }
    if(chapters){
      const associated=(window.HearthMemories?.all()||[]).filter(memory=>(memory.personIds||[]).length>1);
      chapters.innerHTML=associated.length?associated.map(memory=>`<div class="chapter-card" onclick="openMemoryDetail({memoryId:${JSON.stringify(String(memory.id)).replace(/"/g,'&quot;')}})"><div class="chapter-title"><span>Group Memory</span><span>→</span></div><div class="chapter-sub">${h(short(memory.text,150))} · Private in your Hearth, not shared with attendees.</div></div>`).join(''):`<div class="tales-empty">When something you keep belongs to more than one person, it gathers here. It stays private in your Hearth — nothing is shared with anyone in it.</div>`;
    }
    if(typeof renderTalesJournal==='function') renderTalesJournal(q);
    if(typeof syncTalesTabs==='function') syncTalesTabs();
  }

  window.renderTalesLibrary=renderTalesLibraryOwned;

  function normalizePersonProfile(){
    const sheet=document.getElementById('sheet'); if(!sheet) return;
    /* Scoped to the memory section, for the same reason the button below it is.

       `#personPlanHistory` is inserted immediately before `.history-nest` and reuses these
       three class names for its own head, so an unscoped query found the Plans section
       first: the list of plans was retitled "Your book together", described as "the last
       few things you kept", and the memory section underneath was left showing the static
       fallback copy that was only ever meant for a sheet nobody had opened yet. */
    const nest=sheet.querySelector('.history-nest'); if(!nest) return;
    const kicker=nest.querySelector('.history-kicker'); if(kicker){kicker.textContent='From Tales'; kicker.classList.add('profile-mode');}
    const title=nest.querySelector('.history-title'); if(title){title.textContent='Your book together'; title.classList.add('profile-mode-title');}
    const sub=nest.querySelector('.history-sub'); if(sub){sub.textContent='The last few things you kept. Everything is in Tales.';}
    /* Scoped to the Recent threads header. An unscoped `.mb-add` also matched the
       Cover's Edit button — the only way into a person's profile — and relabelled it,
       leaving no route to fix a name, a category, or a saved detail. */
    const add=nest.querySelector('.history-head .mb-add'); if(add){add.textContent='Open full book'; add.onclick=function(e){e.preventDefault(); if(typeof openPersonId!=='undefined' && openPersonId!=null) window.openMemoryBookFromProfile(openPersonId);};}
  }
  const oldOpenPerson=window.openPerson;
  if(typeof oldOpenPerson==='function'){
    window.openPerson=function(id){ const r=oldOpenPerson.apply(this,arguments); setTimeout(normalizePersonProfile,0); return r; };
  }
  document.addEventListener('DOMContentLoaded',function(){ ensureSheet(); setTimeout(function(){safe(()=>window.renderTalesLibrary&&window.renderTalesLibrary());},120); });
  const oldGo=window.go;
  if(typeof oldGo==='function'){
    window.go=function(screen){ const r=oldGo.apply(this,arguments); if(screen==='tales') setTimeout(function(){ safe(()=>window.renderTalesLibrary&&window.renderTalesLibrary()); },0); return r; };
  }
})();

/* ===== source: <script unnamed block, originally at line 6430> (originally line 6430) ===== */

/*
  One quiet synchronization layer for Hearth's shared relationship state.
  It does not own UI, copy, navigation, or styling. Existing functions remain
  the source of truth; this layer only broadcasts completed mutations and
  refreshes the views that derive from them.
*/
(function(){
  'use strict';
  if(window.HearthStateSync) return;

  const listeners = new Map();
  const pendingViews = new Set();
  let refreshFrame = 0;
  let ready = document.readyState !== 'loading';

  function safe(fn){ try{ return fn(); }catch(err){ console.warn('[Hearth sync]', err); } }

  const HearthEvent = Object.freeze({
    PERSON_ADDED:'person:added',
    PROMISE_COMPLETED:'promise:completed',
    MEMORY_SAVED:'memory:saved',
    STORY_SAVED:'story:saved',
    FOLLOWUP_CREATED:'followup:created',
    FOLLOWUP_COMPLETED:'followup:completed',
    FOLLOWUP_RELEASED:'followup:released',
    STATE_PEOPLE:'state:people',
    STATE_PLANS:'state:plans',
    STATE_RELATIONSHIP:'state:relationship',
    STATE_GATHERING:'state:gathering'
  });

  function eventDetail(detail){
    const raw = detail && typeof detail==='object' ? detail : {};
    return {
      source: raw.source || 'app',
      personId: raw.personId ?? raw.person?.id ?? null,
      entityId: raw.entityId ?? raw.planId ?? raw.memoryId ?? raw.commitmentId ?? null,
      ...raw
    };
  }

  const events = {
    on(type, handler){
      if(typeof handler !== 'function') return function(){};
      if(!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
      return ()=>listeners.get(type)?.delete(handler);
    },
    emit(type, detail={}){
      const event = {type, detail:eventDetail(detail), at:Date.now()};
      (listeners.get(type)||[]).forEach(handler=>safe(()=>handler(event)));
      (listeners.get('*')||[]).forEach(handler=>safe(()=>handler(event)));
      return event;
    }
  };

  function queueViews(...views){
    views.filter(Boolean).forEach(view=>pendingViews.add(view));
    if(!ready || refreshFrame) return;
    refreshFrame = requestAnimationFrame(flushViews);
  }

  function flushViews(){
    refreshFrame = 0;
    if(!ready || !pendingViews.size) return;
    const views = new Set(pendingViews);
    pendingViews.clear();

    // renderPeople owns the Tending + My Folks refresh and already keeps the
    // shared people count/context in sync. Avoid duplicating those render paths.
    if(views.has('people')) safe(()=>typeof window.renderPeople==='function' && window.renderPeople());
    if(views.has('hearth') && !views.has('people')) safe(()=>typeof window.renderHearth==='function' && window.renderHearth());
    if(views.has('tales')) safe(()=>typeof window.renderTalesLibrary==='function' && window.renderTalesLibrary());
    if(views.has('gathering')) safe(()=>typeof window.renderHearthEvening==='function' && window.renderHearthEvening());
    if(views.has('notifications')){
      safe(()=>typeof window.scheduleGentleNotifications==='function' && window.scheduleGentleNotifications());
      safe(()=>typeof window.buildGentleNotificationQueue==='function' && window.buildGentleNotificationQueue());
    }
  }

  function wrap(name, after){
    const original = window[name];
    if(typeof original !== 'function' || original.__hearthSynced) return;
    function synced(){
      const before = {
        people:(window.PEOPLE||[]).length,
        stories:(window.STORIES||[]).length,
        commitments:(window.COMMITMENTS||[]).length,
        plans:(window.PLANS||[]).length
      };
      const result = original.apply(this, arguments);
      safe(()=>after({name, args:Array.from(arguments), before, result}));
      return result;
    }
    synced.__hearthSynced = true;
    synced.__hearthOriginal = original;
    window[name] = synced;
  }

  // Persistence-level safety net. Any existing or future mutation that uses the
  // established save functions refreshes all of its dependent surfaces.
  wrap('save', ()=>{
    events.emit(HearthEvent.STATE_PEOPLE);
    queueViews('people','tales','notifications');
  });
  wrap('savePlans', ()=>{
    events.emit(HearthEvent.STATE_PLANS);
    queueViews('people','gathering','notifications');
  });
  wrap('saveExtras', ()=>{
    events.emit(HearthEvent.STATE_RELATIONSHIP);
    queueViews('people','hearth','tales','gathering','notifications');
  });
  wrap('saveHearthEvening', ()=>{
    events.emit(HearthEvent.STATE_GATHERING);
    queueViews('gathering','notifications');
  });

  // Semantic events prepare the architecture for AI without changing today's
  // flows. They provide one stable vocabulary for future native/iOS listeners.
  wrap('logCommitment', ctx=>events.emit(HearthEvent.FOLLOWUP_CREATED,{person:ctx.args[0]||null,text:ctx.args[1]||''}));
  wrap('addMemory', ctx=>events.emit(HearthEvent.MEMORY_SAVED,{personId:ctx.args[0],memory:ctx.args[1]||{}}));
  wrap('completePlan', ctx=>events.emit(HearthEvent.PROMISE_COMPLETED,{planId:ctx.args[0]}));
  wrap('intentionDone', ctx=>events.emit(HearthEvent.FOLLOWUP_COMPLETED,{commitmentId:ctx.args[0]}));
  wrap('intentionLetGo', ctx=>events.emit(HearthEvent.FOLLOWUP_RELEASED,{commitmentId:ctx.args[0]}));
  wrap('saveStory', ()=>events.emit(HearthEvent.STORY_SAVED));
  wrap('saveAddPerson', ctx=>events.emit(HearthEvent.PERSON_ADDED,{source:'manual',previousCount:ctx.before.people}));

  // Public, deliberately small API. Native code and the future AI layer can emit
  // the same events without knowing which individual screen needs refreshing.
  window.HearthEvent = HearthEvent;
  window.HearthEvents = events;
  window.emitRelationshipEvent = function(type, detail){ return events.emit(type, detail||{}); };
  window.HearthStateSync = {
    refresh(...views){ queueViews(...views); },
    flush:flushViews,
    events
  };

  // Event-to-view ownership matrix.
  events.on(HearthEvent.PERSON_ADDED, ()=>queueViews('people','tales','notifications'));
  events.on(HearthEvent.PROMISE_COMPLETED, ()=>queueViews('people','hearth','gathering','notifications'));
  events.on(HearthEvent.MEMORY_SAVED, ()=>queueViews('people','tales','hearth'));
  events.on(HearthEvent.STORY_SAVED, ()=>queueViews('hearth','tales','gathering'));
  events.on(HearthEvent.FOLLOWUP_CREATED, ()=>queueViews('people','hearth','gathering','notifications'));
  events.on(HearthEvent.FOLLOWUP_COMPLETED, ()=>queueViews('people','hearth','gathering','notifications'));
  events.on(HearthEvent.FOLLOWUP_RELEASED, ()=>queueViews('people','hearth','gathering','notifications'));

  document.addEventListener('DOMContentLoaded', function(){
    ready = true;
    queueViews('people','hearth','tales','gathering','notifications');
  }, {once:true});
})();

/* ===== source: <script id="hearth-transition-readiness-script"> (originally line 6590) ===== */

(function(){
  'use strict';
  if(window.HearthTransition) return;

  const SHEET_SELECTOR='.sheet.show, .crop-sheet.show';
  let presentationOrigin=null;
  let lastScreen=null;

  function activeElement(){
    const el=document.activeElement;
    return el && el!==document.body ? el : null;
  }
  function rememberOrigin(){
    const el=activeElement();
    if(el && !el.closest('.sheet,.crop-sheet')) presentationOrigin=el;
  }
  function dismissKeyboard(){
    const el=activeElement();
    if(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)){
      try{el.blur();}catch(e){}
    }
  }
  function focusPresented(el){
    if(!el) return;
    el.setAttribute('role','dialog');
    el.setAttribute('aria-modal','true');
    if(!el.hasAttribute('tabindex')) el.setAttribute('tabindex','-1');
    window.setTimeout(()=>{ try{el.focus({preventScroll:true});}catch(e){try{el.focus();}catch(_){}} }, 580);
  }
  function restoreOrigin(){
    const el=presentationOrigin;
    presentationOrigin=null;
    if(el && document.contains(el)){
      window.setTimeout(()=>{ try{el.focus({preventScroll:true});}catch(e){} }, 80);
    }
  }
  function syncPresentationState(){
    const open=!!document.querySelector(SHEET_SELECTOR+', .reach-prompt.show');
    document.body.classList.toggle('hearth-presentation-active',open);
  }
  function preparePresentation(el){
    rememberOrigin();
    dismissKeyboard();
    focusPresented(el);
    syncPresentationState();
  }
  function finishPresentation(){
    dismissKeyboard();
    window.setTimeout(()=>{
      syncPresentationState();
      if(!document.body.classList.contains('hearth-presentation-active')) restoreOrigin();
    },580);
  }

  window.HearthTransition={
    dismissKeyboard,
    rememberOrigin,
    preparePresentation,
    finishPresentation,
    syncPresentationState,
    get currentScreen(){return lastScreen;}
  };

  /* Tab navigation: keep each screen's scroll/state, but dismiss the software keyboard first. */
  if(typeof window.go==='function'){
    const originalGo=window.go;
    window.go=function(screen){
      dismissKeyboard();
      const previous=lastScreen;
      const result=originalGo.apply(this,arguments);
      lastScreen=screen;
      document.querySelectorAll('.screen').forEach(el=>{
        const selected=el.id==='screen-'+screen;
        el.setAttribute('aria-hidden',selected?'false':'true');
      });
      try{window.emitRelationshipEvent&&window.emitRelationshipEvent('navigation:changed',{source:'navigation',from:previous,to:screen});}catch(e){}
      return result;
    };
  }

  /* Existing bottom sheets: accessibility focus, keyboard dismissal, and focus restoration. */
  const sheetOpeners=['openPerson','openAddPerson','openEvent','openGroup','openMemory','openAddMemory','openAddDetail'];
  sheetOpeners.forEach(name=>{
    if(typeof window[name]!=='function') return;
    const original=window[name];
    window[name]=function(){
      rememberOrigin();
      const result=original.apply(this,arguments);
      const shown=[...document.querySelectorAll(SHEET_SELECTOR)].pop();
      if(shown) preparePresentation(shown);
      return result;
    };
  });
  if(typeof window.closeSheet==='function'){
    const originalCloseSheet=window.closeSheet;
    window.closeSheet=function(){
      dismissKeyboard();
      const result=originalCloseSheet.apply(this,arguments);
      finishPresentation();
      return result;
    };
  }

  /* Tales behaves like one native navigation destination, not stacked modal sheets. */
  const talesIds=['talesMemoryBookSheet','memoryDetailSheet'];
  function prepareTalesTarget(targetId){
    rememberOrigin();
    dismissKeyboard();
    talesIds.forEach(id=>{ if(id!==targetId){ const el=document.getElementById(id); if(el) el.classList.remove('show'); } });
    /* A Tales destination replaces the My Folks profile rather than sitting over it. */
    const profileSheet=document.getElementById('sheet');
    if(profileSheet) profileSheet.classList.remove('show');
  }
  [
    ['openMemoryBook','talesMemoryBookSheet'],
    ['openMemoryDetail','memoryDetailSheet']
  ].forEach(([name,targetId])=>{
    if(typeof window[name]!=='function') return;
    const original=window[name];
    window[name]=function(){
      prepareTalesTarget(targetId);
      const result=original.apply(this,arguments);
      preparePresentation(document.getElementById(targetId));
      return result;
    };
  });

  /* Hearth is a full-screen iOS-style presentation. It should not summon the keyboard automatically. */
  if(typeof window.openHearthReview==='function'){
    const originalOpenHearthReview=window.openHearthReview;
    window.openHearthReview=function(){
      rememberOrigin();
      dismissKeyboard();
      const result=originalOpenHearthReview.apply(this,arguments);
      preparePresentation(document.getElementById('hearthCapture'));
      return result;
    };
  }
  if(typeof window.closeHearthReview==='function'){
    const originalCloseHearthReview=window.closeHearthReview;
    window.closeHearthReview=function(){
      dismissKeyboard();
      const result=originalCloseHearthReview.apply(this,arguments);
      finishPresentation();
      return result;
    };
  }

  /* Escape is a web-prototype equivalent of an iOS dismiss gesture; it does not change app navigation. */
  document.addEventListener('keydown',function(event){
    if(event.key!=='Escape') return;
    if(document.getElementById('hearthCapture')?.classList.contains('show')){ event.preventDefault(); window.closeHearthReview&&window.closeHearthReview(); return; }
    if(document.querySelector(SHEET_SELECTOR)){ event.preventDefault(); window.closeSheet&&window.closeSheet(); return; }
    if(document.getElementById('hearthGatheringLayer')?.classList.contains('show')){ event.preventDefault(); window.closeHearthEvening&&window.closeHearthEvening(); return; }
    /* Settings is last in the chain deliberately: anything it opened on top of itself —
       the contacts sheet, About, the calendar review — has already answered above, so one
       Escape closes one layer rather than the whole presentation. */
    if(document.getElementById('hearthSettingsLayer')?.classList.contains('show')){ event.preventDefault(); window.closeHearthSettings&&window.closeHearthSettings(); }
  });

  const presentationObserver=new MutationObserver(syncPresentationState);
  window.addEventListener('DOMContentLoaded',function(){
    document.querySelectorAll('.sheet,.crop-sheet,.reach-prompt').forEach(el=>presentationObserver.observe(el,{attributes:true,attributeFilter:['class']}));
    const visible=[...document.querySelectorAll('.screen')].find(el=>el.style.display!=='none');
    lastScreen=visible?.id?.replace('screen-','')||'home';
    syncPresentationState();
  });
})();

/* ===== source: <script id="hearth-motion-audit-script"> (originally line 6781) ===== */

(function(){
  'use strict';
  if(window.HearthMotion) return;

  const media=window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const state={reduced:!!media?.matches};
  const listeners=new Set();

  function notify(){ listeners.forEach(fn=>{try{fn(state.reduced);}catch(e){}}); }
  function onMediaChange(event){ state.reduced=!!event.matches; notify(); }
  if(media){
    if(typeof media.addEventListener==='function') media.addEventListener('change',onMediaChange);
    else if(typeof media.addListener==='function') media.addListener(onMediaChange);
  }

  /* Web remains visually unchanged; native iOS can bridge this event to UIImpactFeedbackGenerator. */
  function feedback(kind,detail){
    const payload={kind:kind||'selection',detail:detail||{},at:Date.now()};
    document.dispatchEvent(new CustomEvent('hearth:native-feedback',{detail:payload}));
    return payload;
  }

  window.HearthMotion={
    get reduced(){return state.reduced;},
    duration(ms){return state.reduced?0:ms;},
    scrollBehavior(){return state.reduced?'auto':'smooth';},
    feedback,
    onPreferenceChange(fn){if(typeof fn==='function') listeners.add(fn);return()=>listeners.delete(fn);}
  };
  window.hearthScrollBehavior=()=>window.HearthMotion.scrollBehavior();

  /* Semantic feedback hooks only. They do not add web animation or sound. */
  const events=window.HearthEvents;
  const E=window.HearthEvent||{};
  if(events&&typeof events.on==='function'){
    if(E.PERSON_ADDED) events.on(E.PERSON_ADDED,e=>feedback('success',{event:e.type}));
    if(E.PROMISE_COMPLETED) events.on(E.PROMISE_COMPLETED,e=>feedback('success',{event:e.type}));
    if(E.MEMORY_SAVED) events.on(E.MEMORY_SAVED,e=>feedback('soft-success',{event:e.type}));
    if(E.FOLLOWUP_COMPLETED) events.on(E.FOLLOWUP_COMPLETED,e=>feedback('success',{event:e.type}));
  }
})();

/* ===== source: <script id="hearth-ai-backup-native-bridge"> (originally line 6826) ===== */

(function(){
  'use strict';

  /* ═══════════ 1. HEARTH AI SERVICE LAYER ═══════════
     Talks to YOUR proxy endpoint (Cloudflare Worker), never directly to Anthropic.
     The API key lives server-side only. If no endpoint is configured or the
     device is offline, every feature falls back to its non-AI behavior. */
  const AI_ENDPOINT_KEY='hearth_ai_endpoint_v1';

  window.hearthAI={
    endpoint(){ try{return localStorage.getItem(AI_ENDPOINT_KEY)||'';}catch(e){return '';} },
    configured(){ return !!this.endpoint(); },
    setEndpoint(url){
      try{ if(url) localStorage.setItem(AI_ENDPOINT_KEY,url); else localStorage.removeItem(AI_ENDPOINT_KEY); }catch(e){}
      renderAIStatus();
    },
    /* Generic ask: returns Promise<string|null>. Never throws — null means "use fallback". */
    ask(userText, opts){
      opts=opts||{};
      if(!this.configured() || !navigator.onLine) return Promise.resolve(null);
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(), opts.timeoutMs||12000);
      return fetch(this.endpoint(),{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        signal:controller.signal,
        body:JSON.stringify({
          system:opts.system||'',
          max_tokens:opts.maxTokens||300,
          messages:[{role:'user',content:userText}]
        })
      })
      .then(r=>r.ok?r.json():null)
      .then(d=>{
        if(!d||!d.content) return null;
        return d.content.map(c=>c.type==='text'?c.text:'').join('').trim()||null;
      })
      .catch(()=>null)
      .finally(()=>clearTimeout(timer));
    },
    /* Warm reflection on a saved story. */
    reflect(storyText, personName){
      const system='You are the voice of Hearth, a gentle app that helps people show up for the ones they love. Reply with ONE warm, specific sentence (max 25 words) reflecting on what the user shared'+(personName?' about '+personName:'')+', then ONE short follow-up question on a new line. Plain text only. No emoji, no quotation marks, no advice unless asked.';
      return this.ask(storyText,{system:system,maxTokens:120});
    }
  };

  /* What this row says has to match what `ask` actually sends. Both previous lines
     promised that memories stay on the device, which held only while this was switched
     off — the one state where the promise costs nothing to keep. Turned on, a reflection
     sends the memory text and the person's first name, so the row now says so. */
  function renderAIStatus(){
    const sub=document.getElementById('hearthAIStatus');
    const val=document.getElementById('hearthAIStatusVal');
    const on=window.hearthAI.configured();
    if(sub) sub.textContent = on
      ? 'On. A reflection sends what you wrote, and their first name, to the address you set.'
      : 'Optional. While this is off, nothing you write leaves your device.';
    if(val) val.textContent = on ? 'On' : 'Configure';
  }
  window.hearthConfigureAI=function(){
    const cur=window.hearthAI.endpoint();
    const url=prompt('Hearth can offer optional written reflections.\n\nWhen it is on, a reflection sends what you wrote, and the person’s first name, to the address below. Nothing else is sent.\n\nThis needs a web address set up by whoever configured Hearth for you. If you do not have one, you can leave this alone — Hearth works fully without it.', cur||'https://');
    if(url===null) return;
    const clean=url.trim();
    if(clean && !/^https:\/\/.+/.test(clean)){ showToast('That doesn\u2019t look like a valid https:// address.'); return; }
    window.hearthAI.setEndpoint(clean);
    showToast(clean ? 'Hearth intelligence connected.' : 'Hearth intelligence turned off.');
  };

  /* AI-powered reflection: wraps fsKeepPending. The static card shows instantly
     (offline-first); if AI is configured, the copy warms up a moment later. */
  const _keepBase=window.fsKeepPending;
  if(typeof _keepBase==='function'){
    window.fsKeepPending=function(){
      const pending=window.__hearthLastPending || null;
      const text=pending&&pending.text; const who=pending&&pending.personName;
      const quickCaptureLocalOnly=!!window.__hearthQuickCaptureLocalOnly;
      window.__hearthQuickCaptureLocalOnly=false;
      const result=_keepBase.apply(this,arguments);
      if(!quickCaptureLocalOnly && text && text.length>4 && window.hearthAI.configured()){
        window.hearthAI.reflect(text, who).then(r=>{
          if(!r) return;
          const card=document.querySelector('#fsReflect .fs-confirm-card.saved .fs-confirm-copy');
          if(card) card.textContent=r;
        });
      }
      return result;
    };
  }

  /* ═══════════ 2. BACKUP & RESTORE ═══════════ */
  /* What a backup carries, what the native mirror holds, and what a restore replaces.

     This list used to be written out by hand here and fell three passes behind the code:
     life context, occurrences, calendar links, the self model and the persona were all
     missing, so an exported Hearth held the user's people and nothing Hearth knew about
     them, and a WebView data purge destroyed the same stores permanently. It is now
     derived from HEARTH_STORAGE_INVENTORY, which declares a disposition for every key
     Hearth writes and is guarded by tests/storage-inventory.mjs. */
  const HEARTH_KEYS=(typeof HEARTH_BACKED_UP!=='undefined'?HEARTH_BACKED_UP:window.HEARTH_BACKED_UP||[]).slice();
  /* Stores keyed by person id. A restore must clear these even when the incoming file has
     nothing to put in their place — see replaceStoredSnapshot. */
  const HEARTH_PERSON_KEYS=(typeof HEARTH_PERSON_SCOPED_KEYS!=='undefined'?HEARTH_PERSON_SCOPED_KEYS:window.HEARTH_PERSON_SCOPED_KEYS||[]).slice();

  async function clearNativeMirrors(keys){
    const P=cap();
    const removals=P?.Preferences&&typeof P.Preferences.remove==='function'
      ? (keys||[]).map(key=>P.Preferences.remove({key:'mirror_'+key}))
      : [];
    if(P?.HearthQuickCapture&&typeof P.HearthQuickCapture.clearPending==='function')removals.push(P.HearthQuickCapture.clearPending());
    await Promise.all(removals);
  }
  async function writeNativeSnapshot(snapshot){
    const P=cap();
    if(!P||!P.Preferences||typeof P.Preferences.set!=='function')return;
    const entries=Object.entries(snapshot||{}).filter(([,value])=>value!==null);
    await Promise.all(entries.map(([key,value])=>P.Preferences.set({key:'mirror_'+key,value})));
  }
  /* Replacing this device's Hearth with the one in a file.

     The clear step is wider than the write step on purpose. It used to clear exactly the
     keys it was about to write, which left every store the backup did not carry standing —
     and until this pass that included occurrences, life context and calendar links. Since
     person ids are sequential integers, the person who came out of the file as #3 would
     inherit whatever the previous occupant of id 3 had said and done: their interactions,
     their notes, their plans. The user would have no way to know, because it would read
     exactly like Hearth remembering.

     So: every person-scoped store is cleared whether or not the file has a replacement for
     it. A restore that loses a store the file did not carry is honest. A restore that
     silently grafts one stranger's history onto another is not. */
  async function replaceStoredSnapshot(snapshot){
    const incoming=snapshot||{};
    const toClear=[...new Set([...HEARTH_KEYS, ...HEARTH_PERSON_KEYS])];
    await clearNativeMirrors(toClear);
    toClear.forEach(key=>localStorage.removeItem(key));
    Object.entries(incoming).forEach(([key,value])=>{
      if(value===null)return;
      localStorage.setItem(key,value);
      if(localStorage.getItem(key)!==value)throw new Error('Snapshot write could not be verified.');
    });
    await writeNativeSnapshot(incoming);
  }
  window.hearthClearNativeMirrors=clearNativeMirrors;

  function gatherBackup(){
    const out={_hearth_backup:1, exported:new Date().toISOString(), data:{}};
    HEARTH_KEYS.forEach(k=>{ try{ const v=localStorage.getItem(k); if(v!==null) out.data[k]=v; }catch(e){} });
    return out;
  }
  window.hearthExportBackup=function(){
    const backup=gatherBackup();
    const json=JSON.stringify(backup,null,1);
    const fname='hearth-backup-'+new Date().toISOString().slice(0,10)+'.json';
    const C=window.Capacitor;
    if(C && C.Plugins && C.Plugins.Filesystem && C.Plugins.Share){
      C.Plugins.Filesystem.writeFile({path:fname,data:json,directory:'CACHE',encoding:'utf8'})
        .then(res=>C.Plugins.Share.share({title:'Hearth backup',url:res.uri}))
        .then(()=>showToast('Backup ready \u2014 save it somewhere safe, like iCloud Files.'))
        .catch(()=>showToast('Couldn\u2019t create the backup file.'));
      return;
    }
    try{
      const blob=new Blob([json],{type:'application/json'});
      const a=document.createElement('a');
      a.href=URL.createObjectURL(blob); a.download=fname;
      document.body.appendChild(a); a.click();
      setTimeout(()=>{URL.revokeObjectURL(a.href); a.remove();},400);
      showToast('Backup downloaded \u2014 keep it somewhere safe.');
    }catch(e){ showToast('Couldn\u2019t create the backup file.'); }
  };
  window.hearthImportBackup=function(ev){
    const file=ev&&ev.target&&ev.target.files&&ev.target.files[0];
    if(!file) return;
    const reader=new FileReader();
    reader.onload=async()=>{
      try{
        const parsed=JSON.parse(reader.result);
        if(!parsed || parsed._hearth_backup!==1 || !parsed.data || typeof parsed.data!=='object' || Array.isArray(parsed.data)) throw new Error('bad');
        const incoming=Object.keys(parsed.data).filter(k=>HEARTH_KEYS.includes(k));
        if(!incoming.length || !Object.prototype.hasOwnProperty.call(parsed.data,'fireside_people') || incoming.some(k=>typeof parsed.data[k]!=='string')) throw new Error('bad');
        let importedPeople;
        try{importedPeople=JSON.parse(parsed.data.fireside_people);}catch(parseError){throw new Error('bad');}
        importedPeople=hearthNormalizePeople(importedPeople);
        if(!importedPeople) throw new Error('bad');
        let importedGroups=null;
        if(Object.prototype.hasOwnProperty.call(parsed.data,'hearth_groups_v1')){
          try{ importedGroups=hearthNormalizeGroupStore(JSON.parse(parsed.data.hearth_groups_v1),true); }
          catch(groupParseError){ throw new Error('bad'); }
          if(!importedGroups) throw new Error('bad');
          const importedPersonIds=new Set(importedPeople.map(person=>String(person.id)));
          const missingActivePerson=importedGroups.groups.some(group=>group.memberships.some(membership=>membership.removedAt===null&&!importedPersonIds.has(String(membership.personId))));
          if(missingActivePerson) throw new Error('bad');
        }
        if(!confirm('Restore this Hearth backup?\n\nIt replaces everything currently on this device with the backup from '+(parsed.exported||'').slice(0,10)+'.')) return;
        /* The rollback snapshot covers everything the restore will clear, not only what it
           will write — `replaceStoredSnapshot` now also clears person-scoped stores the
           incoming file may not carry, and a failed write must put those back too. */
        const affected=[...new Set([...HEARTH_KEYS, ...HEARTH_PERSON_KEYS])];
        const previous={};
        affected.forEach(k=>{previous[k]=localStorage.getItem(k);});
        const replacement={};
        HEARTH_KEYS.forEach(k=>{replacement[k]=Object.prototype.hasOwnProperty.call(parsed.data,k)?parsed.data[k]:null;});
        replacement.fireside_people=JSON.stringify(importedPeople);
        if(importedGroups) replacement.hearth_groups_v1=JSON.stringify(importedGroups);
        try{
          await replaceStoredSnapshot(replacement);
        }catch(writeError){
          await replaceStoredSnapshot(previous);
          throw writeError;
        }
        showToast('Backup restored. Reloading your Hearth\u2026');
        setTimeout(()=>location.reload(), 900);
      }catch(e){ showToast('That file doesn\u2019t look like a Hearth backup.'); }
      ev.target.value='';
    };
    reader.readAsText(file);
  };

  /* ═══════════ 3. CAPACITOR NATIVE BRIDGE ═══════════
     Everything below no-ops silently in a plain browser. */
  function cap(){ return window.Capacitor && window.Capacitor.Plugins ? window.Capacitor.Plugins : null; }

  /* 3a. Durable storage mirror: every hearthSafeSet also writes to native
     Preferences. On boot, if localStorage came up empty but a mirror exists
     (e.g. after an OS webview data purge), restore and reload once. */
  const _safeSetBase=window.hearthSafeSet;
  if(typeof _safeSetBase==='function'){
    window.hearthSafeSet=function(key,value){
      const ok=_safeSetBase(key,value);
      const skipNative=window.__hearthSkipNativeMirrorOnce===key;
      if(skipNative) delete window.__hearthSkipNativeMirrorOnce;
      const P=cap(); if(ok && !skipNative && P && P.Preferences){ P.Preferences.set({key:'mirror_'+key, value:value}).catch(()=>{}); }
      return ok;
    };
  }
  function mirrorCurrentLocalState(){
    const P=cap();if(!P||!P.Preferences)return;
    HEARTH_KEYS.forEach(key=>{const value=localStorage.getItem(key);if(value!==null)P.Preferences.set({key:'mirror_'+key,value}).catch(()=>{});});
  }
  function restoreFromMirrorIfNeeded(){
    const P=cap(); if(!P || !P.Preferences) return;
    let hasLocal=false;
    try{ hasLocal=!!localStorage.getItem('fireside_people') || !!localStorage.getItem('hearth_has_onboarded'); }catch(e){}
    // Backfill only after local user state proves this is not a WebView purge.
    // Otherwise an empty boot repository could overwrite the only good mirror
    // before Preferences is read.
    if(hasLocal){mirrorCurrentLocalState();return;}
    if(sessionStorage.getItem('hearth_mirror_restored')) return;
    Promise.all(HEARTH_KEYS.map(k=>P.Preferences.get({key:'mirror_'+k}).then(r=>({k,v:r.value})).catch(()=>({k,v:null}))))
      .then(pairs=>{
        const found=pairs.filter(p=>p.v!==null);
        if(!found.length){mirrorCurrentLocalState();return;}
        found.forEach(p=>{ try{localStorage.setItem(p.k,p.v);}catch(e){} });
        sessionStorage.setItem('hearth_mirror_restored','1');
        location.reload();
      });
  }

  /* 3b. Native local notifications: gentle reminders fire even when the app
     is closed — scheduled on-device, no push server needed. */

  /* What iOS has actually said about notifications, in a form the Settings rows can read.

     That answer used to live only inside the scheduling call below, so the settings row had
     no way to reach it and asked `Notification` instead — a *web* API that does not exist in
     the WKWebView Hearth ships in. On a phone it therefore never reported a denial, and the
     switch could sit on while iOS had notifications off and nothing could arrive, which is
     the one thing that row exists to prevent. */
  let nativeDisplay=null;
  function noteNativeDisplay(value){
    const raw=String(value||'').toLowerCase();
    nativeDisplay = raw==='granted' ? 'granted' : raw==='denied' ? 'blocked' : raw ? 'unasked' : null;
    window.renderGentleToggles&&window.renderGentleToggles();
    return nativeDisplay;
  }
  window.hearthNotificationChannel={
    // Whether a system channel exists here at all. A browser has none, and saying so is
    // different from saying the user turned reminders off.
    present(){ const P=cap(); return !!(P&&P.LocalNotifications); },
    state(){ return nativeDisplay||'unasked'; },
    refresh(){
      const P=cap();
      if(!P||!P.LocalNotifications||typeof P.LocalNotifications.checkPermissions!=='function') return Promise.resolve(null);
      return P.LocalNotifications.checkPermissions().then(perm=>noteNativeDisplay(perm&&perm.display)).catch(()=>null);
    },
    request(){
      const P=cap();
      if(!P||!P.LocalNotifications||typeof P.LocalNotifications.requestPermissions!=='function') return Promise.resolve(null);
      return P.LocalNotifications.requestPermissions().then(perm=>noteNativeDisplay(perm&&perm.display)).catch(()=>null);
    }
  };

  function syncNativeNotifications(){
    const P=cap(); if(!P || !P.LocalNotifications) return;
    const q=(window.buildGentleNotificationQueue?window.buildGentleNotificationQueue():[])
      .filter(n=>n.scheduledFor && n.scheduledFor>Date.now())
      .slice(0,32); // stay under iOS's 64 pending-notification cap
    P.LocalNotifications.requestPermissions().then(perm=>{
      noteNativeDisplay(perm&&perm.display);
      if(perm.display!=='granted'){ window.__hearthNativeRemindersActive=false; return; }
      P.LocalNotifications.getPending().then(pending=>{
        const ours=(pending.notifications||[]).filter(n=>n.extra&&n.extra.hearth);
        const cancel=ours.length?P.LocalNotifications.cancel({notifications:ours.map(n=>({id:n.id}))}):Promise.resolve();
        cancel.then(()=>{
          window.__hearthNativeRemindersActive=true;
          if(!q.length) return;
          P.LocalNotifications.schedule({notifications:q.map((n,i)=>({
            id:100000+i,
            title:n.title, body:n.body||'',
            schedule:{at:new Date(n.scheduledFor)},
            /* personId is what makes a tap land somewhere: it is how the follow-up
               question finds its person and how "still on your mind" reaches Show Up. */
            extra:{hearth:true,type:n.type,relatedId:n.relatedId||null,personId:n.personId??null}
          }))}).catch(()=>{});
        });
      }).catch(()=>{});
    }).catch(()=>{});
  }
  function wireNotificationTaps(){
    const P=cap(); if(!P || !P.LocalNotifications) return;
    P.LocalNotifications.addListener('localNotificationActionPerformed',ev=>{
      const x=ev&&ev.notification&&ev.notification.extra;
      if(x&&x.hearth&&window.handleNotificationOpen) window.handleNotificationOpen({type:x.type,relatedId:x.relatedId,personId:x.personId??null});
    });
  }
  // Whenever the in-app queue is rebuilt, resync the native schedule.
  const _schedBase=window.scheduleGentleNotifications;
  if(typeof _schedBase==='function'){
    window.scheduleGentleNotifications=function(){
      const q=_schedBase.apply(this,arguments);
      syncNativeNotifications();
      return q;
    };
  }

  /* 3c. Haptics: convert the existing hearth:native-feedback events to taps. */
  document.addEventListener('hearth:native-feedback',ev=>{
    const P=cap(); if(!P || !P.Haptics) return;
    const kind=ev.detail&&ev.detail.kind;
    if(kind==='success'||kind==='soft-success') P.Haptics.notification({type:'SUCCESS'}).catch(()=>{});
    else P.Haptics.impact({style:'LIGHT'}).catch(()=>{});
  });

  /* ═══════════ 5. REAL CALENDAR (EventKit via Capacitor) ═══════════
     Hearth reads the week ahead to time care well, and writes an event the user has
     reviewed. It creates only; it never edits or deletes an event it did not make, never
     adds attendees, and never sends an invitation. Event text is read on the device and
     is not stored — only a summary and, for a slot the user is looking at, the couple of
     events around it. */
  /* Calendar consent is versioned by *scope*, not just on/off. Each widening turns the
     switch off once and asks again against copy that describes the new scope, because
     consent to less is not consent to more. Times only, then titles, then locations and
     the ability to write, and now writing who a plan is with into the event itself.

     That last step is the largest and is why it earns another version rather than riding
     along on the previous one. Everything before it kept Hearth's own words on the device;
     this puts a friend's name into an event that syncs wherever the user's calendar syncs,
     which may be iCloud, a work account, or a calendar someone else can see. */
  const CALENDAR_CONSENT_KEY='hearth_calendar_context';
  const CALENDAR_SCOPE_KEY='hearth_calendar_scope';
  const CALENDAR_SCOPE='event-relational-write-v4';
  try{
    if(localStorage.getItem(CALENDAR_CONSENT_KEY)==='on' && localStorage.getItem(CALENDAR_SCOPE_KEY)!==CALENDAR_SCOPE){
      localStorage.setItem(CALENDAR_CONSENT_KEY,'off');
    }
  }catch(e){ console.warn('[Hearth calendar consent]',e); }
  // Called by every path that switches calendar access on, so the stored consent always
  // records which scope the user actually agreed to.
  window.hearthRecordCalendarScope=function(){
    try{ localStorage.setItem(CALENDAR_SCOPE_KEY, CALENDAR_SCOPE); }catch(e){}
  };

  /* Two entries belong to the same rhythm when they read the same with case and
     punctuation set aside. Nothing here interprets the words themselves. */
  const routineKey=(title)=>String(title||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  // Three or more times inside one week is a rhythm rather than an occasion.
  const REPEATS_ARE_ROUTINE=3;
  const STANDOUT_FLOOR=2;
  /* Zero means "do not offer this at all". Everything above the floor is a candidate;
     the score only decides which one or two are worth the user's attention. */
  function standoutScore(event, repeats){
    if(repeats>=REPEATS_ARE_ROUTINE) return 0;
    const minutes=Math.max(0,(event.end-event.start)/60000);
    if(minutes<45) return 0;                       // too brief to bring anyone into
    let score=1;
    if(repeats>1) score-=0.4;                      // twice in a week is still a pattern
    if(minutes>=180) score+=1.5;
    else if(minutes>=90) score+=1;
    else if(minutes>=60) score+=0.75;
    const hour=new Date(event.start).getHours(), day=new Date(event.start).getDay();
    if(hour>=17 || day===0 || day===6) score+=0.5; // a lean towards when people gather
    return score;
  }

  window.hearthCalendar={
    plugin(){ const P=cap(); return P ? (P.CapacitorCalendar||P.Calendar||null) : null; },
    available(){ return !!this.plugin(); },
    async requestAccess(){
      const P=this.plugin(); if(!P) return false;
      try{
        if(typeof P.requestFullCalendarAccess==='function'){
          const r=await P.requestFullCalendarAccess();
          return (r&&(r.result||r.status))==='granted';
        }
      }catch(e){ console.warn('[Hearth calendar perms]',e); }
      return false;
    },
    /* Hearth reads timing, the event's own title, and where it is. It deliberately does
       not read guest lists: knowing who is already invited would let Hearth match your
       calendar against your people, which is a far larger step than this feature needs.
       No event text leaves the device. */
    async weekAhead(){
      const P=this.plugin(); if(!P || typeof P.listEventsInRange!=='function') return null;
      try{
        const now=Date.now();
        const r=await P.listEventsInRange({from:now, to:now+7*86400000});
        const evs=(r&&(r.result||r.events))||[];
        return evs.map(e=>({
          start:+e.startDate||+e.start||0,
          end:+e.endDate||+e.end||(+e.startDate||0)+3600000,
          allDay:!!(e.isAllDay||e.allDay),
          title:String(e.title||e.summary||'').trim(),
          location:String(e.location||e.eventLocation||'').trim()
        })).filter(e=>e.start);
      }catch(e){ console.warn('[Hearth calendar read]',e); return null; }
    },
    /* Write an event the user has already reviewed.

       Creation only. Hearth does not edit or delete anything, including events it made:
       once a plan is on the calendar it belongs to the calendar, and a Hearth that could
       quietly rewrite it would be a Hearth the user has to supervise. No attendees and no
       invitations either — deciding who is told is the user's, and it is the difference
       between putting a plan in your own week and sending someone a meeting request.

       Returns the created event's id on success, or null. Null always means nothing was
       written, so every caller can fall back to the local calendar file without guessing. */
    async createEvent({title, start, durationMinutes, location, description}={}){
      const P=this.plugin();
      if(!P || typeof P.createEvent!=='function') return null;
      if((localStorage.getItem(CALENDAR_CONSENT_KEY)||'off')!=='on') return null;
      const startMs=Number(start);
      const minutes=Number(durationMinutes);
      if(!Number.isFinite(startMs) || !Number.isFinite(minutes) || minutes<=0) return null;
      const cleanTitle=String(title||'').trim();
      if(!cleanTitle) return null;
      try{
        /* Field names are the plugin's, checked against `CreateEventOptions` in
           @ebarooni/capacitor-calendar: the long-form text is `description`, not `notes`,
           and a `notes` key would have been accepted and silently dropped. `attendees` is
           Android-only there and is not passed on any platform. Omitting `calendarId`
           puts the event on the user's default calendar, and `commit` defaults to true
           on iOS, so the event is saved rather than left in a batch. */
        const r=await P.createEvent({
          title:cleanTitle,
          startDate:startMs,
          endDate:startMs+minutes*60000,
          location:String(location||'').trim()||undefined,
          description:String(description||'').trim()||undefined
        });
        // The plugin resolves to `{id}`; the other shapes are tolerated defensively.
        const id=r&&(r.id||r.result||r.eventId);
        return id?String(id):null;
      }catch(e){ console.warn('[Hearth calendar write]',e); return null; }
    },
    /* What sits either side of a proposed time, so the user can see whether it is
       actually reachable.

       Hearth does not try to decide that for them. Judging whether you can get from one
       place to another needs distances, and distances need a geocoding service — a
       network call, on exactly the data this feature exists to keep local. So Hearth
       shows the neighbours and their places and says nothing about whether the gap is
       enough. An evening that is free is not the same as an evening you can be there
       for, and the calendar already holds everything needed to notice that; it only
       needed to be put in front of the person deciding. */
    async around(startMs, endMs){
      const evs=await this.weekAhead();
      if(!Array.isArray(evs)) return null;
      const WINDOW=10*3600000; // same-day neighbours, not the whole week
      const before=evs.filter(e=>!e.allDay && e.end<=startMs && startMs-e.end<=WINDOW)
                      .sort((a,b)=>b.end-a.end)[0]||null;
      const after=evs.filter(e=>!e.allDay && e.start>=endMs && e.start-endMs<=WINDOW)
                     .sort((a,b)=>a.start-b.start)[0]||null;
      const overlapping=evs.filter(e=>!e.allDay && e.start<endMs && e.end>startMs);
      return {before, after, overlapping};
    },
    /* Things on the coming week that a gathering could be built around.

       Hearth still does not read what an event means. It counts how often the same title
       comes round: something that repeats across the week is that person's own rhythm,
       whatever it is called, and offering to bring someone into it is noise. That is an
       observation about the calendar rather than a claim about the user's life, which is
       why it is safe in a way that matching titles against words like "dinner" would not
       be — it needs no vocabulary and works the same for any kind of week.

       Whatever survives is ranked by what an occasion actually looks like: it runs long,
       and it leans towards an evening or a weekend. Timing is only a lean here. Using it
       as the gate is what filled this list with four evening self-care blocks and left no
       room for anything else. Two at most, and when nothing clears the bar, nothing is
       shown — an empty answer is the honest one far more often than not. */
    async gatherings(){
      if((localStorage.getItem(CALENDAR_CONSENT_KEY)||'off')!=='on') return [];
      const evs=await this.weekAhead();
      if(!evs) return [];
      const now=Date.now();
      const timed=evs.filter(e=>e.title && !e.allDay);
      const rhythm=new Map();
      timed.forEach(e=>{ const key=routineKey(e.title); rhythm.set(key,(rhythm.get(key)||0)+1); });
      return timed
        .filter(e=>e.start>now)
        .map(e=>({event:e, score:standoutScore(e, rhythm.get(routineKey(e.title))||1)}))
        .filter(x=>x.score>=STANDOUT_FLOOR)
        .sort((a,b)=>b.score-a.score || a.event.start-b.event.start)
        .slice(0,2)
        .sort((a,b)=>a.event.start-b.event.start)
        .map(x=>x.event);
    },
    summary:null,
    async refresh(){
      if((localStorage.getItem('hearth_calendar_context')||'off')!=='on'){ this.summary=null; return null; }
      const evs=await this.weekAhead();
      if(evs===null){ this.summary=null; return null; }
      const dayNames=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
      const free=[];
      for(let d=0; d<7; d++){
        const day=new Date(); day.setDate(day.getDate()+d);
        const eveStart=new Date(day); eveStart.setHours(17,0,0,0);
        const eveEnd=new Date(day); eveEnd.setHours(21,0,0,0);
        const busy=evs.some(e=>!e.allDay && e.start<eveEnd.getTime() && e.end>eveStart.getTime());
        if(!busy) free.push(d===0?'tonight':d===1?'tomorrow evening':dayNames[day.getDay()]+' evening');
      }
      this.summary={events:evs.length, freeEvenings:free.slice(0,3)};
      return this.summary;
    },
    line(){
      const s=this.summary;
      if(!s) return null;
      if(!s.freeEvenings.length) return 'Your week looks full \u2014 even a short call or a text counts as showing up.';
      const two=s.freeEvenings.slice(0,2);
      return 'Looking at your week, '+two.join(' and ')+(two.length===1?' looks':' look')+' open for someone you love.';
    }
  };
  // Surface the calendar insight in the Gathering's plan-forward step.
  function applyCalendarLine(){
    const line=window.hearthCalendar.line();
    const status=document.getElementById('calendarStatusLine');
    if(status) status.textContent=line?('Connected — '+line):'';
    if(!line) return;
    const p=document.querySelector('#talesEvening[data-stage="forward"] .wrapped-forward p');
    if(p) p.textContent=line;
  }
  window.applyCalendarLine=applyCalendarLine;
  const _stageBase=window.heSetHearthEveningStage;
  if(typeof _stageBase==='function'){
    window.heSetHearthEveningStage=function(stage){
      const r=_stageBase.apply(this,arguments);
      if(stage==='forward'){ window.hearthCalendar.refresh().then(s=>{ if(s) applyCalendarLine(); }); }
      return r;
    };
  }
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible') window.hearthCalendar.refresh(); });
  // The Gathering's own "Use calendar" button goes through the same real permission flow.
  const _calTogBase=window.heToggleCalendarContextV22;
  if(typeof _calTogBase==='function'){
    window.heToggleCalendarContextV22=function(force){
      const turningOn = typeof force==='boolean' ? force : (localStorage.getItem('hearth_calendar_context')||'off')!=='on';
      if(turningOn && window.hearthCalendar.available()){
        window.hearthCalendar.requestAccess().then(granted=>{
          if(granted){
            _calTogBase.call(this, true);
            window.hearthCalendar.refresh().then(s=>{ if(s) applyCalendarLine(); });
          } else {
            showToast('Hearth needs calendar access \u2014 you can allow it in iOS Settings.');
          }
        });
        return;
      }
      if(turningOn){
        showToast('Calendar connection is available only in supported iOS builds.');
        return false;
      }
      return _calTogBase.apply(this,arguments);
    };
    window.heToggleCalendarContextV20=window.heToggleCalendarContextV22;
  }

  /* ═══════════ 4. REAL PERMISSION TOGGLES (Settings) ═══════════ */
  function setTog(id,on){
    const el=document.getElementById(id);
    if(el){ el.classList.toggle('on',!!on); el.setAttribute('aria-checked',on?'true':'false'); }
  }
  window.hearthToggleCalendar=function(){
    const cur=(localStorage.getItem('hearth_calendar_context')||'off')==='on';
    if(cur){
      try{ localStorage.setItem('hearth_calendar_context','off'); }catch(e){}
      window.hearthCalendar.summary=null;
      setTog('permToggleCalendar', false);
      if(typeof applyCalendarLine==='function') applyCalendarLine();
      window.hearthSyncCalendarSurfaces&&window.hearthSyncCalendarSurfaces();
      showToast('Hearth is no longer using your calendar.');
      return;
    }
    const finish=(ok, granted)=>{
      try{ localStorage.setItem('hearth_calendar_context', ok?'on':'off'); }catch(e){}
      if(ok) window.hearthRecordCalendarScope();
      setTog('permToggleCalendar', ok);
      // The Gathering shows its own calendar card; switching from Settings keeps it in step.
      window.hearthSyncCalendarSurfaces&&window.hearthSyncCalendarSurfaces();
      if(ok && granted){
        window.hearthCalendar.refresh().then(s=>{
          if(typeof applyCalendarLine==='function') applyCalendarLine();
          showToast(s && window.hearthCalendar.line() ? window.hearthCalendar.line() : 'Calendar connected \u2014 Hearth will time care around your week.');
        });
      } else if(ok){
        showToast('Your calendar is connected.');
      } else {
        showToast(window.hearthCalendar.available()
          ? 'Hearth needs calendar access \u2014 you can allow it in iOS Settings.'
          : 'Calendar connection is available only in supported iOS builds.');
      }
    };
    if(window.hearthCalendar.available()){
      /* Hearth explains before iOS asks. The row above now carries only the short version,
         and the rest of the contract — what gets written, what travels with it, and what
         deleting the event does — belongs here, at the moment it is actually being agreed
         to, rather than in a paragraph on a settings screen nobody reads twice. Declining
         leaves the permission untouched: iOS is never shown a sheet the user did not
         already say yes to, so a "no" here can still be a "yes" next week. */
      const agreed=window.confirm([
        'Let Hearth use your calendar?',
        '',
        'Hearth reads your week to find open time.',
        '',
        'Plans you approve become real events in your calendar. They carry first names and what you meant to do, in the notes, and those travel wherever your calendar syncs.',
        '',
        'No one is invited, and no invitations are sent. Deleting the event in your calendar lets go of the plan here — unless you have already told Hearth how it went, which stays in your shared history.'
      ].join('\n'));
      if(!agreed) return;
      window.hearthCalendar.requestAccess().then(granted=>finish(granted, granted));
    } else {
      finish(false, false);
    }
  };
  window.hearthToggleContacts=function(){
    const cur=(localStorage.getItem('hearth_perm_contacts')||'off')==='on';
    if(cur){
      try{ localStorage.setItem('hearth_perm_contacts','off'); }catch(e){}
      setTog('permToggleContacts', false);
      showToast('Contacts off. You can still add people by hand.');
      return;
    }
    const P=cap();
    const finish=(ok)=>{
      try{ localStorage.setItem('hearth_perm_contacts', ok?'on':'off'); }catch(e){}
      setTog('permToggleContacts', ok);
      showToast(ok ? 'Contacts connected — pick people without retyping.' : (P && P.Contacts
        ? 'Hearth needs contact access — you can allow it in iOS Settings.'
        : 'A native contacts connection is not available here. You can still add people by hand.'));
    };
    if(P && P.Contacts && P.Contacts.requestPermissions){
      P.Contacts.requestPermissions().then(r=>{
        const s=r&&r.contacts;
        finish(s==='granted'||s==='limited');
      }).catch(()=>finish(false));
    } else {
      finish(false);
    }
  };
  function renderPermissionToggles(){
    setTog('permToggleCalendar', (localStorage.getItem('hearth_calendar_context')||'off')==='on');
    setTog('permToggleContacts', (localStorage.getItem('hearth_perm_contacts')||'off')==='on');
  }

  /* boot */
  function boot(){ renderAIStatus(); renderPermissionToggles(); restoreFromMirrorIfNeeded(); wireNotificationTaps(); syncNativeNotifications(); }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
})();

/* ═══════════ Change 23: "Show Up" — Reach Out / Make Time Together ═══════════
   The explicit "Show up" control opens this sheet instead of creating a plan
   directly. Reach Out never sends anything
   automatically; Make Time Together never fabricates calendar availability.
   See docs/DECISIONS.md (2026-07-20) for the governing product decisions. */
(function(){
  /* `minutes` is how long this is, and it is the only record of that: it starts as the
     activity's usual length and is replaced when the user stretches the block on the day.
     `lengthChosenByHand` remembers that they did, so changing activity afterwards does not
     silently undo it. A plan is written with both the number and a phrase for it. */
  const ShowUp = { personId:null, activity:'', activityCustom:'', minutes:60, lengthChosenByHand:false,
    whenTimestamp:null, draft:'', rescheduleId:null, createdPlanId:null, returnFocus:null, calendarRequestId:0 };
  /* What an activity is, in the two things a calendar has to know about it: how long it
     usually lasts, and the hours it belongs in.

     Both are defaults, and both exist so Hearth's first offer is never absurd. Asking "about
     how long?" made the user do arithmetic about a coffee, and answering it did not stop the
     calendar from offering lunch at eight in the evening — a free hour is not the same thing
     as a suitable one. A coffee is three quarters of an hour, in the morning or the middle of
     the afternoon; dinner is an hour and a half, in the evening. The user can still move the
     block anywhere and stretch it to any length; these only decide where Hearth starts.

     Hours are local wall clock, as fractions, and read [from, until) for the *start* of the
     activity. Keep 'Something else' last: it is the escape hatch, and its window is wide
     because Hearth genuinely does not know what it is. */
  const SHOWUP_ACTIVITY_KINDS=[
    {name:'Coffee', minutes:45, windows:[[8,11],[14,16.5]]},
    {name:'Lunch', minutes:60, windows:[[11.5,13.5]]},
    {name:'Walk', minutes:45, windows:[[9,11.5],[16,18.5]]},
    {name:'Dinner', minutes:90, windows:[[17.5,20]]},
    {name:'Call', minutes:30, windows:[[9,11.5],[17,20.5]]},
    {name:'Something else', minutes:60, windows:[[9,19]]}
  ];
  const SHOWUP_ACTIVITIES=SHOWUP_ACTIVITY_KINDS.map(kind=>kind.name);
  const showUpKindFor=(name)=>SHOWUP_ACTIVITY_KINDS.find(kind=>kind.name===name)
    || SHOWUP_ACTIVITY_KINDS[SHOWUP_ACTIVITY_KINDS.length-1];
  // The activity's usual length, which is where ShowUp.minutes starts. Kept distinct from
  // ShowUp.minutes on purpose: that is the length of *this* plan, and it may have been set
  // by hand against the hours.
  const showUpDefaultMinutes=()=>showUpKindFor(ShowUp.activity).minutes;
  const showUpPlanMinutes=()=>Number(ShowUp.minutes)>0?Number(ShowUp.minutes):showUpDefaultMinutes();
  /* The length in words, for the plan record and for anything already reading `duration`.
     Derived rather than chosen, so there is one source of truth for how long this is. */
  function showUpDurationLabel(minutes){
    const total=Math.max(5,Math.round(Number(minutes)||showUpDefaultMinutes()));
    const hours=Math.floor(total/60), mins=total%60;
    if(!hours) return `${mins} minutes`;
    const hourPart=`${hours} hour${hours===1?'':'s'}`;
    return mins ? `${hourPart} ${mins} minutes` : hourPart;
  }
  // A remembered plan's own length wins over the activity default; a plan from before this
  // was recorded falls back to what its activity usually takes.
  function showUpMinutesFromPlan(pl){
    const stored=Number(pl&&pl.durationMinutes);
    if(Number.isFinite(stored)&&stored>0) return Math.round(stored);
    const parsed=/^(\d+)\s*minute/.exec(String(pl&&pl.duration||''));
    if(parsed) return Number(parsed[1]);
    const hours=/^(\d+)\s*hour/.exec(String(pl&&pl.duration||''));
    if(hours) return Number(hours[1])*60;
    return null;
  }

  function esc(v){ return typeof escapeHtml==='function' ? escapeHtml(v==null?'':String(v)) : String(v==null?'':v); }
  function personFirst(p){ return (p&&p.name||'Someone').split(' ')[0]; }
  // One short, real line of recorded context — never fabricated. Checked in priority
  // order: an upcoming date within a month, else a recorded detail, else a memory.
  function showUpContextSnippet(p){
    const upcoming=typeof upcomingDateDays==='function' ? upcomingDateDays(p) : null;
    if(upcoming && upcoming.days<=30){
      const when=upcoming.days===0?'today':upcoming.days===1?'tomorrow':`in ${upcoming.days} days`;
      return `${esc(personFirst(p))}’s ${esc((upcoming.occ||'special day').toLowerCase())} is ${when}.`;
    }
    /* This sheet already quoted the user back, which is the same idea the Gathering card
       now runs on — but from a different record: `details[0]` is the *oldest* note, and
       `p.memories` is a raw array the canonical memory store no longer owns. So tapping
       "Show up" from a card quoting one thing could open a sheet quoting another, about
       the same person, a second later. Both surfaces now read `recordedDetail`. */
    const record=typeof recordedDetail==='function' ? recordedDetail(p) : null;
    if(record) return `${record.source==='memory'?'You remembered':'You noted'}: “${esc(record.text)}”`;
    return '';
  }
  function fmtTime(d){
    let h=d.getHours(), m=d.getMinutes();
    const ap=h>=12?'PM':'AM'; h=h%12; if(h===0) h=12;
    return `${h}:${String(m).padStart(2,'0')} ${ap}`;
  }
  function showUpActivityLabel(){
    return ShowUp.activity==='Something else' ? (ShowUp.activityCustom.trim()||'time together') : (ShowUp.activity||'Lunch');
  }
  // Defaults to the time the sheet is currently holding; a moment can be passed in when a
  // plan's own time needs naming (a moved time rewrites the plan's words).
  function showUpDayLabel(whenTimestamp){
    const when=whenTimestamp===undefined?ShowUp.whenTimestamp:whenTimestamp;
    if(!when) return 'this week';
    const d=new Date(when), now=new Date();
    const dayNames=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
    if(d.toDateString()===now.toDateString()) return 'today';
    const tom=new Date(now); tom.setDate(tom.getDate()+1);
    if(d.toDateString()===tom.toDateString()) return 'tomorrow';
    const todayStart=new Date(now.getFullYear(),now.getMonth(),now.getDate());
    const targetStart=new Date(d.getFullYear(),d.getMonth(),d.getDate());
    const daysAhead=Math.round((targetStart-todayStart)/86400000);
    if(daysAhead>=7){
      return d.toLocaleDateString(undefined,{weekday:'long',month:'short',day:'numeric',...(d.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})});
    }
    return dayNames[d.getDay()];
  }
  function showUpDayPhrase(){
    if(!ShowUp.whenTimestamp) return 'this week';
    return `${showUpDayLabel()} around ${fmtTime(new Date(ShowUp.whenTimestamp))}`;
  }
  function showUpTimeLabel(){
    if(!ShowUp.whenTimestamp) return '';
    return `${showUpDayLabel()} at ${fmtTime(new Date(ShowUp.whenTimestamp))}`;
  }
  function showUpBucketFor(ts){
    if(!ts) return 'This weekend';
    const now=new Date(), target=new Date(ts);
    const today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
    const targetDay=new Date(target.getFullYear(),target.getMonth(),target.getDate());
    const days=Math.round((targetDay-today)/86400000);
    if(days<=0) return 'Today';
    if(days===1) return 'Tomorrow';
    const daysUntilNextWeek=7-now.getDay();
    if((target.getDay()===0||target.getDay()===6) && days<daysUntilNextWeek) return 'This weekend';
    if(days<daysUntilNextWeek) return 'This week';
    if(days<daysUntilNextWeek+7) return 'Next week';
    return 'Someday';
  }
  // One open individual plan per person at a time — mirrors the existing hePlanPersonV20 dedup rule.
  function showUpExistingPlan(personId){
    return (PLANS||[]).find(pl=>!pl.groupActivity && String(pl.personId)===String(personId) && !pl.done && pl.state!=='completed' && pl.state!=='reflected' && pl.state!=='released');
  }

  /* Steps inside this sheet replace the whole body at once. Without this they cut — one
     screenful of words is simply a different screenful the next frame, which reads as a
     glitch rather than as a move. The same gentle fade the Gathering already uses says
     that something changed here, and reduced motion switches it off with the rest. */
  function showUpFadeBody(){
    const body=document.getElementById('showUpBody'); if(!body) return;
    body.classList.remove('he-fade-in');
    void body.offsetWidth;
    body.classList.add('he-fade-in');
  }
  function showUpFocus(selector='#showUpTitle'){
    requestAnimationFrame(()=>{
      const sheet=document.getElementById('showUpSheet');
      if(!sheet || !sheet.classList.contains('show')) return;
      const target=sheet.querySelector(selector) || document.getElementById('showUpTitle');
      if(target && typeof target.focus==='function') target.focus({preventScroll:true});
    });
  }

  /* ── Sheet chrome: overlay, focus trap, background inert, return focus ── */
  let ShowUpHiddenEls=[];
  /* The Gathering layer is not a `.screen`, so it was never covered here. That was
     survivable while this sheet was the only thing on top of it, and stopped being
     survivable when choosing a time started handing the screen to the calendar: a
     keyboard, Smart Keyboard, VoiceOver or Switch Control user could tab out of the
     calendar into the Gathering behind it and tap "Not this week" on the very person
     the calendar was choosing a time for. Touch never could — the scrim caught it —
     which is exactly the shape of bug that only turns up in an accessibility pass. */
  function showUpToggleInert(hide){
    if(hide){
      /* Snapshot once, apply every time. Suspending for the calendar leaves this sheet
         with no `.show` class, which is indistinguishable from "no modal is open" to
         `healShellInteractivity` — so it force-restores the shell while the calendar is
         still up. Resuming therefore has to re-assert, but must not re-snapshot, or the
         values it later restores would be the ones it just set. */
      if(!ShowUpHiddenEls.length){
        ShowUpHiddenEls=Array.from(document.querySelectorAll('.screen, nav.navbar, .hearth-gathering-layer'));
        ShowUpHiddenEls.forEach(el=>{
          el.dataset.showupPrevAriaHidden=el.getAttribute('aria-hidden')||'';
          el.dataset.showupPrevInert=el.inert?'true':'false';
        });
      }
      ShowUpHiddenEls.forEach(el=>{
        el.setAttribute('aria-hidden','true');
        el.inert=true;
      });
    } else {
      ShowUpHiddenEls.forEach(el=>{
        const prev=el.dataset.showupPrevAriaHidden;
        if(prev) el.setAttribute('aria-hidden',prev); else el.removeAttribute('aria-hidden');
        el.inert=el.dataset.showupPrevInert==='true';
        delete el.dataset.showupPrevAriaHidden;
        delete el.dataset.showupPrevInert;
      });
      ShowUpHiddenEls=[];
    }
  }
  function showUpKeydown(e){
    if(e.key==='Escape'){ e.preventDefault(); closeShowUpSheet(); return; }
    if(e.key!=='Tab') return;
    const sheet=document.getElementById('showUpSheet'); if(!sheet) return;
    const focusables=Array.from(sheet.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')).filter(el=>!el.disabled && el.offsetParent!==null);
    if(!focusables.length) return;
    const first=focusables[0], last=focusables[focusables.length-1];
    const title=document.getElementById('showUpTitle');
    if(e.shiftKey && (document.activeElement===first || document.activeElement===title)){ e.preventDefault(); last.focus(); }
    else if(!e.shiftKey && document.activeElement===last){ e.preventDefault(); first.focus(); }
  }
  function showUpPresent(){
    const overlay=document.getElementById('showUpOverlay'), sheet=document.getElementById('showUpSheet');
    if(overlay) overlay.classList.add('show');
    if(sheet){ sheet.classList.add('show'); sheet.removeAttribute('aria-hidden'); sheet.inert=false; }
    showUpToggleInert(true);
    showUpSuspended=false;
    document.addEventListener('keydown', showUpKeydown, true);
    setTimeout(()=>{ const t=document.getElementById('showUpTitle'); if(t) t.focus(); }, 40);
  }
  /* Stepping aside for the calendar, not closing. The person, the activity, and the step
     are all still here; the sheet simply stops holding focus while a full-screen calendar
     takes the screen, and comes back exactly where it was. Closing instead would throw
     away a half-made plan just because the user wanted to look at their week. */
  let showUpSuspended=false;
  function showUpSuspend(){
    const overlay=document.getElementById('showUpOverlay'), sheet=document.getElementById('showUpSheet');
    if(overlay) overlay.classList.remove('show');
    if(sheet){ sheet.classList.remove('show'); sheet.setAttribute('aria-hidden','true'); sheet.inert=true; }
    document.removeEventListener('keydown', showUpKeydown, true);
    /* The background deliberately stays inert. This sheet is not going away — it is
       standing aside for the calendar it opened, and what is behind them both should
       be no more reachable now than it was a moment ago. The calendar sheet is a
       sibling of `.phone`, so it is unaffected and keeps its own focus and Escape. */
    showUpSuspended=true;
  }
  function showUpResume(){
    if(!showUpSuspended) return;
    showUpSuspended=false;
    showUpPresent();
  }
  window.closeShowUpSheet=function(){
    showUpSuspended=false;
    const overlay=document.getElementById('showUpOverlay'), sheet=document.getElementById('showUpSheet');
    if(overlay) overlay.classList.remove('show');
    if(sheet){ sheet.classList.remove('show'); sheet.setAttribute('aria-hidden','true'); sheet.inert=true; }
    document.removeEventListener('keydown', showUpKeydown, true);
    // Undo tracking: only for a ShowUp session that started from the Gathering swipe queue —
    // otherwise a Show Up opened from a person's profile or My Folks would get misattributed
    // as an undoable "swipe" later, in an unrelated Gathering session.
    if(ShowUp.fromSwipeQueue && ShowUp.personId && ShowUp.createdPlanId){
      const created=(PLANS||[]).find(pl=>String(pl.id)===String(ShowUp.createdPlanId));
      if(created) window.HE_SWIPE_UNDO_STACK.push({personId:ShowUp.personId, kind:'plan', planId:created.id});
    }
    ShowUp.calendarRequestId++;
    showUpToggleInert(false);
    const returnTarget=ShowUp.returnFocus && document.contains(ShowUp.returnFocus)
      ? ShowUp.returnFocus
      : document.querySelector('.he-showup-go, .he-swipe-control.plan, #screen-home .t-nudge-card .btn, #screen-tales .he-stage-btn');
    if(returnTarget && typeof returnTarget.focus==='function') returnTarget.focus();
    ShowUp.returnFocus=null;
    // Restore the swipe card if it was animated away (swipe-right) but no plan actually got created —
    // safe to call unconditionally: renderHearthPlanner() no-ops when the Gathering swipe stage isn't mounted.
    if(typeof window.renderHearthPlanner==='function') window.renderHearthPlanner();
  };

  // One fresh session's worth of state. Everything a previous Show Up left behind is
  // cleared here so a second person never inherits the first person's half-made plan.
  function showUpBeginSession(personId){
    ShowUp.personId=personId; ShowUp.activity=''; ShowUp.activityCustom='';
    ShowUp.minutes=showUpKindFor('').minutes; ShowUp.lengthChosenByHand=false;
    ShowUp.whenTimestamp=null; ShowUp.draft=''; ShowUp.rescheduleId=null; ShowUp.createdPlanId=null;
    ShowUp.returnFocus=document.activeElement;
    // Defaults to false — only the Hearth Gathering swipe queue marks this true (right after
    // calling this function), so the Undo stack never picks up Show Up sessions started
    // elsewhere (person profile, My Folks quick-reach icon).
    ShowUp.fromSwipeQueue=false;
    // Snapshot for undo: did this person already have a plan before this sheet opened?
    // Anything already here belongs to an earlier decision, so closing must not offer to
    // undo it as if this session had made it.
    ShowUp.hadPlanBeforeSheet=!!showUpExistingPlan(personId)
      || (PLANS||[]).some(pl=>String(pl.centeredPersonId)===String(personId));
  }
  window.openShowUpSheet=function(personId){
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(personId)); if(!p) return;
    showUpBeginSession(personId);
    showUpPresent();
    // Show Up always starts a new intention. Existing plans remain independently held
    // and can be edited from their own Tending cards by stable id.
    showUpRenderChoice();
  };
  // Reopen at the calendar step to reschedule an existing awaiting/elapsed plan, keeping its activity.
  function showUpBeginReschedule(pl){
    const knownActivity=SHOWUP_ACTIVITIES.includes(pl.activity);
    ShowUp.personId=pl.personId; ShowUp.activity=knownActivity?pl.activity:(pl.activity?'Something else':'Lunch');
    ShowUp.activityCustom=knownActivity?'':(pl.activity||'');
    const remembered=showUpMinutesFromPlan(pl);
    ShowUp.minutes=remembered||showUpDefaultMinutes(); ShowUp.lengthChosenByHand=!!remembered;
    ShowUp.whenTimestamp=null; ShowUp.draft='';
    ShowUp.rescheduleId=pl.id;
  }
  window.rescheduleProposedPlan=function(planId){
    const pl=(PLANS||[]).find(x=>String(x.id)===String(planId)); if(!pl) return;
    showUpBeginReschedule(pl);
    ShowUp.returnFocus=document.activeElement;
    // Presented before the step is drawn: choosing a time may hand the screen straight to
    // the calendar, and the sheet must already be the layer it steps aside from.
    showUpPresent();
    showUpRenderMakeTimeCalendar();
  };
  window.releaseProposedPlan=function(planId){
    const pl=(PLANS||[]).find(x=>String(x.id)===String(planId)); if(!pl) return;
    setPlanState(pl,'released'); savePlans();
    if(typeof renderPeople==='function') renderPeople();
    if(typeof renderHearthPlanner==='function') renderHearthPlanner();
    if(typeof showToast==='function') showToast('This is no longer in Tending.');
  };
  window.confirmProposedPlan=function(planId){
    const pl=(PLANS||[]).find(x=>String(x.id)===String(planId)); if(!pl) return;
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(pl.personId));
    if(p) pl.what=`${pl.activity||'Time'} with ${personFirst(p)} is ${pl.whenLabel||pl.when||'coming up'}.`;
    setPlanState(pl,'confirmed'); savePlans();
    if(typeof renderPeople==='function') renderPeople();
    if(typeof renderHearthPlanner==='function') renderHearthPlanner();
    if(typeof showToast==='function') showToast("It's confirmed.");
  };
  window.markProposalAsked=function(planId){
    const pl=(PLANS||[]).find(x=>String(x.id)===String(planId));
    if(!pl || pl.planKind!=='proposal_draft' || pl.state!=='reach_out_later') return;
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(pl.personId));
    const first=personFirst(p);
    pl.what=`You asked ${first} about ${(pl.activity||'time together').toLowerCase()} ${pl.dayLabel||pl.whenLabel||pl.when||'soon'}.`;
    pl.askedAt=Date.now();
    setPlanState(pl,'awaiting_response');
    savePlans();
    if(typeof renderPeople==='function') renderPeople();
    if(typeof renderHearthPlanner==='function') renderHearthPlanner();
    if(typeof showToast==='function') showToast(`Hearth will hold this while you wait to hear from <b>${esc(first)}</b>.`);
  };

  /* ── Choice view ── */
  function showUpRenderChoice(){
    ShowUp.calendarRequestId++;
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(ShowUp.personId)); if(!p) return;
    const first=personFirst(p);
    const title=document.getElementById('showUpTitle'); if(title) title.textContent=`How would you like to show up for ${first}?`;
    const body=document.getElementById('showUpBody'); if(!body) return;
    const context=showUpContextSnippet(p);
    // Both routes now end in something real — a call, a message, or a time you chose —
    // so neither is the smaller ask any more, and neither is given extra weight.
    body.innerHTML=`${context?`<div class="showup-context">${context}</div>`:''}<div class="showup-actions">
      <button type="button" class="showup-option" data-showup="choice-reach" aria-label="Reach out to ${esc(first)}"><b>Reach out</b><span>Call or send a message now, or choose a time.</span></button>
      <button type="button" class="showup-option" data-showup="choice-maketime" aria-label="Make time together with ${esc(first)}"><b>Make time together</b><span>Plan an activity and, if it helps, a time.</span></button>
      <button type="button" class="showup-back" data-showup="close">Not right now</button>
    </div>`;
    showUpFadeBody();
    showUpFocus();
  }

  /* ── Reach Out sub-flow ── */
  function showUpHasPhone(p){ return !!(p && p.phone && String(p.phone).trim()); }
  function showUpHasEmail(p){ return !!(p && p.email && String(p.email).trim()); }
  /* The ways Hearth can genuinely hand this to the phone right now. Each one opens an app
     and stops there — nothing is sent, called, or recorded on the user's behalf, which is
     why every sub-label says so plainly. */
  function showUpReachNowOptions(p, first){
    const options=[];
    if(showUpHasPhone(p)){
      options.push(`<button type="button" class="showup-option" data-showup="reach-call" aria-label="Call ${esc(first)}. Opens your phone, ready to dial."><b>Call</b><span>Opens your phone, ready to dial.</span></button>`);
      options.push(`<button type="button" class="showup-option" data-showup="reach-message" aria-label="Send a message to ${esc(first)}. Opens Messages — nothing sends until you do."><b>Send a message</b><span>Opens Messages — nothing sends until you do.</span></button>`);
    } else if(showUpHasEmail(p)){
      options.push(`<button type="button" class="showup-option" data-showup="reach-email" aria-label="Send an email to ${esc(first)}. Opens Mail — nothing sends until you do."><b>Send an email</b><span>Opens Mail — nothing sends until you do.</span></button>`);
    }
    return options;
  }
  // A labelled set of choices. The heading is real, so it is reachable by heading
  // navigation, and it names the group for anyone listening rather than only for anyone
  // looking.
  function showUpGroupHTML(id, heading, optionsHTML){
    return `<section class="showup-group" role="group" aria-labelledby="${id}">
      <h3 class="showup-eyebrow" id="${id}">${esc(heading)}</h3>
      <div class="showup-actions">${optionsHTML}</div>
    </section>`;
  }
  function showUpMissingContactNote(first){
    return `<div class="showup-body">${esc(first)} doesn't have a phone number or email saved yet, so Hearth can't open a call or a message here. You can still choose a time, and Hearth will bring this back then.</div>`;
  }
  /* Two groups, in the order the moment actually runs: what you can do right now, then
     what you would rather hold for a better hour. Choosing a time already puts the person
     in Tending, so there is no third, near-identical way to say "later". */
  function showUpRenderReachOut(){
    ShowUp.calendarRequestId++;
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(ShowUp.personId)); if(!p) return;
    const first=personFirst(p);
    const title=document.getElementById('showUpTitle'); if(title) title.textContent=`Reach out to ${first}`;
    const body=document.getElementById('showUpBody'); if(!body) return;
    const reachNow=showUpReachNowOptions(p, first);
    const chooseWhen=`<button type="button" class="showup-option" data-showup="reach-when" aria-label="Find a time in your week to reach out to ${esc(first)}."><b>Find a time in your week</b><span>Hearth keeps it in Tending and brings it back then.</span></button>`;
    body.innerHTML=`${reachNow.length?'':showUpMissingContactNote(first)}
      ${reachNow.length?showUpGroupHTML('showUpReachNowHeading','Reach out now',reachNow.join('')):''}
      ${showUpGroupHTML('showUpReachTimeHeading','Choose a time',chooseWhen)}
      <div class="showup-actions"><button type="button" class="showup-back" data-showup="back-choice">Back</button></div>`;
    showUpFadeBody();
    showUpFocus();
  }
  /* What Hearth is already holding for this person, said plainly, with the two things
     worth doing from here. One open plan per person stays true: nothing on this view can
     start a second one. */
  function showUpRenderExistingPlan(pl){
    ShowUp.calendarRequestId++;
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(ShowUp.personId)); if(!p || !pl) return;
    const first=personFirst(p);
    const title=document.getElementById('showUpTitle'); if(title) title.textContent=`What Hearth is holding for ${first}`;
    const body=document.getElementById('showUpBody'); if(!body) return;
    const held=pl.what || `You wanted to reach out to ${first}.`;
    const when=pl.whenLabel || (pl.whenTimestamp ? new Date(pl.whenTimestamp).toLocaleString(undefined,{weekday:'long',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) : '');
    /* Two states where Hearth does not offer another reach, matching the Tending card and
       the 2026-08-07 decision. Waiting: the user has already reached out and it is the
       other person's turn — an offer to reach again is a nudge to chase. Reflection: Hearth
       has just asked how the last one went, and asking for another before that is answered
       talks over its own question. Moving the time stays available in both; a time is not
       a nudge. This sheet used to offer the reach in both states while Tending withheld it,
       so the same plan gave two different answers depending on where you opened it. */
    const state=pl.state||'reach_out_later';
    const holdsBack=state==='waiting_for_reply'||state==='reflection_pending';
    const reachNow=holdsBack?[]:showUpReachNowOptions(p, first);
    const holdingNote=state==='waiting_for_reply'
      ? `Hearth is holding this while you wait to hear back. Nothing is owed.`
      : `Hearth is waiting to hear how this went, whenever you'd like to say.`;
    const changeTime=`<button type="button" class="showup-option" data-showup="existing-time" aria-label="Choose another time for ${esc(first)}."><b>Choose another time</b><span>${when?'Move this to a different moment. It stays the same plan.':'Give this a moment in your week. It stays the same plan.'}</span></button>`;
    body.innerHTML=`<div class="showup-body">${esc(held)}</div>
      ${when?`<div class="showup-context">Held for ${esc(when)}.</div>`:''}
      ${holdsBack?`<div class="showup-body">${esc(holdingNote)}</div>`:(reachNow.length?'':showUpMissingContactNote(first))}
      ${reachNow.length?showUpGroupHTML('showUpReachNowHeading','Reach out now',reachNow.join('')):''}
      ${showUpGroupHTML('showUpReachTimeHeading','Choose a time',changeTime)}
      <div class="showup-actions"><button type="button" class="showup-back" data-showup="close">Not right now</button></div>`;
    showUpFadeBody();
    showUpFocus();
  }
  function showUpOpenReach(kind){
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(ShowUp.personId)); if(!p) return;
    const first=personFirst(p);
    /* An immediate call or message is still its own intention. Keeping it first means
       returning from the external app has one stable plan to answer, without rewriting
       any other time Hearth is already holding for this person. */
    const channel=kind==='call'?'Call':kind==='email'?'Email':'Message';
    const now=Date.now();
    const pl={id:'su-'+now+'-'+Math.random().toString(16).slice(2),personId:p.id,
      what:`${channel} ${first}`,activity:channel,when:'Today',whenTimestamp:now,
      whenLabel:new Date(now).toLocaleString(undefined,{weekday:'long',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}),
      planKind:'reach_out_intention',reasonKind:'show_up',reason:'Chosen from Show Up.',
      planned:now,source:'show_up',careStyle:'one_on_one'};
    setPlanState(pl,'reach_out_later');
    PLANS.unshift(pl); ShowUp.createdPlanId=pl.id; saveExtras();
    if(typeof renderPeople==='function') renderPeople();
    if(kind==='call' && p.phone) window.location.href='tel:'+String(p.phone).replace(/[^\d+]/g,'');
    else if(kind==='email' && p.email) window.location.href='mailto:'+p.email;
    else if(p.phone) window.location.href='sms:'+String(p.phone).replace(/[^\d+]/g,'');
    else return;
    const title=document.getElementById('showUpTitle'); if(title) title.textContent=`Reaching out to ${first}`;
    const body=document.getElementById('showUpBody');
    if(body) body.innerHTML=`<div class="showup-body">Hope that goes well.</div><div class="showup-actions"><button type="button" class="showup-back" data-showup="close">Done</button></div>`;
    showUpFadeBody();
    showUpFocus();
  }
  /* A chosen time for an intention to reach out. It is always a new record unless the
     user deliberately opened a stable-id edit for an existing plan. */
  /* A plan carries its own words, and those words name a day. A moved time has to move
     them too, or the card reads "a lunch proposal for Friday" directly above Tuesday's
     date. Rewritten in the same sentence each state already uses, so nothing new appears
     in the product's voice. A plain intention names no day and so has nothing to correct. */
  function showUpRetimePlanCopy(pl, first){
    const activity=String(pl.activity||'').trim();
    if(!activity) return;
    const dayLabel=showUpDayLabel(pl.whenTimestamp);
    pl.dayLabel=dayLabel;
    if(pl.state==='confirmed' || pl.everConfirmed) pl.what=`${activity} with ${first} is ${pl.whenLabel||pl.when||'coming up'}.`;
    else pl.what=`A ${activity.toLowerCase()} proposal for ${dayLabel} is ready.`;
  }
  /* A time that moved belongs in the plan's own history. Its state has not changed, so
     setPlanState records nothing, and without this the only trace of the move would be
     the new time itself. */
  function showUpNoteTimeMoved(pl, ts){
    if(!Array.isArray(pl.stateLog)) pl.stateLog=[];
    pl.stateLog.push({state:pl.state||'reach_out_later', at:Date.now(), timeMovedTo:ts});
  }
  // An event Hearth added to the device calendar still sitting at the time this plan just
  // moved away from. Hearth adds to the calendar and never edits it, so the honest thing
  // is to say the earlier entry is still there.
  function showUpStaleCalendarWrite(pl){
    return typeof window.hearthStaleCalendarWrite==='function' ? window.hearthStaleCalendarWrite(pl) : null;
  }
  function showUpKeepReachTime(whenTimestamp){
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(ShowUp.personId)); if(!p) return;
    const ts=Number(whenTimestamp); if(!Number.isFinite(ts)) return;
    const first=personFirst(p);
    const label=new Date(ts).toLocaleString(undefined,{weekday:'long',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
    let pl=ShowUp.rescheduleId ? (PLANS||[]).find(x=>String(x.id)===String(ShowUp.rescheduleId)) : null;
    const moved=!!pl;
    if(!pl){
      pl={ id:'su-'+Date.now()+'-'+Math.random().toString(16).slice(2), personId:p.id,
        what:`You wanted to reach out to ${first}.`, planKind:'reach_out_intention',
        reasonKind:'show_up', reason:'Chosen during Hearth Gathering.', planned:Date.now(), source:'show_up', careStyle:'one_on_one' };
      PLANS.unshift(pl);
      ShowUp.createdPlanId=pl.id;
    }
    pl.when=showUpBucketFor(ts);
    pl.whenTimestamp=ts;
    pl.whenLabel=label;
    // A plan already open keeps whatever state it earned; only its words and its history
    // have to catch up with the new time. A new one starts here instead.
    if(moved){ showUpRetimePlanCopy(pl,first); showUpNoteTimeMoved(pl,ts); }
    else setPlanState(pl,'reach_out_later');
    const stale=showUpStaleCalendarWrite(pl);
    saveExtras();
    if(typeof renderPeople==='function') renderPeople();
    if(typeof renderHearthPlanner==='function') renderHearthPlanner();
    if(typeof renderTalesLibrary==='function') renderTalesLibrary();
    if(typeof window.hearthForgetSwipeSkip==='function') window.hearthForgetSwipeSkip(p.id);
    closeShowUpSheet();
    if(typeof showToast==='function') showToast((moved
      ? `Hearth will bring this back for <b>${esc(first)}</b> ${esc(label)} instead.`
      : `Hearth will bring this intention for <b>${esc(first)}</b> back ${esc(label)}.`)
      + (stale?' Your calendar still shows the earlier time.':''));
  }
  function showUpRenderReachWhen(){
    ShowUp.calendarRequestId++;
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(ShowUp.personId)); if(!p) return;
    const first=personFirst(p);
    const title=document.getElementById('showUpTitle'); if(title) title.textContent=`When would you like to reach out to ${first}?`;
    showUpRenderTimeStep('reach', first, '');
  }

  /* ── Make Time Together sub-flow ── */
  /* Arriving here is a step change and fades; re-drawing after a chip tap is the same
     step answering, and fading it would make an ordinary selection look like a move. */
  function showUpRenderMakeTimeActivity({fade=true, focusCustom=false}={}){
    ShowUp.calendarRequestId++;
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(ShowUp.personId)); if(!p) return;
    const first=personFirst(p);
    const title=document.getElementById('showUpTitle'); if(title) title.textContent=`Make time with ${first}`;
    const body=document.getElementById('showUpBody'); if(!body) return;
    const customSelected=ShowUp.activity==='Something else';
    /* One question, and it is about the two of them rather than about a duration. "What kind
       of time?" asked the user to name a category of time; "what would you like to do" asks
       the thing a person actually thinks about someone they want to see.

       There is no second question about length any more. The activity says how long it
       usually takes, Hearth says so plainly here, and the block on the day can be stretched
       from either end — which is a better answer than a chip, because it is shown against
       the hours it would occupy. */
    body.innerHTML=`
      <div class="showup-eyebrow">What would you like to do with ${esc(first)}?</div>
      <div class="showup-chips" role="group" aria-label="Activity">${SHOWUP_ACTIVITIES.map(a=>`<button type="button" class="he-chip-btn${ShowUp.activity===a?' selected':''}" data-showup="pick-activity" data-arg="${esc(a)}" aria-pressed="${ShowUp.activity===a}">${esc(a)}</button>`).join('')}</div>
      ${customSelected?`<input type="text" class="he-composer-input" data-showup-field="activityCustom" placeholder="Describe another activity" aria-label="Describe another activity" value="${esc(ShowUp.activityCustom)}" style="margin-bottom:14px">`:''}
      <div class="showup-actions" style="margin-top:6px">
        <button type="button" class="showup-option" data-showup="maketime-continue"><b>Find a time</b><span>Hearth suggests ${esc(showUpDurationLabel(showUpPlanMinutes()))} on your calendar — move it wherever suits.</span></button>
        <button type="button" class="showup-back" data-showup="back-choice">Back</button>
      </div>`;
    if(fade) showUpFadeBody();
    /* The keyboard belongs to the tap that asked for it. Choosing "Something else" opens the
       field to type in; any other tap redraws this step, and focusing the field there would
       raise the keyboard over an answer the user had already given. */
    showUpFocus(customSelected && focusCustom ? '[data-showup-field="activityCustom"]' : '#showUpTitle');
  }
  /* Whether Hearth can show the week itself. Three separate things have to be true, and
     they fail differently: the user has turned Calendar context on, a real adapter exists
     on this build, and the calendar surface is loaded. Only all three earn the visual
     calendar; anything less can only say so plainly. */
  function showUpCalendarState(){
    let adapter=false;
    try{ adapter=!!(window.hearthCalendar && window.hearthCalendar.available()); }catch(e){}
    let authorized=false;
    try{ authorized=(localStorage.getItem('hearth_calendar_context')||'off')==='on'; }catch(e){}
    const surface=!!(window.HearthCalendarSurface && typeof window.HearthCalendarSurface.open==='function'
      && document.getElementById('hearthCalendarSheet'));
    return { adapter, authorized, surface, visual: adapter && authorized && surface };
  }
  /* Hand the screen to the calendar and take it back afterwards.

     Planning is easier to see than to read: the day is drawn hour by hour with the open
     windows sitting where they actually fall, so a time is chosen by looking at the week
     rather than by typing a date into a box. Hearth's own step stands aside rather than
     closing, so whatever the user had already chosen is still here when the calendar
     hands a time back — or when they close it without choosing one. */
  function showUpOpenVisualCalendar(mode){
    const surface=window.HearthCalendarSurface;
    const sheet=document.getElementById('hearthCalendarSheet');
    if(!surface || typeof surface.open!=='function' || !sheet) return false;
    const personId=ShowUp.personId;
    let settled=false, observer=null;
    const settle=()=>{ if(settled) return false; settled=true; if(observer) observer.disconnect(); return true; };
    observer=new MutationObserver(()=>{
      if(sheet.classList.contains('show')) return;
      if(!settle()) return;
      // Closed without choosing. There is no picker behind this any more, so the sheet
      // comes back to the step the user was on before it, not to a page about the
      // calendar they just closed.
      if(String(personId)===String(ShowUp.personId)) showUpStepBeforeTime(mode);
      showUpResume();
    });
    showUpSuspend();
    const opened=surface.open({
      source:'gathering',
      day:Date.now(),
      // Windows Hearth read for itself. It never invents one: a day it has not read
      // simply offers nothing to tap, and any hour can still be held by hand on the day.
      suggest:true,
      /* What is being planned, so the calendar can open with the time already held rather
         than handing back an empty grid. Only for Make Time: a reach-out has no activity and
         no natural length, so it gets the calendar's own reading of the week. */
      prefer: mode==='reach' ? null : {
        minutes: showUpPlanMinutes(),
        windows: showUpKindFor(ShowUp.activity).windows,
        label: showUpActivityLabel()
      },
      onPick(startMs, endMs){
        if(!settle()) return;
        const ts=Number(startMs);
        if(String(personId)!==String(ShowUp.personId) || !Number.isFinite(ts)){ showUpResume(); return; }
        // A kept reach-out time closes the sheet on its own, so it never flashes back.
        if(mode==='reach'){ showUpKeepReachTime(ts); return; }
        /* A length the user set by stretching the block on the day is the length of the plan.
           Remembered as chosen by hand so that going back and picking a different activity
           does not quietly overwrite it. */
        const finish=Number(endMs);
        if(Number.isFinite(finish) && finish>ts){
          const minutes=Math.round((finish-ts)/60000);
          if(minutes!==showUpPlanMinutes()) ShowUp.lengthChosenByHand=true;
          ShowUp.minutes=minutes;
        }
        ShowUp.whenTimestamp=ts; ShowUp.draft='';
        showUpRenderPropose();
        showUpResume();
      }
    });
    if(!opened){ settle(); showUpResume(); return false; }
    observer.observe(sheet,{attributes:true,attributeFilter:['class']});
    return true;
  }
  /* The step where a time gets chosen, in both flows. A time is chosen by looking at the
     week, not by typing a date into a box, so this step draws no picker of its own: when
     Hearth can show the calendar it hands the screen straight over, and when it cannot it
     says why. Closing the calendar without choosing returns to the step before this one,
     so nobody is left sitting on a page with nothing on it. */
  function showUpRenderTimeStep(mode, first, note){
    const body=document.getElementById('showUpBody'); if(!body) return;
    const state=showUpCalendarState();
    const reach=mode==='reach';
    const back=`<button type="button" class="showup-back" data-showup="${reach?'back-reach':'back-maketime'}">Back</button>`;
    const openCalendar=`<button type="button" class="showup-option" data-showup="${reach?'reach-open-calendar':'maketime-open-calendar'}"><b>Open your calendar</b><span>Press and hold on the day to hold a time.</span></button>`;
    if(state.visual){
      // Only ever glimpsed: the calendar takes the screen in the same frame. It is here
      // for the one case where the surface refuses to open, so the retry is already drawn.
      body.innerHTML=`<div class="showup-body" role="status">Opening your calendar…</div>
        <div class="showup-actions">${openCalendar}${back}</div>`;
      showUpFadeBody();
      showUpFocus();
      showUpOpenVisualCalendar(mode);
      return;
    }
    let lead='', message=note||'';
    if(state.adapter && state.authorized){
      message=message || `Hearth could not open your calendar just now. Nothing was changed — try again in a moment.`;
      lead=`<div class="showup-actions">${openCalendar}</div>`;
    } else if(state.adapter){
      lead=`<div class="showup-actions"><button type="button" class="showup-option" data-showup="maketime-connect-calendar" data-arg="${esc(mode)}"><b>Use Calendar</b><span>See your week and where a little time could go.</span></button></div>`;
      message=message || 'Choosing a time happens in your calendar. iOS asks for full Calendar access. Hearth reads event times, names, and places, and adds plans you have reviewed — writing who they are with into the event, which travels wherever your calendar syncs.';
    } else {
      message=message || 'Choosing a time happens in your calendar, which is available only in supported iOS builds.';
    }
    body.innerHTML=`<div class="showup-body" role="status">${esc(message)}</div>${lead}
      <div class="showup-actions">${back}</div>`;
    showUpFadeBody();
    showUpFocus(state.adapter && !state.authorized ? '[data-showup="maketime-connect-calendar"]' : '#showUpTitle');
  }
  // Where each flow stands when a time has not been chosen yet — what closing the
  // calendar comes back to, rather than a step whose only purpose was the calendar.
  function showUpStepBeforeTime(mode){
    if(mode==='reach') showUpRenderReachOut(); else showUpRenderMakeTimeActivity();
  }
  function showUpRenderMakeTimeCalendar(){
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(ShowUp.personId)); if(!p) return;
    const first=personFirst(p);
    ShowUp.calendarRequestId++;
    const title=document.getElementById('showUpTitle'); if(title) title.textContent=`Choose a time with ${first}`;
    showUpRenderTimeStep('maketime', first, '');
  }
  async function showUpConnectCalendar(mode){
    const reach=mode==='reach';
    const requestId=++ShowUp.calendarRequestId;
    const personId=ShowUp.personId;
    const body=document.getElementById('showUpBody');
    if(body){ body.innerHTML='<div class="showup-body" role="status">Connecting Calendar…</div>'; showUpFadeBody(); }
    let granted=false;
    try{ granted=!!(await window.hearthCalendar.requestAccess()); }catch(e){}
    if(requestId!==ShowUp.calendarRequestId || String(personId)!==String(ShowUp.personId)) return;
    try{ localStorage.setItem('hearth_calendar_context',granted?'on':'off'); }catch(e){}
    if(granted && typeof window.hearthRecordCalendarScope==='function') window.hearthRecordCalendarScope();
    // Back to the same step the user was on, which now has a calendar to show.
    if(granted){ if(reach) showUpRenderReachWhen(); else showUpRenderMakeTimeCalendar(); return; }
    // Declined. The step redraws itself and says so; the offer to connect is still there
    // if the user changes their mind, and nothing about their calendar was touched.
    showUpRenderTimeStep(mode, personFirst((PEOPLE||[]).find(x=>String(x.id)===String(ShowUp.personId))),
      'Calendar access was not enabled. Nothing was changed.');
  }

  /* ── Propose step ── */
  function showUpRenderPropose(){
    ShowUp.calendarRequestId++;
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(ShowUp.personId)); if(!p) return;
    const first=personFirst(p);
    if(!ShowUp.draft){
      const activity=showUpActivityLabel();
      ShowUp.draft = /call/i.test(activity) ? `Would you be up for a call ${showUpDayPhrase()}?` : `Would you be up for ${/^[aeiou]/i.test(activity)?'an':'a'} ${activity.toLowerCase()} ${showUpDayPhrase()}?`;
    }
    const title=document.getElementById('showUpTitle'); if(title) title.textContent=`Want to ask ${first} about ${showUpDayLabel()}?`;
    const body=document.getElementById('showUpBody'); if(!body) return;
    const hasPhone=!!(p.phone&&String(p.phone).trim());
    const hasEmail=!!(p.email&&String(p.email).trim());
    const composerName=hasPhone?'Messages':'Mail';
    body.innerHTML=`
      <textarea class="he-composer-textarea" id="showUpDraft" data-showup-field="draft" aria-label="Editable message to ${esc(first)}">${esc(ShowUp.draft)}</textarea>
      <div class="showup-actions" style="margin-top:12px">
        ${hasPhone||hasEmail?`<button type="button" class="showup-option" data-showup="propose-open-messages" aria-label="Open ${composerName} with this draft to ${esc(first)}. Nothing sends until you do."><b>Open ${composerName}</b><span>Nothing sends until you do.</span></button>`:''}
        <button type="button" class="showup-option" data-showup="propose-keep-tending" aria-label="Keep this proposal draft in Tending without messaging ${esc(first)}."><b>Keep this in Tending</b><span>Hearth will hold the draft until you're ready.</span></button>
        <button type="button" class="showup-back" data-showup="back-calendar">Choose another time</button>
      </div>`;
    showUpFadeBody();
    showUpFocus();
  }
  function showUpFinalizePropose(alsoOpenMessages){
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(ShowUp.personId)); if(!p) return;
    const draftEl=document.getElementById('showUpDraft'); if(draftEl) ShowUp.draft=draftEl.value;
    const activity=showUpActivityLabel(), dayLabel=showUpDayLabel();
    let pl = ShowUp.rescheduleId ? (PLANS||[]).find(x=>String(x.id)===String(ShowUp.rescheduleId)) : null;
    /* A confirmed plan means someone else agreed to this. Turning it back into an unsent
       proposal is a real thing a person may want — plans change — but it is never
       something Hearth should do as a side effect of the user walking through a few
       screens. Reaching it requires having asked for it by name, which is what
       `rescheduleId` records. Without that, send them to what is already held instead of
       quietly deleting the agreement. `back-choice` no longer routes here for someone with
       an open plan, so this should be unreachable; it stays because the cost of being
       wrong is destroying the strongest thing the user has told Hearth. */
    if(pl && !ShowUp.rescheduleId && (pl.state==='confirmed' || pl.everConfirmed)){
      showUpRenderExistingPlan(pl);
      if(typeof showToast==='function') showToast(`This time with <b>${esc(personFirst(p))}</b> is already agreed. Choose another time to change it.`);
      return;
    }
    if(!pl){
      pl={ id:'su-'+Date.now()+'-'+Math.random().toString(16).slice(2), personId:p.id,
        reasonKind:'show_up', reason:'Chosen during Hearth Gathering.', planned:Date.now(), source:'show_up', careStyle:'one_on_one' };
      PLANS.unshift(pl);
      ShowUp.createdPlanId=pl.id;
    }
    pl.what=`A ${activity.toLowerCase()} proposal for ${dayLabel} is ready.`;
    pl.when=showUpBucketFor(ShowUp.whenTimestamp); pl.whenTimestamp=ShowUp.whenTimestamp; pl.whenLabel=showUpTimeLabel();
    pl.activity=activity; pl.durationMinutes=showUpPlanMinutes(); pl.duration=showUpDurationLabel(showUpPlanMinutes());
    pl.dayLabel=dayLabel; pl.draft=ShowUp.draft;
    pl.planKind='proposal_draft'; pl.proposalPreparedAt=Date.now();
    pl.everConfirmed=false;
    delete pl.confirmedAt;
    delete pl.reflectionPrompted;
    delete pl.reflectionPromptDisposition;
    delete pl.reflectionMeetingHappenedAt;
    delete pl.reflectionMemoryKeptAt;
    setPlanState(pl,'reach_out_later'); saveExtras();
    if(alsoOpenMessages){
      if(p.phone) window.location.href='sms:'+String(p.phone).replace(/[^\d+]/g,'')+'&body='+encodeURIComponent(ShowUp.draft);
      else if(p.email) window.location.href='mailto:'+p.email+'?body='+encodeURIComponent(ShowUp.draft);
    }
    if(typeof renderPeople==='function') renderPeople();
    if(typeof renderHearthPlanner==='function') renderHearthPlanner();
    if(typeof renderTalesLibrary==='function') renderTalesLibrary();
    if(typeof window.hearthForgetSwipeSkip==='function') window.hearthForgetSwipeSkip(p.id);
    ShowUp.rescheduleId=null;
    closeShowUpSheet();
    if(typeof showToast==='function') showToast(`${alsoOpenMessages?`The draft opened in ${p.phone?'Messages':'Mail'}. `:''}Hearth kept the proposal in Tending until you mark it sent.`);
  }

  /* ── Delegated interaction wiring (no inline handlers on new markup) ── */
  function showUpHandleClick(e){
    const el=e.target.closest('[data-showup]'); if(!el) return;
    e.preventDefault();
    const action=el.dataset.showup, arg=el.dataset.arg;
    switch(action){
      case 'choice-reach': showUpRenderReachOut(); break;
      case 'choice-maketime': ShowUp.activity=ShowUp.activity||'Lunch'; showUpRenderMakeTimeActivity(); break;
      // Back leaves a step; it never starts over on someone Hearth is already holding a
      // plan for. For them the existing-plan view is the root of this sheet, so walking
      // back can no longer land on the fresh choice view and quietly turn their plan into
      // a different one. Changing an agreed time stays possible, by name, from there.
      case 'back-choice': showUpRenderChoice(); break;
      case 'reach-message': showUpOpenReach('message'); break;
      case 'reach-call': showUpOpenReach('call'); break;
      case 'reach-email': showUpOpenReach('email'); break;
      case 'reach-when': showUpRenderReachWhen(); break;
      case 'reach-open-calendar': showUpOpenVisualCalendar('reach'); break;
      case 'back-reach': showUpRenderReachOut(); break;
      case 'existing-time': {
        const pl=showUpExistingPlan(ShowUp.personId);
        if(!pl){ showUpRenderChoice(); break; }
        // A plan that already names an activity keeps it and goes back to the calendar;
        // a plain intention only ever needed a moment.
        if(pl.activity){ showUpBeginReschedule(pl); showUpRenderMakeTimeCalendar(); }
        else showUpRenderReachWhen();
        break;
      }
      /* Choosing the activity also chooses how long it takes and which hours it belongs in,
         so nothing else has to be asked. A length the user set by stretching the block is
         theirs and is left alone; otherwise it follows the activity. */
      case 'pick-activity':
        ShowUp.activity=arg;
        if(arg!=='Something else') ShowUp.activityCustom='';
        if(!ShowUp.lengthChosenByHand) ShowUp.minutes=showUpDefaultMinutes();
        showUpRenderMakeTimeActivity({fade:false, focusCustom:arg==='Something else'});
        break;
      case 'maketime-continue': showUpRenderMakeTimeCalendar(); break;
      case 'maketime-connect-calendar': showUpConnectCalendar(arg==='reach'?'reach':'maketime'); break;
      case 'maketime-open-calendar': showUpOpenVisualCalendar('maketime'); break;
      case 'back-maketime': showUpRenderMakeTimeActivity(); break;
      case 'back-calendar': showUpRenderMakeTimeCalendar(); break;
      case 'propose-open-messages': showUpFinalizePropose(true); break;
      case 'propose-keep-tending': showUpFinalizePropose(false); break;
      case 'close': closeShowUpSheet(); break;
    }
  }
  function showUpHandleInput(e){
    const field=e.target.dataset && e.target.dataset.showupField; if(!field) return;
    ShowUp[field]=e.target.value;
  }
  /* Reach out now lives on cards and rows that are re-rendered constantly and that open
     the person when tapped anywhere else. Handled in the capture phase and stopped here,
     so the row underneath never navigates out from under the reach. */
  function heReachOutClick(e){
    const el=e.target.closest && e.target.closest('[data-hearth-reach]');
    if(!el) return;
    e.preventDefault();
    e.stopPropagation();
    window.hearthReachOutNow(el.dataset.hearthReach);
  }
  function showUpBoot(){
    const overlay=document.getElementById('showUpOverlay'); if(overlay) overlay.addEventListener('click', closeShowUpSheet);
    const sheet=document.getElementById('showUpSheet');
    if(sheet){ sheet.addEventListener('click', showUpHandleClick); sheet.addEventListener('input', showUpHandleInput); sheet.addEventListener('change', showUpHandleInput); }
    document.addEventListener('click', heReachOutClick, true);
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', showUpBoot); else showUpBoot();

  /* Show Up opened from the Gathering's yes pile. Swipe-right no longer comes here — it
     records a yes and moves on — but a plan made from the pile is still part of this
     Gathering's run of decisions, so it stays undoable. */
  window.heShowUpFromPileV21=function(personId){
    if(!personId) return;
    window.openShowUpSheet(personId);
    ShowUp.fromSwipeQueue=true;
  };

  /* ── Tending: state-aware actions on the "up next" hero card ── */
  /* A channel the plan itself names. "Call" was a decision the user already made, so
     Reach out now should honour it rather than asking again. Anything else is left open
     and the Show Up sheet offers the ways that genuinely exist for this person. */
  function planNamedChannel(pl){
    const activity=String((pl && pl.activity)||'');
    if(/\bcall\b|\bphone\b/i.test(activity)) return 'call';
    if(/\btext\b|\bmessage\b/i.test(activity)) return 'message';
    return '';
  }
  /* Take the user to the way they decided to show up. A named channel opens directly; a
     plan with no channel opens Show Up at Reach out now, where Call and Send a message
     are one tap away. With no saved number or address there is nothing to open, so this
     goes to the person instead — and says so, rather than promising a reach it cannot
     make. */
  window.hearthReachOutNow=function(planId){
    const pl=(PLANS||[]).find(x=>String(x.id)===String(planId)); if(!pl) return;
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(pl.personId)); if(!p) return;
    const phone=showUpHasPhone(p), email=showUpHasEmail(p);
    if(!phone && !email){ if(typeof openPerson==='function') openPerson(p.id); return; }
    showUpBeginSession(p.id);
    showUpPresent();
    const named=planNamedChannel(pl);
    if(named==='call' && phone) showUpOpenReach('call');
    else if(named==='message' && phone) showUpOpenReach('message');
    else showUpRenderReachOut();
  };
  function heReachOutButton(pl, weight){
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(pl.personId));
    const first=personFirst(p);
    const canReach=showUpHasPhone(p)||showUpHasEmail(p);
    const label=canReach?'Reach out now':'See what Hearth holds';
    const described=canReach?`Reach out to ${first} now`:`See what Hearth holds for ${first}`;
    return `<button type="button" class="btn ${weight}" data-hearth-reach="${esc(pl.id)}" aria-label="${esc(described)}">${esc(label)}</button>`;
  }
  function heShowUpActionsMarkup(pl){
    const state=pl.state||'reach_out_later';
    // A plan that holds an exact moment can be handed to a calendar as a local
    // file. Loose time buckets are still drafts, so they get no calendar offer.
    const calendar=(typeof window.hearthPlanHasExactTime==='function' && window.hearthPlanHasExactTime(pl))
      ? `<button class="btn secondary" onclick="event.stopPropagation();hearthOpenCalendarExport('${esc(pl.id)}')">Review calendar</button>`
      : '';
    // Hearth has just asked what happened. Offering another reach here would be asking
    // the user to try again before they have said how the first one went.
    if(state==='reflection_pending'){
      return `<button class="btn primary" onclick="event.stopPropagation();showReachOutOutcome('${esc(pl.id)}')">What happened?</button>`;
    }
    // Waiting is the other person's turn. Hearth never offers to chase a reply.
    if(state==='waiting_for_reply'){
      return `<span class="t-waiting-status" role="status">Waiting to hear back</span><button class="btn primary" onclick="event.stopPropagation();showReachOutOutcome('${esc(pl.id)}')">They replied</button><button class="btn secondary" onclick="event.stopPropagation();releaseReachOutPlan('${esc(pl.id)}')">Let it rest</button>`;
    }
    if(state==='reach_out_later' && pl.planKind==='proposal_draft'){
      return `<button class="btn primary" onclick="event.stopPropagation();markProposalAsked('${esc(pl.id)}')">I sent the ask</button><button class="btn secondary" onclick="event.stopPropagation();rescheduleProposedPlan('${esc(pl.id)}')">Choose another time</button><button class="btn secondary" onclick="event.stopPropagation();releaseProposedPlan('${esc(pl.id)}')">Let this go</button>`;
    }
    if(state==='awaiting_response' || (state==='elapsed_unconfirmed' && !pl.everConfirmed)){
      return `<button class="btn primary" onclick="event.stopPropagation();confirmProposedPlan('${esc(pl.id)}')">It's confirmed</button><button class="btn secondary" onclick="event.stopPropagation();rescheduleProposedPlan('${esc(pl.id)}')">Choose another time</button><button class="btn secondary" onclick="event.stopPropagation();releaseProposedPlan('${esc(pl.id)}')">Let this go</button>`;
    }
    if(state==='confirmed' || (state==='elapsed_unconfirmed' && pl.everConfirmed)){
      return `${heReachOutButton(pl,'primary')}<button class="btn secondary" onclick="event.stopPropagation();rescheduleProposedPlan('${esc(pl.id)}')">Change plan</button>${calendar}`;
    }
    return `<button class="btn primary" onclick="event.stopPropagation();completePlan('${esc(pl.id)}')">I reached out</button>${heReachOutButton(pl,'secondary')}${calendar}`;
  }
  function enhanceTendingActions(){
    const open=(typeof tendingOpenPlans==='function'?tendingOpenPlans():[]).sort((a,b)=>planSortValue(a)-planSortValue(b));
    const next=open[0];
    if(next && !next.groupActivity){
      const hero=document.querySelector('.t-nudge-card');
      const actions=hero&&hero.querySelector('.t-actions');
      if(actions){ actions.classList.toggle('waiting-actions',next.state==='waiting_for_reply'); actions.innerHTML=heShowUpActionsMarkup(next); }
    }
    const rows=Array.from(document.querySelectorAll('#peopleRest .t-plan-row'));
    open.slice(1).forEach((pl,index)=>{
      const row=rows[index];
      if(!row || pl.groupActivity) return;
      row.classList.add('has-plan-actions');
      const actions=document.createElement('div');
      actions.className=`t-row-actions${pl.state==='waiting_for_reply'?' waiting-actions':''}`;
      actions.innerHTML=heShowUpActionsMarkup(pl);
      row.appendChild(actions);
    });
  }
  const _renderPeopleForShowUp=window.renderPeople;
  if(typeof _renderPeopleForShowUp==='function'){
    window.renderPeople=function(){
      if(typeof checkElapsedPlans==='function') checkElapsedPlans();
      const r=_renderPeopleForShowUp.apply(this,arguments);
      enhanceTendingActions();
      return r;
    };
  }

  /* ── Reflection: first confirm that the time happened, then offer one memory prompt. ── */
  let pendingReflectionPlanId=null;
  function reflectionEligiblePlan(){
    return (PLANS||[]).find(pl=>!pl.groupActivity && pl.state==='elapsed_unconfirmed' && pl.everConfirmed);
  }
  function closePlanReflection(){
    if(typeof closeFollowUp==='function') closeFollowUp();
  }
  function showPlanMemoryQuestion(pl, p){
    const first=personFirst(p);
    const card=document.getElementById('tendingFollowUp');
    if(card){
      card.innerHTML=`<div class="tf-card"><p class="tf-q">Anything from your time with <b>${esc(first)}</b> worth remembering?</p><div class="tf-opts"><button class="tf-btn" onclick="reflectOnPlanRemember('${esc(pl.id)}')">Remember something</button><button class="tf-btn ghost" onclick="reflectOnPlanDismiss('${esc(pl.id)}','dismissed')">Not now</button></div></div>`;
    }
  }
  function maybeReflectOnPlan(){
    if(typeof checkElapsedPlans==='function') checkElapsedPlans();
    const pl=reflectionEligiblePlan(); if(!pl) return;
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(pl.personId)); if(!p) return;
    if(pl.reflectionPromptDisposition==='happened' || pl.reflectionPromptDisposition==='remembering'){
      hhFollowedUp=true;
      showPlanMemoryQuestion(pl,p);
      return;
    }
    pl.reflectionPromptDisposition='shown';
    savePlans();
    hhFollowedUp=true;
    const first=personFirst(p);
    const card=document.getElementById('tendingFollowUp');
    if(card){
      card.innerHTML=`<div class="tf-card"><p class="tf-q">Did your time with <b>${esc(first)}</b> happen?</p><div class="tf-sub">Nothing is assumed.</div><div class="tf-opts"><button class="tf-btn" onclick="reflectOnPlanHappened('${esc(pl.id)}')">Yes</button><button class="tf-btn ghost" onclick="reflectOnPlanDismiss('${esc(pl.id)}','did_not_happen')">Not this time</button><button class="tf-btn ghost" onclick="reflectOnPlanDismiss('${esc(pl.id)}','dismissed')">Not now</button></div></div>`;
    }
  }
  window.reflectOnPlanHappened=function(planId){
    const pl=(PLANS||[]).find(x=>String(x.id)===String(planId)); if(!pl) return;
    const p=(PEOPLE||[]).find(x=>String(x.id)===String(pl.personId)); if(!p) return;
    pl.reflectionMeetingHappenedAt=Date.now();
    pl.reflectionPromptDisposition='happened';
    savePlans();
    /* Saying the time together happened is the clearest evidence Hearth ever gets that
       these two people saw each other, and it was the one confirmation that left the
       clock untouched — so the week after an evening with someone, the Gathering could
       still bring them forward as a thread gone quiet. */
    if(typeof tend==='function'){ tend(p); if(typeof save==='function') save(); }
    showPlanMemoryQuestion(pl,p);
  };
  window.reflectOnPlanRemember=function(planId){
    const pl=(PLANS||[]).find(x=>String(x.id)===String(planId));
    const p=pl && (PEOPLE||[]).find(x=>String(x.id)===String(pl.personId));
    if(!pl || !p || typeof openHearthReview!=='function') return;
    pl.reflectionPromptDisposition='remembering';
    savePlans();
    pendingReflectionPlanId=pl.id;
    closePlanReflection();
    openHearthReview('followup', p.name);
  };
  window.reflectOnPlanDismiss=function(planId, disposition){
    const pl=(PLANS||[]).find(x=>String(x.id)===String(planId));
    if(pl){
      pl.reflectionPromptDisposition=disposition||'dismissed';
      pl.reflectionPrompted=true;
      setPlanState(pl,'completed');
      savePlans();
      if(typeof renderPeople==='function') renderPeople();
    }
    pendingReflectionPlanId=null;
    closePlanReflection();
  };
  // A plan becomes reflected only after the review surface's Keep action adds a memory.
  const _fsKeepForPlanReflection=window.fsKeepPending;
  if(typeof _fsKeepForPlanReflection==='function'){
    window.fsKeepPending=function(){
      const pl=pendingReflectionPlanId && (PLANS||[]).find(x=>String(x.id)===String(pendingReflectionPlanId));
      const p=pl && (PEOPLE||[]).find(x=>String(x.id)===String(pl.personId));
      const before=p&&Array.isArray(p.memories)?p.memories.length:0;
      const result=_fsKeepForPlanReflection.apply(this,arguments);
      const after=p&&Array.isArray(p.memories)?p.memories.length:0;
      if(pl && after>before){
        pl.reflectionMemoryKeptAt=Date.now();
        pl.reflectionPromptDisposition='remembered';
        pl.reflectionPrompted=true;
        setPlanState(pl,'reflected');
        savePlans();
        pendingReflectionPlanId=null;
        if(typeof renderPeople==='function') renderPeople();
      }
      return result;
    };
  }
  const _fsLetGoForPlanReflection=window.fsLetGoPending;
  if(typeof _fsLetGoForPlanReflection==='function'){
    window.fsLetGoPending=function(){
      const pl=pendingReflectionPlanId && (PLANS||[]).find(x=>String(x.id)===String(pendingReflectionPlanId));
      const result=_fsLetGoForPlanReflection.apply(this,arguments);
      if(pl){
        pl.reflectionPromptDisposition='let_go';
        pl.reflectionPrompted=true;
        setPlanState(pl,'completed');
        savePlans();
        if(typeof renderPeople==='function') renderPeople();
      }
      pendingReflectionPlanId=null;
      return result;
    };
  }
  const _closeHearthReviewForPlanReflection=window.closeHearthReview;
  if(typeof _closeHearthReviewForPlanReflection==='function'){
    window.closeHearthReview=function(){
      const pl=pendingReflectionPlanId && (PLANS||[]).find(x=>String(x.id)===String(pendingReflectionPlanId));
      const result=_closeHearthReviewForPlanReflection.apply(this,arguments);
      if(pl){
        pl.reflectionPromptDisposition='dismissed';
        pl.reflectionPrompted=true;
        setPlanState(pl,'completed');
        savePlans();
        if(typeof renderPeople==='function') renderPeople();
      }
      pendingReflectionPlanId=null;
      return result;
    };
  }
  const _maybeFollowUpForShowUp=window.maybeFollowUp;
  if(typeof _maybeFollowUpForShowUp==='function'){
    window.maybeFollowUp=function(){
      _maybeFollowUpForShowUp.apply(this,arguments);
      if(!hhFollowedUp) maybeReflectOnPlan();
    };
  }
})();

/* Canonical Hearth review and memory-first source completion. */
(function(){
  'use strict';
  const q=(selector,root=document)=>root.querySelector(selector);
  const esc=s=>String(s??'').replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));
  const people=()=>window.PEOPLE||[];
  const person=id=>people().find(p=>String(p.id)===String(id));
  const unique=ids=>[...new Set((Array.isArray(ids)?ids:[]).filter(id=>id!==null&&id!==undefined&&id!=='').map(String))];
  const namesFor=ids=>unique(ids).map(id=>person(id)?.name).filter(Boolean);
  const snapshotFor=ids=>unique(ids).map(id=>person(id)).filter(Boolean).map(p=>({id:String(p.id),name:p.name}));
  let pending=null;
  let nextOpenContext=null;
  let activeContext=null;
  let proposalQueue=[];
  let activeProposal=null;
  let returnFocus=null;
  let suppressFocusRestore=false;
  let backgroundState=[];

  function contextFor(mode,personName){
    if((mode==='person'||mode==='followup')&&personName){
      const exact=people().filter(p=>String(p.name).toLocaleLowerCase()===String(personName).toLocaleLowerCase());
      if(exact.length===1){
        const p=exact[0];
        return {personIds:[String(p.id)],participantSnapshot:snapshotFor([p.id]),sourceType:null,sourceId:null,sourceName:p.name,idempotencyKey:null};
      }
    }
    return {personIds:[],participantSnapshot:[],sourceType:null,sourceId:null,sourceName:null,idempotencyKey:null};
  }
  function sourceRecord(context){
    if(!context?.sourceType||context.sourceId==null)return null;
    if(context.sourceType==='plan')return (window.PLANS||[]).find(x=>String(x.id)===String(context.sourceId));
    if(context.sourceType==='event')return (window.EVENTS||[]).find(x=>String(x.id??x.ts)===String(context.sourceId));
    if(context.sourceType==='commitment')return (window.COMMITMENTS||[]).find(x=>String(x.id)===String(context.sourceId));
    return null;
  }
  function sourceCollection(context){
    if(context?.sourceType==='plan')return {items:window.PLANS||[],key:'fireside_plans'};
    if(context?.sourceType==='event')return {items:window.EVENTS||[],key:'fireside_events'};
    if(context?.sourceType==='commitment')return {items:window.COMMITMENTS||[],key:'fireside_commitments'};
    return null;
  }
  function verifiedSourceMutation(context,mutate){
    const source=sourceRecord(context),collection=sourceCollection(context);
    if(!source||!collection)return true;
    const before=JSON.stringify(source);
    mutate(source);
    const serialized=JSON.stringify(collection.items);
    try{
      if(window.hearthSafeSet(collection.key,serialized)===false||localStorage.getItem(collection.key)!==serialized)throw new Error('Source write failed.');
      return true;
    }catch(error){
      const restored=JSON.parse(before);Object.keys(source).forEach(key=>delete source[key]);Object.assign(source,restored);
      return false;
    }
  }
  function finishSource(context,memory){
    const now=Date.now();
    return verifiedSourceMutation(context,source=>{
      if(context.sourceType==='plan'){
        source.reflectionMemoryKeptAt=now;source.reflectionPromptDisposition='remembered';source.reflectionPrompted=true;source.memoryId=memory.id;
        if(typeof setPlanState==='function')setPlanState(source,'reflected');else{source.state='reflected';source.done=true;}
      }else if(context.sourceType==='event'){
        source.reflected=true;source.reflectedAt=now;source.reflectionDisposition='remembered';source.memoryId=memory.id;
      }else if(context.sourceType==='commitment'){
        source.status='closed';source.closed=now;source.completedAt=now;source.outcome='remembered';source.memoryId=memory.id;
      }
    });
  }
  function dismissSource(context,disposition='let_go'){
    const now=Date.now();
    return verifiedSourceMutation(context,source=>{
      if(context.sourceType==='plan'){
        source.reflectionPromptDisposition=disposition;source.reflectionPrompted=true;
        if(typeof setPlanState==='function')setPlanState(source,'completed');else{source.state='completed';source.done=true;}
      }else if(context.sourceType==='event'){
        source.reflected=true;source.reflectedAt=now;source.reflectionDisposition=disposition;
      }else if(context.sourceType==='commitment'){
        source.status='closed';source.closed=now;source.completedAt=now;source.outcome=disposition;
      }
    });
  }
  function focusHeading(){requestAnimationFrame(()=>q('#fsConfirmHeading')?.focus());}
  /* The review is a body-level sheet. Everything behind it becomes inert while the
     scrim remains available as a conventional dismissal target. */
  function captureBackgroundSiblings(){
    const capture=q('#hearthCapture');
    const groups=[];
    for(let el=capture; el&&el!==document.body; el=el.parentElement){
      if(!el.parentElement) break;
      /* The hearth is exempt alongside the scrim: it is not background, it is the way to
         speak, and it is meant to be reachable from in front of this sheet as much as from
         anywhere else. */
      groups.push([...el.parentElement.children].filter(sibling=>sibling!==el&&sibling.id!=='overlay'&&sibling.id!=='hearthDock'&&sibling.tagName!=='SCRIPT'));
    }
    return groups.flat();
  }
  function setBackgroundInert(open){
    const capture=q('#hearthCapture');if(!capture?.parentElement)return;
    if(open){
      backgroundState=captureBackgroundSiblings().map(el=>({el,inert:!!el.inert,aria:el.getAttribute('aria-hidden')}));
      backgroundState.forEach(item=>{item.el.inert=true;item.el.setAttribute('aria-hidden','true');});
      capture.setAttribute('aria-hidden','false');
      document.body.classList.add('hearth-capture-open');
    }else{
      backgroundState.forEach(item=>{item.el.inert=item.inert;if(item.aria===null)item.el.removeAttribute('aria-hidden');else item.el.setAttribute('aria-hidden',item.aria);});
      backgroundState=[];capture.setAttribute('aria-hidden','true');
      document.body.classList.remove('hearth-capture-open');
    }
  }
  function trapHearthReviewFocus(event){
    const fire=q('#hearthCapture');if(event.key!=='Tab'||!fire?.classList.contains('show'))return;
    /* Rendered, not merely un-hidden. Asking each element for its own display misses a
       hidden ancestor — the composer's own fields kept counting as focusable while the
       block containing them was closed, so Tab handed focus to something invisible and
       escaped the dialog. */
    const focusable=[...fire.querySelectorAll('button,input,textarea,select,[tabindex]')].filter(el=>!el.disabled&&el.getAttribute('tabindex')!=='-1'&&!el.closest('[hidden]')&&el.getClientRects().length>0);
    if(!focusable.length){event.preventDefault();fire.focus();return;}
    const first=focusable[0],last=focusable[focusable.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }
  document.addEventListener('keydown',trapHearthReviewFocus);
  function ownershipMarkup(context){
    const ids=unique(context.personIds);
    if(ids.length===1&&context.associationSuggested){
      const name=person(ids[0])?.name||'this person';
      return `<fieldset class="fs-destination" id="fsDestination"><legend>Where should this memory live?</legend>
        <label class="fs-radio-option"><input type="radio" name="fsDestination" value="person" onchange="fsDestinationChanged()"><span><b>${esc(name)}’s Memory Book</b><small>Hearth noticed the name in what you shared. You decide whether it belongs here.</small></span></label>
        <label class="fs-radio-option"><input type="radio" name="fsDestination" value="weekly" onchange="fsDestinationChanged()"><span><b>This week’s memories</b><small>Keep it without attaching it to a person.</small></span></label>
      </fieldset>`;
    }
    if(ids.length===1)return `<div class="fs-confirm-destination"><b>For ${esc(person(ids[0])?.name||'this person')}’s Memory Book</b><span>Private in your Hearth.</span></div>`;
    if(!ids.length)return `<div class="fs-confirm-destination"><b>For this week’s memories</b><span>Private in your Hearth.</span></div>`;
    const names=namesFor(ids).map(name=>name.split(' ')[0]);
    return `<fieldset class="fs-destination" id="fsDestination"><legend>Where should this memory live?</legend>
      <label class="fs-radio-option"><input type="radio" name="fsDestination" value="group" onchange="fsDestinationChanged()"><span><b>Group Memory</b><small>Connected to ${esc(names.join(', '))}. Private in your Hearth and not shared with attendees.</small></span></label>
      <label class="fs-radio-option"><input type="radio" name="fsDestination" value="person" aria-controls="fsAttendees" aria-expanded="false" onchange="fsDestinationChanged()"><span><b>One person’s Memory Book</b><small>Choose whose book this belongs in.</small></span></label>
      <fieldset class="fs-attendees" id="fsAttendees" hidden><legend>Choose one person</legend>${ids.map(id=>`<label class="fs-radio-option"><input type="radio" name="fsAttendee" value="${esc(id)}" onchange="fsDestinationChanged()"><span>${esc(person(id)?.name||'Attendee')}</span></label>`).join('')}</fieldset>
    </fieldset>`;
  }
  function keepReady(){
    if(!pending)return false;
    const ids=unique(pending.context.personIds);
    if(ids.length===1&&pending.context.associationSuggested)return !!q('input[name="fsDestination"]:checked');
    if(ids.length<2)return true;
    const destination=q('input[name="fsDestination"]:checked')?.value;
    if(destination==='group')return true;
    if(destination==='person')return !!q('input[name="fsAttendee"]:checked');
    return false;
  }
  function renderConfirm(){
    const ref=q('#fsReflect');if(!ref||!pending)return;
    const low=`Hearth couldn’t shape a suggestion. Your words are still here — edit them or keep them as they are.`;
    const needsChoice=unique(pending.context.personIds).length>1||!!pending.context.associationSuggested;
    ref.innerHTML=`<div class="fs-confirm-card" role="group" aria-labelledby="fsConfirmHeading">
      <div class="fs-confirm-kicker">Hearth heard you</div>
      <div class="fs-confirm-title" id="fsConfirmHeading" tabindex="-1">Keep this memory?</div>
      <div class="fs-suggested-label" id="fsSuggestedLabel">Suggested memory</div>
      <div class="fs-suggested-memory" id="fsSuggestedMemory" role="group" aria-labelledby="fsSuggestedLabel">${esc(pending.suggestion)}</div>
      <div class="fs-confirm-provenance">Based only on what you just shared.</div>
      ${pending.interpretation.lowConfidence?`<div class="fs-confirm-copy low-confidence">${esc(low)}</div>`:''}
      ${ownershipMarkup(pending.context)}
      <div class="fs-confirm-privacy">${needsChoice?'Choose a private destination before keeping this memory.':'Keep saves this visible memory privately in your Hearth. Nothing is shared with anyone.'}</div>
      <div class="fs-confirm-actions"><button class="fs-keep" id="fsKeepButton" onclick="fsKeepPending()" ${needsChoice?'disabled aria-disabled="true" aria-describedby="fsKeepHelp"':''}>Keep</button><button class="fs-letgo" onclick="fsEditPending()">Edit</button><button class="fs-letgo" onclick="fsLetGoPending()">Let go</button></div>
      <div class="fs-confirm-help" id="fsKeepHelp">${needsChoice?'Choose where this memory should live before keeping it.':''}</div>
      <div class="fs-confirm-status" id="fsConfirmStatus" aria-live="polite"></div>
    </div>`;
    ref.classList.add('show');focusHeading();
  }
  function showConfirm(raw,source){
    let context=activeContext||contextFor(fsMode,fsPersonName);
    const interpretation=window.hearthInterpretMemory(raw,context);
    if(!unique(context.personIds).length&&interpretation.selectedPersonIds.length===1){
      context={...context,personIds:interpretation.selectedPersonIds,participantSnapshot:snapshotFor(interpretation.selectedPersonIds),associationSuggested:true};
    }
    pending={raw:String(raw||''),suggestion:interpretation.suggestion,source:source||'text',context,interpretation};
    window.__hearthLastPending=pending;
    const fire=q('#hearthCapture');if(fire){fire.classList.remove('recording','processing');fire.classList.add('confirming');}
    setHearthCaptureStage('review');
    const rest=q('#fsRest');if(rest)rest.textContent='';
    const tell=q('#fsTell');if(tell)tell.classList.remove('recording');
    const label=q('#fsTellLabel');if(label)label.textContent='Review memory';
    renderConfirm();
  }
  function destination(){
    const ids=unique(pending.context.personIds);
    if(ids.length===1&&pending.context.associationSuggested){
      const choice=q('input[name="fsDestination"]:checked')?.value;
      if(choice==='person')return {scope:'person',personIds:ids,participantSnapshot:snapshotFor(ids)};
      if(choice==='weekly')return {scope:'weekly',personIds:[],participantSnapshot:[]};
      return null;
    }
    if(ids.length===1)return {scope:'person',personIds:ids,participantSnapshot:snapshotFor(ids)};
    if(!ids.length)return {scope:'weekly',personIds:[],participantSnapshot:[]};
    const choice=q('input[name="fsDestination"]:checked')?.value;
    if(choice==='group')return {scope:'group',personIds:ids,participantSnapshot:pending.context.participantSnapshot?.length?pending.context.participantSnapshot:snapshotFor(ids)};
    const attendee=q('input[name="fsAttendee"]:checked')?.value;
    return attendee?{scope:'person',personIds:[attendee],participantSnapshot:snapshotFor([attendee])}:null;
  }
  function savedCard(memory){
    const ref=q('#fsReflect');if(!ref)return;
    const label=memory.scope==='group'?'Group Memory':memory.personIds.length===1?`${person(memory.personIds[0])?.name?.split(' ')[0]||'Their'}'s Memory Book`:'this week';
    const privacy=memory.scope==='group'?'Its attendee associations stay private in your Hearth and are not shared.':'It stays private in your Hearth.';
    const nextLabel=proposalQueue.length?'Review details':'Done';
    ref.innerHTML=`<div class="fs-confirm-card saved" role="group" aria-labelledby="fsConfirmHeading"><div class="fs-confirm-kicker">Kept privately</div><div class="fs-confirm-title" id="fsConfirmHeading" tabindex="-1">Memory saved.</div><div class="fs-confirm-copy">Saved to ${esc(label)}. ${esc(privacy)}</div><div class="fs-confirm-actions"><button class="fs-keep" onclick="fsNextAfterSave()">${nextLabel}</button><button class="fs-letgo" onclick="fsStartNewReflection()">New reflection</button></div><div class="fs-confirm-status" aria-live="polite">The memory was saved.</div></div>`;
    ref.classList.add('show');focusHeading();
  }
  function renderProposal(){
    activeProposal=proposalQueue.shift()||null;
    if(!activeProposal){window.closeHearthReview();return;}
    const ref=q('#fsReflect');if(!ref)return;
    if(activeProposal.type==='person'){
      ref.innerHTML=`<div class="fs-confirm-card" role="group" aria-labelledby="fsConfirmHeading"><div class="fs-confirm-kicker">One separate suggestion</div><div class="fs-confirm-title" id="fsConfirmHeading" tabindex="-1">Add someone to My Folks?</div><div class="fs-confirm-copy">Hearth noticed a possible name. This is only a suggestion.</div><label class="fs-suggested-label" for="fsProposalInput">Name</label><input class="fs-suggestion-textarea" id="fsProposalInput" value="${esc(activeProposal.name)}"><div class="fs-confirm-actions"><button class="fs-keep" onclick="fsAcceptProposal()">Continue</button><button class="fs-letgo" onclick="fsEditProposal()">Edit</button><button class="fs-letgo" onclick="fsDismissProposal()">Not now</button></div></div>`;
    }else{
      const recipient=person(unique(activeProposal.personIds||[])[0])?.name||'this person';
      const whens=['Today','Tonight','Tomorrow','This week','This weekend','Next week','Someday'];
      ref.innerHTML=`<div class="fs-confirm-card" role="group" aria-labelledby="fsConfirmHeading"><div class="fs-confirm-kicker">One separate suggestion</div><div class="fs-confirm-title" id="fsConfirmHeading" tabindex="-1">Keep a Tending follow-up?</div><div class="fs-confirm-copy">For ${esc(recipient)}. Nothing will be added unless you choose to keep it.</div><label class="fs-suggested-label" for="fsProposalInput">Suggested follow-up</label><textarea class="fs-suggestion-textarea" id="fsProposalInput">${esc(activeProposal.text)}</textarea><label class="fs-suggested-label" for="fsProposalWhen">When</label><select class="fs-suggestion-select" id="fsProposalWhen">${whens.map(when=>`<option ${when===(activeProposal.when||'This week')?'selected':''}>${when}</option>`).join('')}</select><div class="fs-confirm-actions"><button class="fs-keep" onclick="fsAcceptProposal()">Keep in Tending</button><button class="fs-letgo" onclick="fsEditProposal()">Edit</button><button class="fs-letgo" onclick="fsDismissProposal()">Not now</button></div></div>`;
    }
    focusHeading();
  }

  window.fsDestinationChanged=function(){
    const destination=q('input[name="fsDestination"]:checked')?.value;
    const attendees=q('#fsAttendees');if(attendees)attendees.hidden=destination!=='person';
    const personChoice=q('input[name="fsDestination"][value="person"]');if(personChoice)personChoice.setAttribute('aria-expanded',destination==='person'?'true':'false');
    const button=q('#fsKeepButton'),help=q('#fsKeepHelp');const ready=keepReady();
    if(button){button.disabled=!ready;button.setAttribute('aria-disabled',ready?'false':'true');if(ready)button.removeAttribute('aria-describedby');else button.setAttribute('aria-describedby','fsKeepHelp');}
    if(help)help.textContent=ready?'Keep will save the visible text to the selected private destination.':'Choose where this memory should live before keeping it.';
  };
  window.fsEditPending=function(){
    if(!pending||pending.persistedMemory)return;
    const visible=q('#fsSuggestedMemory')?.textContent??pending.suggestion;pending.suggestion=visible;
    const card=q('#fsReflect .fs-confirm-card');if(!card)return;
    const current=q('#fsSuggestedMemory');if(current){const ta=document.createElement('textarea');ta.id='fsSuggestedMemory';ta.className='fs-suggestion-textarea';ta.setAttribute('aria-labelledby','fsSuggestedLabel');ta.value=visible;current.replaceWith(ta);}
    q('.fs-confirm-actions',card).innerHTML=`<button class="fs-keep" id="fsKeepButton" onclick="fsKeepPending()" ${keepReady()?'':'disabled aria-disabled="true" aria-describedby="fsKeepHelp"'}>Keep</button><button class="fs-letgo" onclick="fsLetGoPending()">Let go</button>`;
    requestAnimationFrame(()=>q('#fsSuggestedMemory')?.focus());
  };
  function finishPendingSave(memory,target){
    const inferredWeekly=pending.context.associationSuggested&&target.scope==='weekly';
    proposalQueue=[...(pending.interpretation.proposals||[])].filter(proposal=>!(inferredWeekly&&proposal.type==='followup'));
    activeContext=null;
    pending=null;window.__hearthLastPending=null;
    const input=q('#fsText');if(input)input.value='';
    if(typeof renderPeople==='function')renderPeople();if(typeof renderTalesLibrary==='function')renderTalesLibrary();if(typeof renderHearth==='function')renderHearth();
    savedCard(memory);return memory;
  }
  window.fsKeepPending=function(){
    if(!pending)return null;
    if(pending.persistedMemory){
      const memory=pending.persistedMemory,target=pending.persistedTarget;
      if(!finishSource(pending.context,memory)){
        const status=q('#fsConfirmStatus');if(status)status.textContent='The memory is safe. Hearth still couldn’t finish the original reflection.';
        return null;
      }
      return finishPendingSave(memory,target);
    }
    const target=destination();if(!target){window.fsDestinationChanged();return null;}
    const editor=q('#fsSuggestedMemory');const visible=editor&&'value' in editor?editor.value:editor?.textContent;
    pending.suggestion=String(visible??pending.suggestion).trim();
    if(!pending.suggestion){
      const status=q('#fsConfirmStatus');if(status)status.textContent='Nothing was saved. Add a few words before keeping this memory.';
      editor?.focus();return null;
    }
    const sourceKey=pending.context.idempotencyKey||null;
    const memory=window.createMemory({text:pending.suggestion,source:pending.source,kind:'memory',tone:'good',detailed:true,...target,sourceContext:pending.context.sourceType?{type:pending.context.sourceType,id:String(pending.context.sourceId),name:pending.context.sourceName||null}:null,idempotencyKey:sourceKey});
    if(!memory){
      const status=q('#fsConfirmStatus');if(status)status.textContent='Nothing was saved. Your words are still here — try Keep again.';
      const help=q('#fsKeepHelp');if(help)help.textContent='Hearth couldn’t save this memory. Nothing was saved.';
      return null;
    }
    if(!finishSource(pending.context,memory)){
      pending.persistedMemory=memory;pending.persistedTarget=target;
      const status=q('#fsConfirmStatus');if(status)status.textContent='The memory was saved, but the original reflection is still open. Try Keep again to finish it.';
      const actions=q('#fsReflect .fs-confirm-actions');if(actions)actions.innerHTML=`<button class="fs-keep" onclick="fsKeepPending()">Try finishing</button><button class="fs-letgo" onclick="fsClosePartialMemory()">Done for now</button>`;
      const help=q('#fsKeepHelp');if(help)help.textContent='Your saved memory will not be changed. Try finishing only retries the original reflection.';
      return null;
    }
    return finishPendingSave(memory,target);
  };
  window.fsLetGoPending=function(){
    if(pending?.persistedMemory){window.fsClosePartialMemory();return;}
    if(pending)dismissSource(pending.context,'let_go');
    activeContext=null;pending=null;proposalQueue=[];activeProposal=null;window.__hearthLastPending=null;
    const input=q('#fsText');if(input)input.value='';
    const ref=q('#fsReflect');if(ref){ref.innerHTML=`<div class="fs-confirm-card" role="group" aria-labelledby="fsConfirmHeading"><div class="fs-confirm-kicker">Let go</div><div class="fs-confirm-title" id="fsConfirmHeading" tabindex="-1">Nothing was saved.</div><div class="fs-confirm-copy">Your words were cleared from this reflection.</div><div class="fs-confirm-actions"><button class="fs-keep" onclick="closeHearthReview()">Close</button><button class="fs-letgo" onclick="fsStartNewReflection()">Write another</button></div><div class="fs-confirm-status" aria-live="polite">Nothing was saved.</div></div>`;ref.classList.add('show');}
    focusHeading();
  };
  window.fsClosePartialMemory=function(){window.closeHearthReview();};
  window.fsStartNewReflection=function(){const origin=returnFocus;suppressFocusRestore=true;window.closeHearthReview();suppressFocusRestore=false;window.openHearthReview('day',null);returnFocus=origin;};
  window.fsNextAfterSave=function(){if(proposalQueue.length)renderProposal();else window.closeHearthReview();};
  window.fsEditProposal=function(){q('#fsProposalInput')?.focus();};
  window.fsDismissProposal=function(){renderProposal();};
  window.fsAcceptProposal=function(){
    if(!activeProposal)return;
    const value=(q('#fsProposalInput')?.value||'').trim();if(!value){q('#fsProposalInput')?.focus();return;}
    if(activeProposal.type==='person'){
      if(!people().some(p=>String(p.name).toLocaleLowerCase()===value.toLocaleLowerCase())){
        const draft={...activeProposal,name:value};
        activeProposal=null;proposalQueue=[];
        window.HearthCapture?.openPersonDraft(draft);
        return;
      }
    }else{
      const ids=unique(activeProposal.personIds||[]);const p=ids.length===1?person(ids[0]):null;
      if(p){
        const when=q('#fsProposalWhen')?.value||activeProposal.when||'Someday';
        const plan={id:'local-followup-'+Date.now(),personId:p.id,what:value,when,planned:Date.now(),source:'local_interpretation',planKind:'voice_follow_up',reasonKind:'voice_follow_up',reason:'Kept after reviewing a local Hearth suggestion.',careStyle:'one_on_one'};
        PLANS.unshift(plan);
        if(typeof setPlanState==='function')setPlanState(plan,'reach_out_later');else{plan.state='reach_out_later';plan.done=false;}
        if(typeof saveExtras==='function')saveExtras();
        if(typeof renderPeople==='function')renderPeople();
      }
    }
    renderProposal();
  };

  const baseOpen=window.openHearthReview;
  window.openHearthReview=function(mode,personName){
    const current=document.activeElement,fire=q('#hearthCapture');
    if(current&&current!==document.body&&!fire?.contains(current))returnFocus=current;
    const context=nextOpenContext||contextFor(mode||'day',personName||null);
    nextOpenContext=null;activeContext=context;
    const result=typeof baseOpen==='function'?baseOpen.apply(this,arguments):undefined;
    pending=null;proposalQueue=[];activeProposal=null;
    const ref=q('#fsReflect');if(ref){ref.classList.remove('show');ref.innerHTML='';}
    setBackgroundInert(true);
    return result;
  };
  window.openHearthReviewForSource=function(context){nextOpenContext={...context,personIds:unique(context.personIds||[]),participantSnapshot:context.participantSnapshot||snapshotFor(context.personIds||[])};return window.openHearthReview('followup',context.sourceName||context.groupName||null);};
  window.closeHearthReview=function(){
    if(activeContext?.sourceType&&!pending?.persistedMemory)dismissSource(activeContext,'dismissed');
    const fire=q('#hearthCapture');if(fire)fire.classList.remove('show','recording','processing','confirming','has-reflection');
    if(fire)fire.setAttribute('aria-hidden','true');
    q('#overlay')?.classList.remove('show');
    setHearthCaptureStage(null);
    activeContext=null;nextOpenContext=null;pending=null;proposalQueue=[];activeProposal=null;window.__hearthLastPending=null;
    setBackgroundInert(false);
    const origin=returnFocus;returnFocus=null;
    if(!suppressFocusRestore&&origin&&document.contains(origin))requestAnimationFrame(()=>origin.focus());
    window.syncHiddenStates?.();
  };
  window.hearthReviewCapture=function(text,source){showConfirm(String(text||''),source||'text');};
  window.fsPrimary=function(){
    if(pending)return;
    const text=(q('#fsText')?.value||'').trim();
    if(text){showConfirm(text,'text');return;}
    const rest=q('#fsRest');if(rest)rest.textContent='Add a few words before reviewing this memory.';
    q('#fsText')?.focus();
  };

  function groupContext(type,source){
    let ids=unique(source.personIds||source.peopleIds||source.people||[]);
    if(!ids.length&&source.groupKey)ids=people().filter(p=>p.cat===source.groupKey).map(p=>String(p.id));
    const sourceId=String(source.id??source.ts);const existingSnapshot=Array.isArray(source.participantSnapshot)?source.participantSnapshot:[];
    return {sourceType:type,sourceId,sourceName:source.groupName||source.name||source.personName||'your time together',groupName:source.groupName||source.name||source.personName||'your time together',groupKey:source.groupKey||null,personIds:ids,participantSnapshot:existingSnapshot.length?existingSnapshot:snapshotFor(ids),idempotencyKey:`memory:${type}:${sourceId}`};
  }
  window.rememberGroupPlan=function(planId){const plan=(PLANS||[]).find(x=>String(x.id)===String(planId));if(!plan)return;plan.reflectionPromptDisposition='remembering';savePlans();window.openHearthReviewForSource(groupContext('plan',plan));};
  window.leaveGroupPlan=function(planId){const plan=(PLANS||[]).find(x=>String(x.id)===String(planId));if(!plan)return;dismissSource(groupContext('plan',plan),'left_be');if(typeof renderPeople==='function')renderPeople();};
  window.rememberEvent=function(eventId){const event=(EVENTS||[]).find(x=>String(x.id??x.ts)===String(eventId));if(event)window.openHearthReviewForSource(groupContext('event',event));};
  window.leaveEvent=function(eventId){const event=(EVENTS||[]).find(x=>String(x.id??x.ts)===String(eventId));if(!event)return;dismissSource(groupContext('event',event),'left_be');if(typeof renderHearth==='function')renderHearth();};
  window.rememberGroupCommitment=function(id){const commitment=(COMMITMENTS||[]).find(x=>String(x.id)===String(id));if(commitment)window.openHearthReviewForSource(groupContext('commitment',commitment));};
  window.leaveGroupCommitment=function(id){const commitment=(COMMITMENTS||[]).find(x=>String(x.id)===String(id));if(!commitment)return;dismissSource(groupContext('commitment',commitment),'left_be');if(typeof renderHearth==='function')renderHearth();};
  window.reflectOnPlanRemember=function(planId){
    const plan=(PLANS||[]).find(x=>String(x.id)===String(planId));if(!plan)return;
    const p=person(plan.personId);if(!p)return;
    plan.reflectionPromptDisposition='remembering';savePlans();
    if(typeof closeFollowUp==='function')closeFollowUp();
    window.openHearthReviewForSource({sourceType:'plan',sourceId:String(plan.id),sourceName:p.name,personIds:[String(p.id)],participantSnapshot:snapshotFor([p.id]),idempotencyKey:`memory:plan:${plan.id}`});
  };

  const baseComplete=window.completePlan;
  window.completePlan=function(planId){
    const plan=(PLANS||[]).find(x=>String(x.id)===String(planId));
    if(!plan||!plan.groupActivity)return typeof baseComplete==='function'?baseComplete.apply(this,arguments):undefined;
    if(!plan.reflectionMeetingHappenedAt){
      const ids=unique(plan.personIds||plan.peopleIds||plan.people||[]);
      const participants=ids.length?ids.map(id=>person(id)).filter(Boolean):(plan.groupKey?people().filter(p=>p.cat===plan.groupKey):[]);
      if(!Array.isArray(plan.participantSnapshot)||!plan.participantSnapshot.length)plan.participantSnapshot=participants.map(p=>({id:String(p.id),name:p.name}));
      if(!ids.length&&participants.length)plan.personIds=participants.map(p=>p.id);
      participants.forEach(p=>{if(typeof tend==='function')tend(p);});
      if(participants.length&&typeof save==='function')save();
    }
    plan.reflectionPromptDisposition='feedback_pending';plan.reflectionMeetingHappenedAt=Date.now();savePlans();
    if(typeof renderPeople==='function')renderPeople();
  };
  function groupFeedbackMarkup(plan){const name=plan.groupName||CATEGORIES[plan.groupKey]||'your time together';return `<div class="checkin-q">Anything from <b>${esc(name)}</b> worth remembering?</div><div class="checkin-opts"><button class="ci-btn good" onclick="event.stopPropagation();rememberGroupPlan('${esc(plan.id)}')">Remember something</button><button class="ci-btn" onclick="event.stopPropagation();leaveGroupPlan('${esc(plan.id)}')">Leave it be</button></div>`;}
  function enhanceGroupFeedback(){
    const open=(typeof tendingOpenPlans==='function'?tendingOpenPlans():[]).sort((a,b)=>planSortValue(a)-planSortValue(b));
    const hero=q('#people .t-nudge-card');if(hero&&open[0]?.groupActivity&&['feedback_pending','remembering'].includes(open[0].reflectionPromptDisposition)){const actions=q('.t-actions',hero);if(actions){actions.classList.add('checkin');actions.innerHTML=groupFeedbackMarkup(open[0]);}}
    [...document.querySelectorAll('#peopleRest .t-plan-row')].forEach((row,index)=>{const plan=open[index+1];if(plan?.groupActivity&&['feedback_pending','remembering'].includes(plan.reflectionPromptDisposition)){row.onclick=null;row.insertAdjacentHTML('beforeend',`<div class="t-row-actions checkin">${groupFeedbackMarkup(plan)}</div>`);}});
  }
  const baseRenderPeople=window.renderPeople;
  window.renderPeople=function(){const result=baseRenderPeople?.apply(this,arguments);enhanceGroupFeedback();return result;};
  if(typeof renderPeople==='function')renderPeople();
})();

/* ── The hearth as the realtime agent control ──
   Hold to begin, tap to finish. It operates over the current screen and never navigates
   or falls back to the retired local capture path. */
(function(){
  const HOLD_MS = 350;
  const spark = document.getElementById('navSpark');
  if(!spark) return;

  let holdTimer = null;
  let started = false;      // did this press cross the hold threshold?
  let pointerRun = 0;       // when the last pointer gesture resolved

  const listening = () => !!window.HearthAgent?.isActive?.();
  const toggleAgent = () => window.HearthAgent?.toggle?.({origin:'in_app_quick_action'});
  /* Whether there is a voice to reach at all. Per the 2026-08-03 decision the transport
     is supplied by whoever deploys Hearth, so absent is the normal resting state, and
     per 2026-08-01 an absent transport opens no substitute UI. Neither decision asks the
     spark to route a person through two dead ends to find that out: a tap used to answer
     "Hold the hearth to talk", and the hold it invited then answered "not available".
     When there is nothing to hold, the first answer is the true one. */
  const voiceReachable = () => { try{ return window.HearthAgent?.isAvailable?.() !== false; }catch(e){ return true; } };
  /* A transport is configured but this user has not agreed to it yet. That is a question,
     not a failure, and it is asked before any audio is captured rather than after. */
  const needsConsent = () => { try{ return !!window.HearthAgent?.needsConsent?.(); }catch(e){ return false; } };
  const askConsent = () => { if(typeof window.openRealtimeConsentSheet === 'function') window.openRealtimeConsentSheet(); };
  const buzz = () => { try{ window.dispatchEvent(new CustomEvent('hearth:native-feedback',{detail:{kind:'light'}})); }catch(e){} };

  /* A hold outlasts iOS's own long-press threshold, so WebKit may already have begun
     selecting the bar underneath before the recording starts. A live selection turns the
     next tap into a dismissal, which is what left My Folks, the spark, and Tales dead
     after speaking. Drop anything selected as each gesture resolves. */
  function dropStraySelection(){
    try{
      const selection = window.getSelection && window.getSelection();
      if(selection && !selection.isCollapsed) selection.removeAllRanges();
    }catch(e){}
  }

  function clearHold(){
    if(holdTimer) clearTimeout(holdTimer);
    holdTimer = null;
    spark.classList.remove('holding');
  }

  // Reaching the threshold is itself the confirmation — the recording begins under the
  // user's finger rather than waiting for them to let go.
  function beginHold(){
    if(listening()) return;              // already recording: this press can only be a tap
    // Asking comes before listening, never after. The hold is not armed until there is an
    // answer, so no audio is captured on the press that raised the question.
    if(needsConsent()) return;
    started = false;
    spark.classList.add('holding');
    holdTimer = setTimeout(()=>{
      holdTimer = null;
      started = true;
      buzz();
      void toggleAgent();
    }, HOLD_MS);
  }

  function endHold(){
    const crossed = started;
    clearHold();
    started = false;
    pointerRun = Date.now();
    dropStraySelection();
    if(crossed) return;                  // recording already began on the threshold
    if(listening()){ void toggleAgent(); return; }
    if(needsConsent()){ askConsent(); return; }
    // A tap when there is nothing to hold goes straight to the agent, which announces the
    // unavailable state truthfully through the existing visible/live status. Only when a
    // voice is actually reachable is "hold" the useful thing to say.
    if(!voiceReachable()){ void toggleAgent(); return; }
    if(typeof showToast === 'function') showToast('Hold the hearth to talk.');
  }

  spark.addEventListener('pointerdown', e => { if(e.button === 0 || e.pointerType !== 'mouse') beginHold(); });
  spark.addEventListener('pointerup', endHold);
  spark.addEventListener('pointercancel', () => { clearHold(); started = false; pointerRun = Date.now(); dropStraySelection(); });
  spark.addEventListener('pointerleave', () => { if(holdTimer) { clearHold(); started = false; } });
  spark.addEventListener('contextmenu', e => e.preventDefault());
  /* The one place a preventDefault is worth its cost. It tells WebKit not to run any of
     its own gestures for this touch, which is what raises the magnifier mid-hold. Pointer
     events are unaffected, and the click handler below still fires for keyboards and
     VoiceOver, which never send touches. */
  spark.addEventListener('touchstart', e => e.preventDefault(), {passive:false});

  /* Assistive tech and keyboards activate a button; they cannot hold one. For them the
     spark stays a plain toggle, so voice capture never becomes gesture-only. A click that
     merely follows a pointer gesture we already handled is ignored. */
  spark.addEventListener('click', e => {
    e.preventDefault();
    if(Date.now() - pointerRun < 700) return;
    if(needsConsent()){ askConsent(); return; }
    void toggleAgent();
  });
})();

/* ── Agreeing to speak to Hearth ──
   The one question configuration cannot answer for the user. Asked the first time they
   reach for the hearth with a transport present, and remembered by consent version, so a
   wider promise asks again and an unchanged one never does.

   Deliberately the same .reach-prompt presentation as the other confirm sheets rather
   than a new modal system: same overlay, same inert treatment of the shell behind it,
   same Escape and focus-trap behaviour. */
(function(){
  let returnFocus = null;
  let hiddenEls = [];
  function toggleInert(hide){
    if(hide){
      hiddenEls = Array.from(document.querySelectorAll('.screen, nav.navbar'));
      hiddenEls.forEach(el=>{
        el.dataset.rcPrevAriaHidden = el.getAttribute('aria-hidden')||'';
        el.dataset.rcPrevInert = el.inert?'true':'false';
        el.setAttribute('aria-hidden','true');
        el.inert = true;
      });
    } else {
      hiddenEls.forEach(el=>{
        const prev = el.dataset.rcPrevAriaHidden;
        if(prev) el.setAttribute('aria-hidden',prev); else el.removeAttribute('aria-hidden');
        el.inert = el.dataset.rcPrevInert==='true';
        delete el.dataset.rcPrevAriaHidden; delete el.dataset.rcPrevInert;
      });
      hiddenEls = [];
    }
  }
  function keydown(e){
    if(e.key==='Escape'){ e.preventDefault(); window.closeRealtimeConsentSheet(); return; }
    if(e.key!=='Tab') return;
    const sheet=document.getElementById('realtimeConsentSheet'); if(!sheet) return;
    const focusables=Array.from(sheet.querySelectorAll('button,[tabindex]:not([tabindex="-1"])')).filter(el=>!el.disabled && el.offsetParent!==null);
    if(!focusables.length) return;
    const first=focusables[0], last=focusables[focusables.length-1];
    if(e.shiftKey && document.activeElement===first){ e.preventDefault(); last.focus(); }
    else if(!e.shiftKey && document.activeElement===last){ e.preventDefault(); first.focus(); }
  }
  window.openRealtimeConsentSheet=function(){
    const overlay=document.getElementById('realtimeConsentOverlay'), sheet=document.getElementById('realtimeConsentSheet');
    if(!overlay || !sheet) return;
    returnFocus = document.activeElement;
    overlay.classList.add('show');
    sheet.classList.add('show'); sheet.removeAttribute('aria-hidden'); sheet.inert=false;
    toggleInert(true);
    document.addEventListener('keydown', keydown, true);
    setTimeout(()=>{ document.getElementById('realtimeConsentTitle')?.focus(); }, 40);
  };
  window.closeRealtimeConsentSheet=function(){
    const overlay=document.getElementById('realtimeConsentOverlay'), sheet=document.getElementById('realtimeConsentSheet');
    if(overlay) overlay.classList.remove('show');
    if(sheet){ sheet.classList.remove('show'); sheet.setAttribute('aria-hidden','true'); sheet.inert=true; }
    document.removeEventListener('keydown', keydown, true);
    toggleInert(false);
    const target = returnFocus && document.contains(returnFocus) ? returnFocus : null;
    if(target && typeof target.focus==='function') target.focus();
    returnFocus = null;
  };
  /* Agreeing does not also start a session. The user answered a question; reaching for the
     hearth is a separate act, and one they now make knowing what it does. */
  window.hearthGrantRealtimeConsent=function(){
    try{ window.HearthAgent?.grantConsent?.(); }catch(e){}
    window.closeRealtimeConsentSheet();
    if(typeof showToast === 'function') showToast('Hold the hearth to talk.');
    if(typeof renderRealtimeVoiceRow === 'function') renderRealtimeVoiceRow();
  };
  document.getElementById('realtimeConsentOverlay')?.addEventListener('click', ()=>window.closeRealtimeConsentSheet());

  /* The You row. It exists only where a voice was configured, and it says which of the two
     states you are in — because "off" here means the user declined, not that the build has
     no voice, and those deserve different sentences. */
  window.renderRealtimeVoiceRow=function(){
    const row=document.getElementById('realtimeVoiceRow');
    const toggle=document.getElementById('realtimeVoiceToggle');
    const sub=document.getElementById('realtimeVoiceSub');
    if(!row || !toggle) return;
    let configured=false, on=false;
    try{ configured=!!window.HearthAgent?.hasTransport?.(); on=!!window.HearthAgent?.isAvailable?.(); }catch(e){}
    row.hidden=!configured;
    if(!configured) return;
    toggle.classList.toggle('on', on);
    toggle.setAttribute('aria-checked', on?'true':'false');
    if(sub) sub.textContent = on
      ? 'On. While you hold the hearth, what you say and a summary of the screen you are on go to the service your Hearth was set up with. No audio is kept.'
      : 'Off. Holding the hearth does nothing, and nothing you say leaves this device.';
  };
  window.hearthToggleRealtimeVoice=function(){
    let on=false;
    try{ on=!!window.HearthAgent?.isAvailable?.(); }catch(e){}
    if(on){
      try{ window.HearthAgent?.revokeConsent?.(); }catch(e){}
      window.renderRealtimeVoiceRow();
      if(typeof showToast === 'function') showToast('Hearth will not listen. Nothing leaves this device.');
      return;
    }
    window.openRealtimeConsentSheet();
  };
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', ()=>window.renderRealtimeVoiceRow());
  else window.renderRealtimeVoiceRow();
})();

/* ===== source: sheet dialog semantics (accessibility pass) ===== */

/* Ten of the eleven bottom sheets were plain <div>s: no role, no aria-modal, no label,
   and nothing stopping focus from walking straight out of an open sheet into the screen
   behind it (41 reachable controls behind the person sheet alone). VoiceOver announced
   no dialog and offered no boundary.

   This is deliberately additive. Every sheet keeps its own open/close code; a single
   observer watches for the `show` class and supplies the semantics, the boundary, and
   focus handling. Sheets that already manage their own dialog state — Quick Capture, and
   the .reach-prompt confirms — declare role="dialog" in the markup and are left alone. */
(function(){
  const APP=()=>document.querySelector('.phone');
  let restoreFocusTo=null;

  // Skip the compatibility block that is kept in the DOM but hidden from view —
  // labelling or focusing a hidden node announces a title nobody can see.
  function titleOf(sheet){
    const candidates=[...sheet.querySelectorAll('.cover-name, .sheet-name, .reach-prompt-name, h2, h3')];
    return candidates.find(el=>!el.closest('.sheet-compat-hidden') && el.offsetParent!==null)
        || candidates.find(el=>!el.closest('.sheet-compat-hidden'))
        || candidates[0] || null;
  }
  function prepare(sheet){
    if(sheet.dataset.dialogReady==='1') return;
    sheet.dataset.dialogReady='1';
    sheet.setAttribute('role','dialog');
    sheet.setAttribute('aria-modal','true');
    const title=titleOf(sheet);
    if(title){
      if(!title.id) title.id='sheetTitle-'+(sheet.id||Math.random().toString(36).slice(2));
      sheet.setAttribute('aria-labelledby',title.id);
      if(!title.hasAttribute('tabindex')) title.setAttribute('tabindex','-1');
    }
  }
  const anyOpen=()=>document.querySelectorAll('.sheet.show').length>0;

  /* Sheets stack — Edit presents over the person profile — so "the layer behind" is not
     always the app. Whatever is underneath is dimmed and made unresponsive, the way a
     presented sheet leaves the view it came from. */
  const stack=[];
  function restack(){
    const top=stack[stack.length-1]||null;
    stack.forEach(el=>{
      const covered = el!==top;
      el.classList.toggle('sheet-covered', covered);
      try{ el.inert=covered; }catch(e){}
    });
  }

  /* The observer watches `class`, and restack() writes a class — so a cover/uncover
     re-entered sync() as though the sheet had just opened, re-running its scroll reset
     and pulling focus back off the sheet on top. Only a real show/hide transition counts. */
  function sync(sheet, force){
    const open=sheet.classList.contains('show');
    if(!force && sheet.__sheetWasOpen === open) return;
    sheet.__sheetWasOpen = open;
    if(open){
      prepare(sheet);
      sheet.removeAttribute('aria-hidden');
      try{ sheet.inert=false; }catch(e){}
      // Returning to a sheet should return to its beginning, not to wherever it was
      // left scrolled — coming back to a profile part-way down its own name reads as
      // the app having lost its place.
      sheet.scrollTop=0;
      if(!stack.includes(sheet)) stack.push(sheet);
      restack();
      const app=APP();
      if(app && !app.inert){
        restoreFocusTo=document.activeElement;
        try{ app.inert=true; }catch(e){}
      }
      // Announce the sheet by moving focus into it, the way a presented view
      // controller does. Focus the container rather than a heading: the container
      // carries the label, and a sheet whose title renders asynchronously (the
      // person Cover) would otherwise get no focus at all. Never steal focus from
      // a field the user is already typing in.
      if(!sheet.hasAttribute('tabindex')) sheet.setAttribute('tabindex','-1');
      const ae=document.activeElement;
      if(!sheet.contains(ae)){
        setTimeout(()=>{
          // Re-label now that any async content has rendered.
          const t=titleOf(sheet);
          if(t){ if(!t.id) t.id='sheetTitle-'+(sheet.id||Math.random().toString(36).slice(2));
                 sheet.setAttribute('aria-labelledby',t.id); }
          try{ sheet.focus({preventScroll:true}); }catch(e){}
        }, 60);
      }
    } else {
      sheet.setAttribute('aria-hidden','true');
      sheet.classList.remove('sheet-covered');
      const at=stack.indexOf(sheet);
      if(at>-1) stack.splice(at,1);
      restack();
      if(!anyOpen()){
        const app=APP();
        if(app){ try{ app.inert=false; }catch(e){} }
        if(restoreFocusTo && document.contains(restoreFocusTo)){
          try{ restoreFocusTo.focus({preventScroll:true}); }catch(e){}
        }
        restoreFocusTo=null;
      }
    }
  }

  function boot(){
    const sheets=[...document.querySelectorAll('.sheet')]
      .filter(s=>s.getAttribute('role')!=='dialog' || s.dataset.dialogReady==='1');
    sheets.forEach(sheet=>{
      prepare(sheet);   // semantics up front, not only once a sheet has been opened
      sync(sheet, true);
      new MutationObserver(()=>sync(sheet))
        .observe(sheet,{attributes:true, attributeFilter:['class']});
    });
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot);
  else boot();
})();

/* ===== source: Dynamic Type ===== */

/* iOS Dynamic Type does not reach a WKWebView on its own — there is no media query for
   it and no automatic root scaling, which is why every size in this app was previously
   frozen at whatever it was authored as. `-apple-system-body` is the one thing that does
   track the user's setting inside a web view: it resolves to the point size iOS is
   currently using for body text (17 by default). Measuring it gives a ratio, and the ratio
   drives the rem root that the whole type scale is now built on.

   Clamped at both ends: the layout is a fixed-width column with fixed gutters, so past a
   point growing text stops being readable and starts overlapping. 1.6 covers iOS's normal
   range through xxxLarge; the accessibility sizes above that land on the clamp and stay
   legible rather than breaking apart. */
(function(){
  const BASE_PT = 17;      // -apple-system-body at the default setting
  const DESIGN_PX = 16;    // what the rem scale is authored against
  const MIN = 0.85, MAX = 1.6;
  let probe = null;

  function measureScale(){
    try{
      if(!probe){
        probe = document.createElement('span');
        probe.setAttribute('aria-hidden','true');
        probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;left:-9999px;top:0';
        probe.textContent = 'H';
      }
      probe.style.font = '';
      probe.style.font = '-apple-system-body';
      // A browser that does not know the keyword leaves font empty: no reading, no scaling.
      if(!probe.style.font) return null;
      document.documentElement.appendChild(probe);
      const px = parseFloat(getComputedStyle(probe).fontSize);
      probe.remove();
      if(!isFinite(px) || px <= 0) return null;
      return px / BASE_PT;
    }catch(e){ return null; }
  }

  // rawOverride exists so the mapping can be exercised off-device, where the
  // -apple-system-body reading is unavailable.
  function apply(rawOverride){
    const raw = (typeof rawOverride === 'number') ? rawOverride : measureScale();
    if(raw == null) return;                       // keep the CSS default
    const scale = Math.min(MAX, Math.max(MIN, raw));
    document.documentElement.style.fontSize = (DESIGN_PX * scale).toFixed(2) + 'px';
    document.documentElement.dataset.typeScale = scale.toFixed(2);
    return scale;
  }

  window.hearthDynamicType = { apply, measureScale };

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ()=>apply());
  else apply();
  // The setting can change while Hearth is backgrounded, so re-read on return.
  document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) apply(); });
  window.addEventListener('pageshow', ()=>apply());
})();

/* ═══════════ Feedback ═══════════
   Kept on this device like everything else, and sent only by a deliberate tap on the
   share sheet — the same path backup already uses. Hearth has no collection endpoint,
   so there is nothing here that can quietly transmit.

   Feedback carries what the person typed and nothing else. No people, no memories, no
   plans, no diagnostics: someone telling Hearth it got something wrong should not have
   to wonder what else went with the message. */
(function(){
  'use strict';
  const KEY='hearth_feedback_v1';
  const MAX_ENTRIES=200;
  const q=id=>document.getElementById(id);
  const read=()=>{
    try{ const raw=JSON.parse(localStorage.getItem(KEY)||'[]'); return Array.isArray(raw)?raw:[]; }
    catch(e){ return []; }
  };
  const write=entries=>{
    const payload=JSON.stringify(entries.slice(-MAX_ENTRIES));
    if(typeof window.hearthSafeSet==='function') return window.hearthSafeSet(KEY,payload)!==false;
    try{ localStorage.setItem(KEY,payload); return true; }catch(e){ return false; }
  };
  const esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  function describe(){
    const n=read().length;
    if(!n) return '';
    return n===1 ? 'One note is waiting on this device.' : `${n} notes are waiting on this device.`;
  }
  function whenLabel(iso){
    const t=Date.parse(iso);
    if(!Number.isFinite(t)) return '';
    const today=new Date(); today.setHours(0,0,0,0);
    const day=new Date(t); day.setHours(0,0,0,0);
    const days=Math.round((today-day)/86400000);
    const time=new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
    if(days<=0) return `Today, ${time}`;
    if(days===1) return `Yesterday, ${time}`;
    return new Date(t).toLocaleDateString([],{month:'long', day:'numeric'})+`, ${time}`;
  }
  /* Read back, in the user's own words, newest first. Nothing here is sent or shared by
     being shown — it is the same local list the send button would hand to the share sheet. */
  function renderKept(){
    const box=q('feedbackKept');
    if(!box) return;
    const entries=read();
    if(!entries.length){ box.innerHTML=''; box.hidden=true; return; }
    box.hidden=false;
    box.innerHTML=`<div class="fb-kept-head">What you've kept</div>${
      entries.slice().reverse().map(entry=>`<article class="fb-note">
        <div class="fb-note-when">${esc(whenLabel(entry.at))}</div>
        <p class="fb-note-text">${esc(entry.text)}</p>
        <button type="button" class="fb-note-remove" data-fb-remove="${esc(entry.at)}">Remove this note</button>
      </article>`).join('')}`;
  }
  function refresh(){
    const note=q('feedbackNote'); if(note) note.textContent=describe();
    const send=q('feedbackSend'); if(send) send.hidden=read().length===0;
    const sub=q('hearthFeedbackSub');
    if(sub){
      const waiting=describe();
      sub.textContent=waiting
        ? `${waiting} It stays here until you choose to send it.`
        : 'Anything that felt wrong, or right. It stays on this device until you choose to send it.';
    }
    renderKept();
  }
  /* Taking a note back is the other half of being able to read it. Matched on the exact
     timestamp it was written with, so the row removed is the row tapped even as the list
     is drawn newest-first. */
  window.hearthRemoveFeedback=function(at){
    const entries=read();
    const next=entries.filter(entry=>String(entry&&entry.at)!==String(at));
    if(next.length===entries.length) return;
    if(!write(next)){
      const note=q('feedbackNote');
      if(note) note.textContent='Hearth could not change what is kept just now. Nothing was removed.';
      return;
    }
    refresh();
    if(typeof showToast==='function') showToast('Removed. The rest is still here.');
  };
  document.addEventListener('click',event=>{
    const remove=event.target.closest&&event.target.closest('[data-fb-remove]');
    if(remove) window.hearthRemoveFeedback(remove.dataset.fbRemove);
  });
  window.hearthOpenFeedback=function(){
    const sheet=q('feedbackSheet'); if(!sheet) return;
    const overlay=q('overlay'); if(overlay) overlay.classList.add('show');
    sheet.classList.add('show');
    const field=q('feedbackText'); if(field) field.value='';
    const save=q('feedbackSave'); if(save) save.disabled=true;
    refresh();
    window.syncHiddenStates&&window.syncHiddenStates();
    requestAnimationFrame(()=>q('feedbackTitle')?.focus({preventScroll:true}));
  };
  window.hearthFeedbackChanged=function(){
    const save=q('feedbackSave'), field=q('feedbackText');
    if(save&&field) save.disabled=!field.value.trim();
  };
  window.hearthSaveFeedback=function(){
    const field=q('feedbackText'); const text=(field&&field.value||'').trim();
    if(!text) return;
    const entries=read();
    entries.push({v:1, text, at:new Date().toISOString()});
    if(!write(entries)){
      const note=q('feedbackNote');
      if(note) note.textContent='Hearth could not keep that note. Nothing was lost from what you already saved — try again in a moment.';
      return;
    }
    if(field) field.value='';
    const save=q('feedbackSave'); if(save) save.disabled=true;
    refresh();
    if(typeof showToast==='function') showToast('Kept. Send it whenever you like.');
  };
  /* The only way anything leaves. The user sees the file and chooses where it goes;
     Hearth neither picks a destination nor keeps a copy anywhere else. */
  window.hearthShareFeedback=function(){
    const entries=read();
    if(!entries.length){ if(typeof showToast==='function') showToast('Nothing kept yet.'); return; }
    const json=JSON.stringify({_hearth_feedback:1, exported:new Date().toISOString(), notes:entries}, null, 1);
    const fname='hearth-feedback-'+new Date().toISOString().slice(0,10)+'.json';
    const C=window.Capacitor;
    if(C&&C.Plugins&&C.Plugins.Filesystem&&C.Plugins.Share){
      C.Plugins.Filesystem.writeFile({path:fname,data:json,directory:'CACHE',encoding:'utf8'})
        .then(res=>C.Plugins.Share.share({title:'Hearth feedback',url:res.uri}))
        .then(()=>{ if(typeof showToast==='function') showToast('Ready to send. Nothing left this device until you pick where.'); })
        .catch(()=>{ if(typeof showToast==='function') showToast('Couldn’t prepare the file. Your notes are still here.'); });
      return;
    }
    try{
      const blob=new Blob([json],{type:'application/json'});
      const a=document.createElement('a');
      a.href=URL.createObjectURL(blob); a.download=fname;
      document.body.appendChild(a); a.click();
      setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },0);
      if(typeof showToast==='function') showToast('Saved to your files. Your notes are still here too.');
    }catch(e){
      if(typeof showToast==='function') showToast('Couldn’t prepare the file. Your notes are still here.');
    }
  };
  window.hearthFeedbackCount=()=>read().length;
  document.addEventListener('DOMContentLoaded',refresh);
  if(document.readyState!=='loading') refresh();
})();

/* ═══════════ What Hearth remembers ═══════════

   Everything Hearth currently holds about one person, and the only place a person can
   correct any of it.

   This is the surface the Life Model doctrine has always required and never had: "the
   more Hearth understands, the more it will be wrong about, and being wrong is survivable
   only if the user can see and fix what Hearth believes." Until now the only correction
   path was `correct_life_context`, reachable by talking to the model about its own
   mistake — which is the one witness that cannot be trusted about it.

   Three rules the surface follows, all of them the store's rules rather than this file's:

   - **A correction supersedes; it never erases.** Saving a correction records the new
     claim and marks the old one superseded by it, so the disagreement is still legible
     afterwards. `forget` exists for the case where the user is saying the claim should
     never have been kept at all.
   - **The list is `current()`, not everything.** Corrected claims and observations that
     have aged out are already gone from it. Showing them here would be showing the user
     things Hearth has correctly stopped believing.
   - **Typed details are a different thing and stay a different thing.** They are the
     user's own words in their own field, edited where they were written. They are listed
     here for completeness and lead to the editor that owns them. */
(function(){
  'use strict';
  const q=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  let contextPersonId=null;
  let correcting=null;   // {noteId, personId} while the correction sheet is up

  /* What each kind is, said the way a person would say it. Never the field name: "life
     event" is a schema word and "observation" read back as a label would tell someone
     their friend's mood was filed. */
  const KIND_LABEL={
    fact:'Something true',
    preference:'Something they like',
    life_event:'Something that happened',
    observation:'How they seemed',
    context:'What’s going on'
  };

  function noteWhen(note){
    if(note.occurredOn) return formatDate(note.occurredOn);
    const at=Number(note.createdAt);
    if(!Number.isFinite(at)) return '';
    return new Date(at).toLocaleDateString(undefined,{month:'short',day:'numeric'});
  }

  /* Where a claim came from, in the user's terms. A note kept from conversation is
     Hearth's wording of what they said, not a transcript, and saying so is what makes it
     doubtable. `manual` means they typed it here, which needs no explanation. */
  function noteSource(note){
    /* `sourceType` is the field js/domain/life-context.js actually writes; `source` is read
       first only because older callers used that name. Reading the wrong one made every note
       fall through to "you told Hearth" — harmless while the user was the only writer, and a
       false claim the moment something Hearth read elsewhere could land here. */
    const how=note?.provenance?.sourceType??note?.provenance?.source;
    if(how==='conversation') return 'you told Hearth';
    if(how==='manual') return 'you wrote this';
    if(how==='calendar') return 'from your calendar';
    if(how==='imported') return 'brought in with them';
    if(how==='external'){
      const from=String(note?.provenance?.sourceId||'');
      return from.startsWith('email:')?'from an email you received':'from something you received';
    }
    return 'you told Hearth';
  }

  function contextRow(note){
    const hedged=note.confidence==='uncertain';
    return `<div class="pc-item" data-note-id="${esc(note.id)}">
      <div class="pc-text">${esc(note.text)}</div>
      <div class="pc-meta">
        <span class="pc-kind">${esc(KIND_LABEL[note.kind]||'Something true')}</span>
        ${noteWhen(note)?`<span>${esc(noteWhen(note))}</span>`:''}
        <span>${esc(noteSource(note))}</span>
        ${hedged?'<span class="pc-hedged">not certain</span>':''}
      </div>
      <div class="pc-actions">
        <button type="button" class="pc-action" data-pc-correct="${esc(note.id)}">Put it right</button>
        <button type="button" class="pc-action pc-forget" data-pc-forget="${esc(note.id)}">Not true</button>
      </div>
    </div>`;
  }

  function renderContext(){
    const list=q('personContextList'), sub=q('personContextSub');
    if(!list) return;
    const p=(window.PEOPLE||[]).find(x=>String(x.id)===String(contextPersonId));
    if(!p){ list.innerHTML=''; return; }
    const first=String(p.name||'').split(' ')[0];
    const notes=typeof hearthPersonContextNotes==='function'?hearthPersonContextNotes(p.id):[];
    const details=Array.isArray(p.details)?p.details:[];
    const dates=Array.isArray(p.dates)?p.dates:[];
    if(sub) sub.textContent=`Everything Hearth is holding about ${first}. Put right anything that isn’t true.`;

    const sections=[];
    if(notes.length){
      sections.push(`<div class="pc-group"><div class="pc-group-label">What you’ve told Hearth</div>${notes.map(contextRow).join('')}</div>`);
    }
    if(dates.length){
      sections.push(`<div class="pc-group"><div class="pc-group-label">Dates you saved</div>${dates.map(dt=>
        `<div class="pc-item is-typed"><div class="pc-text">${esc(dt.occ||'A date')}</div><div class="pc-meta"><span>${esc(formatDate(dt.when))}</span><span>you wrote this</span></div></div>`).join('')}</div>`);
    }
    if(details.length){
      sections.push(`<div class="pc-group"><div class="pc-group-label">Details you wrote</div>${details.map(text=>
        `<div class="pc-item is-typed"><div class="pc-text">${esc(text)}</div><div class="pc-meta"><span>you wrote this</span></div></div>`).join('')}
        <button type="button" class="pc-editlink" data-pc-edit="1">Edit these in their profile</button></div>`);
    }
    if(!sections.length){
      sections.push(`<div class="pc-empty">Hearth hasn’t been told anything about ${esc(first)} yet. Whatever you tell it will be here, and you can change any of it.</div>`);
    }
    list.innerHTML=sections.join('');
  }

  window.openPersonContext=function(personId){
    const sheet=q('personContextSheet'); if(!sheet) return;
    contextPersonId=personId===undefined?window.openPersonId:personId;
    renderContext();
    q('overlay')?.classList.add('show');
    sheet.classList.add('show');
    sheet.removeAttribute('aria-hidden');
    try{ sheet.inert=false; }catch(e){}
    window.syncHiddenStates&&window.syncHiddenStates();
    requestAnimationFrame(()=>q('personContextTitle')?.focus({preventScroll:true}));
  };
  window.closePersonContext=function(){
    const sheet=q('personContextSheet'); if(!sheet||!sheet.classList.contains('show')) return;
    sheet.classList.remove('show');
    sheet.setAttribute('aria-hidden','true');
    try{ sheet.inert=true; }catch(e){}
    contextPersonId=null;
  };

  /* ── Correcting one claim ───────────────────────────────────────────────
     Record the corrected version first, then supersede the original with it. In that
     order: if the write fails there is nothing to undo, and the wrong claim is still
     standing rather than the right one having quietly replaced nothing. */
  window.openContextCorrect=function(noteId){
    const sheet=q('contextCorrectSheet'); if(!sheet) return;
    const note=window.HearthLifeContext?.find?.(noteId);
    if(!note){ if(typeof showToast==='function') showToast('Hearth could not find that one.'); return; }
    correcting={noteId:String(noteId), personId:contextPersonId};
    const field=q('contextCorrectText'); if(field) field.value=note.text||'';
    const error=q('contextCorrectError'); if(error) error.textContent='';
    q('overlay')?.classList.add('show');
    sheet.classList.add('show');
    sheet.removeAttribute('aria-hidden');
    try{ sheet.inert=false; }catch(e){}
    window.syncHiddenStates&&window.syncHiddenStates();
    requestAnimationFrame(()=>q('contextCorrectTitle')?.focus({preventScroll:true}));
  };
  window.closeContextCorrect=function(){
    const sheet=q('contextCorrectSheet'); if(!sheet||!sheet.classList.contains('show')) return;
    sheet.classList.remove('show');
    sheet.setAttribute('aria-hidden','true');
    try{ sheet.inert=true; }catch(e){}
    correcting=null;
  };
  window.hearthSaveContextCorrection=function(){
    if(!correcting) return;
    const correctedPersonId=correcting.personId;
    const field=q('contextCorrectText'), error=q('contextCorrectError');
    const text=String(field?.value||'').trim();
    if(!text){ if(error) error.textContent='Write what Hearth should have kept instead.'; field?.focus(); return; }
    const store=window.HearthLifeContext;
    const original=store?.find?.(correcting.noteId);
    if(!store||!original){ if(error) error.textContent='Hearth could not find the original. Nothing was changed.'; return; }
    if(text===original.text){ window.closeContextCorrect(); return; }
    const written=store.record({
      kind:original.kind,
      personIds:original.personIds,
      text,
      occurredOn:original.occurredOn,
      validUntil:original.validUntil,
      confidence:original.confidence,
      supersedes:original.id,
      provenance:{source:'manual', detail:'corrected by the user'}
    });
    if(!written?.ok){ if(error) error.textContent='Hearth could not keep the correction. The original is unchanged.'; return; }
    const retired=store.supersede(original.id,{replacementId:written.note.id});
    if(!retired?.ok){
      /* The corrected claim landed and the wrong one did not retire, so both would read
         as current. Withdraw the new one rather than leave Hearth holding two answers. */
      store.forget?.(written.note.id);
      if(error) error.textContent='Hearth could not retire the old version, so nothing was changed.';
      return;
    }
    window.closeContextCorrect();
    renderContext();
    const person=(window.PEOPLE||[]).find(x=>String(x.id)===String(correctedPersonId));
    if(person && typeof renderMemoryBook==='function') renderMemoryBook(person);
    window.hearthRenderPersonKnowledge?.(correctedPersonId);
    if(typeof showToast==='function') showToast('Put right. Hearth will go by the new version.');
  };

  /* "Not true" withdraws the claim outright. Distinct from a correction, which replaces
     it: this is the user saying it should never have been kept. The record is retained as
     superseded rather than deleted, so a later reader can still see that Hearth once
     believed it and was told otherwise. */
  window.hearthForgetContextNote=function(noteId){
    const store=window.HearthLifeContext;
    const note=store?.find?.(noteId);
    if(!note) return;
    const result=store.supersede(noteId);
    if(!result?.ok){ if(typeof showToast==='function') showToast('Hearth could not let go of that one.'); return; }
    renderContext();
    const person=(window.PEOPLE||[]).find(x=>String(x.id)===String(contextPersonId));
    if(person && typeof renderMemoryBook==='function') renderMemoryBook(person);
    window.hearthRenderPersonKnowledge?.(contextPersonId);
    if(typeof showToast==='function') showToast('Let go. Hearth won’t bring that up again.');
  };

  document.addEventListener('click',event=>{
    const correct=event.target.closest?.('[data-pc-correct]');
    if(correct){ event.preventDefault(); window.openContextCorrect(correct.getAttribute('data-pc-correct')); return; }
    const forget=event.target.closest?.('[data-pc-forget]');
    if(forget){ event.preventDefault(); window.hearthForgetContextNote(forget.getAttribute('data-pc-forget')); return; }
    const edit=event.target.closest?.('[data-pc-edit]');
    if(edit){ event.preventDefault(); const id=contextPersonId; window.closePersonContext(); if(typeof openEditPerson==='function') openEditPerson(id); }
  });

  /* Both sheets join the one dismissal path every other sheet uses, rather than growing
     their own. `closeSheet` closes a fixed list of ids this pair was never added to, so
     without this the overlay tap and Escape would hide the scrim and leave them up. */
  const baseCloseSheet=window.closeSheet;
  if(typeof baseCloseSheet==='function'){
    window.closeSheet=function closeSheetIncludingPersonContext(){
      if(q('contextCorrectSheet')?.classList.contains('show')){ window.closeContextCorrect(); return undefined; }
      if(q('personContextSheet')?.classList.contains('show')){ window.closePersonContext(); return undefined; }
      return baseCloseSheet.apply(this,arguments);
    };
  }
})();

/* About Hearth. Opens and closes on the same path as every other sheet — `closeSheet`
   already knows this one, so the overlay, Escape, and the pull-down gesture all work
   without anything special here. */
window.hearthOpenAbout=function(){
  const sheet=document.getElementById('aboutSheet'); if(!sheet) return;
  document.getElementById('overlay')?.classList.add('show');
  sheet.classList.add('show');
  window.syncHiddenStates&&window.syncHiddenStates();
  requestAnimationFrame(()=>document.getElementById('aboutTitle')?.focus({preventScroll:true}));
};

/* ═══════════ Calendar entry points ═══════════
   The two places the calendar can be reached from, and nowhere else. Both are a tap; the
   calendar is never opened for the user, never shown on arrival, and never replaces the
   screen it was opened from.

   From a Gathering the draft is passed through and a chosen time comes back into it, so
   the plan the user was half-way through is still there when the sheet closes. Nothing
   here writes to a calendar: choosing a time inside a Gathering is still choosing. */
/* Tending's Calendar action is now a way into Plan rather than a second calendar.

   It used to open the modal sheet, which meant Hearth had two general calendars — one you
   could stand in and one that floated over Tending — and the two would have drifted. The
   name is kept because "Calendar" is what the user is looking for; where it lands is the
   place that owns the whole of their time. */
function hearthOpenCalendarFromGathering(){
  if(!window.HearthCalendarSurface){ showToast('The calendar isn’t available in this build.'); return; }
  window.HearthCalendarSurface.open({
    source:'gathering',
    draft: (typeof ShowUp!=='undefined' && ShowUp) ? {personId:ShowUp.personId, activity:ShowUp.activity, duration:ShowUp.minutes?`${ShowUp.minutes} minutes`:''} : null,
    onPick(startMs){
      /* Hand the time back to whatever the user was building. The Show Up flow already
         knows how to carry a chosen timestamp forward, so this reuses that path rather
         than creating a second idea of what a proposed time is. */
      try{
        if(typeof ShowUp!=='undefined' && ShowUp && ShowUp.personId){
          ShowUp.whenTimestamp=startMs;
          if(typeof showUpRenderPropose==='function'){ showUpRenderPropose(); return; }
        }
      }catch(e){}
      showToast('Held '+new Date(startMs).toLocaleString([], {weekday:'long', hour:'numeric', minute:'2-digit'})+'. Nothing is on your calendar yet.');
    }
  });
}
/* The Gathering rebuilds `#talesEvening` on every stage change, including its back
   button, so a statically-placed calendar action is wiped the first time the flow
   renders. Rather than hunting every render path, the action is re-attached whenever it
   goes missing — the same lesson as the "Add memory" rewire that once raced its static
   handler. The observer only ever adds a button that is not there; it never re-renders
   the Gathering or touches its content. */
(function(){
  function ensureGatheringCalendarAction(){
    const shell=document.getElementById('talesEvening');
    if(!shell) return;
    const back=shell.querySelector('.he-back');
    if(!back || shell.querySelector('.he-calendar-action')) return;
    let row=back.closest('.he-top-row');
    if(!row){
      row=document.createElement('div');
      row.className='he-top-row';
      back.parentNode.insertBefore(row,back);
      row.appendChild(back);
    }
    const button=document.createElement('button');
    button.type='button';
    button.className='he-calendar-action ui';
    button.setAttribute('aria-label','Open your calendar');
    button.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/></svg><span>Calendar</span>';
    button.addEventListener('click',hearthOpenCalendarFromGathering);
    row.appendChild(button);
  }
  window.hearthEnsureGatheringCalendarAction=ensureGatheringCalendarAction;
  function watch(){
    const shell=document.getElementById('talesEvening');
    if(!shell) return;
    ensureGatheringCalendarAction();
    new MutationObserver(()=>ensureGatheringCalendarAction()).observe(shell,{childList:true,subtree:true});
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',watch);
  else watch();
})();

window.hearthOpenCalendarFromGathering=hearthOpenCalendarFromGathering;

/* The calendar sheet closes through the same path as every other sheet, so the drag
   gesture and the shell's inert handling need no special case for it. */
(function(){
  const base=window.closeSheet;
  if(typeof base!=='function') return;
  window.closeSheet=function(){
    const calendar=document.getElementById('hearthCalendarSheet');
    if(calendar && calendar.classList.contains('show') && window.HearthCalendarSurface){
      window.HearthCalendarSurface.close();
      return;
    }
    return base.apply(this, arguments);
  };
})();

/* Joining the plans Hearth already has to the occurrences the command layer owns.

   Every plan gets exactly one occurrence, and every plan that already put an event on the
   calendar through the old export path gets a proper link record for it. That second part
   is the one that matters: without it, a dinner exported last month is invisible to the
   sync coordinator, so committing the same dinner by voice would write a second calendar
   event and the user would have to find and delete one by hand.

   Idempotent by `legacyPlanId`, and it writes nothing when nothing differs, so running it
   at every launch and after every plan change costs a comparison rather than a rewrite.
   Run once at boot and then whenever plans change, because a plan created by any of the
   eight paths that make one needs joining too — and a single reconciliation is far less
   fragile than eight creation sites each remembering to do it. */
(function installPlanReconciliation(){
  let running=false;
  function reconcile(reason){
    if(running)return null;
    const stack=window.HearthCalendarStack||window.HearthCalendarSurface?.stack?.();
    const bridge=stack&&stack.planBridge;
    if(!bridge||!window.HearthOccurrences)return null;
    running=true;
    try{
      const summary=bridge.reconcile({fromPlan:window.HearthOccurrences.occurrenceFromPlan});
      if(summary&&(summary.created||summary.adoptedLinks)){
        console.info('[Hearth plans]',reason,`joined ${summary.created}, adopted ${summary.adoptedLinks} calendar links`);
      }
      return summary;
    }catch(e){ console.warn('[Hearth plans]',e); return null; }
    finally{ running=false; }
  }
  function start(){
    // Building the stack is what creates the stores; without it there is nothing to join to.
    if(!window.HearthCalendarStack) window.HearthCalendarSurface?.stack?.();
    reconcile('boot');
    window.HearthEvents?.on?.(window.HearthEvent?.STATE_PLANS||'state:plans',()=>reconcile('plans-changed'));
    /* Apple Calendar can change the occurrence under a plan without any plan being saved: an
       event moved there moves the occurrence, and one confirmed deleted there removes it. Until
       the plan follows, Tending keeps drawing the old time — or a card, and a reminder, for a
       dinner that is gone, beside a toast saying Hearth let it go. So the plan is brought into
       step the moment the calendar says so, by this same reconciliation. */
    window.HearthEvents?.on?.('calendar:occurrence-updated',event=>{ if(event?.detail?.source==='external') reconcile('calendar-moved'); });
    window.HearthEvents?.on?.('calendar:external-deleted',()=>reconcile('calendar-deleted'));
  }
  window.hearthReconcilePlans=reconcile;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);
  else start();
})();

/* Apple Calendar changed while Hearth was open. The native observer says only "something
   moved"; everything about what that means is decided here, against the same authorized
   read path Hearth always uses. */
(function(){
  function refreshFromExternalChange(){
    const stack=window.HearthCalendarStack;
    if(!stack || !stack.sync) return;
    stack.sync.pullAll({}).then(result=>{
      if(!result || (!result.changed && !result.conflicts && !result.missing && !result.deleted && !result.detached)) return;
      if(typeof renderPeople==='function') renderPeople();
      if(window.HearthCalendarSurface && window.HearthCalendarSurface.isOpen()) window.HearthCalendarSurface.render();
      /* An answered plan whose event moved or went is redrawn and not announced: nothing in
         Hearth changed, and the event is simply the user's own now. */
      /* Deletion is said first and plainly. It is the only one of these that removed
         something, so it is the one the user most needs to hear about — and hearing it
         is what makes an accidental deletion in Apple Calendar recoverable while they
         still remember making it. */
      if(result.deleted) showToast(result.deleted===1?'A plan was deleted in Apple Calendar, so Hearth let it go too. Your memories are untouched.':`${result.deleted} plans were deleted in Apple Calendar, so Hearth let them go too.`);
      else if(result.conflicts) showToast(result.conflicts===1?'One plan changed in Apple Calendar too. Open it to choose which to keep.':`${result.conflicts} plans changed in Apple Calendar too.`);
      else if(result.changed) showToast(result.changed===1?'A plan moved in Apple Calendar. Hearth is up to date.':`${result.changed} plans moved in Apple Calendar. Hearth is up to date.`);
      else if(result.missing) showToast('Hearth could not check a linked event just now. Nothing was changed.');
    }).catch(()=>{});
  }
  function start(){
    const observer=window.Capacitor?.Plugins?.HearthCalendarObserver;
    if(!observer) return;
    try{
      observer.addListener('calendarChanged', refreshFromExternalChange);
      observer.start();
    }catch(e){ console.warn('[Hearth calendar observer]',e); }
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',start);
  else start();
  // A change made while Hearth was backgrounded arrives as a return, not a notification.
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible') refreshFromExternalChange(); });
})();

/* ── Owner-directed Tending lifecycle (2026-08-09) ───────────────────────
   PLANS remains the prototype source of truth. The card phase is deliberately derived
   from the exact start every time this surface renders; no compatibility state is used
   to decide which two actions the user sees. */
(function installTendingLifecycle(){
  'use strict';
  const HOLD_MS=520, MOVE_TOLERANCE=10, TIMER_MAX_MS=30000;
  const esc=value=>typeof escapeHtml==='function'?escapeHtml(String(value??'')):String(value??'');
  const planById=id=>(PLANS||[]).find(plan=>String(plan.id)===String(id))||null;
  const unique=values=>[...new Set((values||[]).filter(value=>value!==null&&value!==undefined&&value!=='').map(String))];
  const personById=id=>(PEOPLE||[]).find(person=>String(person.id)===String(id))||null;
  let phaseTimer=0, modalReturnFocus=null, shellWasInert=false, activeMemoryId=null, activePlanId=null;
  let press=null, suppressClickUntil=0;

  function exactStart(plan){
    if(Number.isFinite(Number(plan?.whenTimestamp)))return Number(plan.whenTimestamp);
    const reviewed=plan?.calendarEvent?.startAt;
    const parsed=reviewed?Date.parse(reviewed):NaN;
    return Number.isFinite(parsed)?parsed:null;
  }
  function phaseFor(plan,now=Date.now()){
    const start=exactStart(plan);
    return start!==null&&now>=start?'after':'before';
  }
  function planPersonIds(plan){
    const ids=[];
    if(plan?.personId!==null&&plan?.personId!==undefined)ids.push(plan.personId);
    if(Array.isArray(plan?.personIds))ids.push(...plan.personIds);
    if(Array.isArray(plan?.participantSnapshot))ids.push(...plan.participantSnapshot.map(person=>person&&person.id));
    return unique(ids);
  }
  function participantSnapshot(plan){
    const byId=new Map();
    (Array.isArray(plan?.participantSnapshot)?plan.participantSnapshot:[]).forEach(person=>{
      if(person&&person.id!==null&&person.id!==undefined)byId.set(String(person.id),{id:String(person.id),name:String(person.name||'Someone')});
    });
    planPersonIds(plan).forEach(id=>{
      const person=personById(id);
      if(person)byId.set(String(id),{id:String(id),name:person.name||'Someone'});
      else if(!byId.has(String(id)))byId.set(String(id),{id:String(id),name:'Someone'});
    });
    return [...byId.values()];
  }
  function participantNames(plan){
    return participantSnapshot(plan).map(person=>person.name).filter(Boolean);
  }
  function joinedNames(names){
    if(!names.length)return 'the people in this plan';
    const first=names.map(name=>String(name).split(' ')[0]);
    if(first.length===1)return first[0];
    if(first.length===2)return `${first[0]} and ${first[1]}`;
    return `${first.slice(0,-1).join(', ')}, and ${first[first.length-1]}`;
  }
  function planTitle(plan){
    if(plan?.groupActivity)return plan.groupName||joinedNames(participantNames(plan))||'Time together';
    return participantNames(plan)[0]||personById(plan?.personId)?.name||'Someone';
  }
  function activityLabel(plan){
    const activity=String(plan?.activity||'').trim();
    if(activity)return activity;
    if(plan?.planKind==='reach_out_intention')return 'Reach out';
    return 'Time together';
  }
  function factualMemoryText(plan){
    const names=joinedNames(participantNames(plan));
    if(plan?.planKind==='reach_out_intention')return `Reached out to ${names}`;
    return `${activityLabel(plan)} with ${names}`;
  }
  function displayWhen(plan){
    const start=exactStart(plan);
    if(start!==null)return new Date(start).toLocaleString(undefined,{weekday:'long',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
    return plan?.whenLabel||plan?.when||'No exact time yet';
  }
  function historyStatus(plan){
    if(plan?.outcome==='did_not_happen')return 'Didn’t happen';
    if(plan?.outcome==='cancelled'||plan?.cancellationOutcome==='cancelled')return 'Canceled';
    if(plan?.state==='released')return 'Let rest';
    if(plan?.outcome==='happened'||plan?.state==='reflected'||(plan?.state==='completed'&&plan?.outcome!=='did_not_happen'))return 'Happened';
    return 'In Tending';
  }
  function announce(message){
    const live=document.getElementById('hearthLifecycleLive');
    if(live){live.textContent='';requestAnimationFrame(()=>{live.textContent=message;});}
  }
  function verifiedPlansWrite(before){
    const priorStorage=localStorage.getItem('fireside_plans');
    const serialized=JSON.stringify(PLANS);
    try{
      if(window.hearthSafeSet('fireside_plans',serialized)===false)throw new Error('write failed');
      const readback=localStorage.getItem('fireside_plans');
      if(readback!==serialized||!Array.isArray(JSON.parse(readback||'null')))throw new Error('readback failed');
      return true;
    }catch(error){
      try{PLANS=JSON.parse(before);}catch(ignore){}
      try{if(priorStorage===null)localStorage.removeItem('fireside_plans');else window.hearthSafeSet('fireside_plans',priorStorage);}catch(ignore){}
      return false;
    }
  }
  function mutatePlan(planId,mutator){
    const before=JSON.stringify(PLANS||[]);
    const plan=planById(planId);if(!plan)return false;
    mutator(plan);
    if(verifiedPlansWrite(before))return true;
    announce('Hearth could not save that change. The plan is still as it was.');
    if(typeof showToast==='function')showToast('Hearth couldn’t save that change. The plan is still as it was.');
    return false;
  }
  function durationMinutes(plan){
    const direct=Number(plan?.durationMinutes);if(Number.isFinite(direct)&&direct>0)return Math.round(direct);
    const text=String(plan?.duration||'').toLowerCase();
    const hours=text.match(/([\d.]+)\s*hour/);if(hours)return Math.max(15,Math.round(Number(hours[1])*60));
    const minutes=text.match(/(\d+)\s*min/);if(minutes)return Math.max(15,Number(minutes[1]));
    if(/longer/.test(text))return 90;
    return 60;
  }
  function bucketFor(ts){
    if(!Number.isFinite(ts))return 'This week';
    const now=new Date(),target=new Date(ts),start=new Date(now.getFullYear(),now.getMonth(),now.getDate()),day=new Date(target.getFullYear(),target.getMonth(),target.getDate());
    const delta=Math.round((day-start)/86400000);
    if(delta<=0)return 'Today';if(delta===1)return 'Tomorrow';if(delta<7)return 'This week';if(delta<14)return 'Next week';return 'Someday';
  }
  function linkedOccurrenceId(plan){return plan?.occurrenceId||plan?.calendarOccurrenceId||plan?.schedule?.occurrenceId||null;}
  /* An occurrence id used to be rare, so it doubled as "this plan is on the calendar".
     Every plan has one now — it is the canonical record, not a calendar entry — so the two
     questions have to be asked separately. Reading them as one would refuse to let the
     user drop the time from an ordinary plan, and would delete calendar events for plans
     that never had one. */
  function hasCalendarEvent(plan){
    const occurrenceId=linkedOccurrenceId(plan);
    if(!occurrenceId)return !!plan?.calendarWrite?.eventId;
    return !!window.HearthCalendarStack?.links?.forOccurrence(occurrenceId)?.externalEventIdentifier;
  }
  function hasLegacyCalendarLink(plan){return !!(plan?.calendarWrite?.eventId&&!linkedOccurrenceId(plan));}
  function calendarCommands(){return window.HearthCalendarStack?.commands||null;}

  function avatarMarkup(plan){
    if(plan?.groupActivity){
      const initials=planTitle(plan).split(/\s+/).map(word=>word[0]).join('').slice(0,2).toUpperCase()||'H';
      return `<div class="avatar sm group-avatar lifecycle-avatar" aria-hidden="true">${esc(initials)}</div>`;
    }
    const person=personById(plan?.personId),colors=person&&typeof catColors==='function'?catColors(person):CAT_COLORS._default;
    return person?`<div class="avatar sm lifecycle-avatar" style="${avatarBG(person,colors)}" aria-hidden="true">${avatarInner(person)}</div>`:'<div class="avatar sm lifecycle-avatar" aria-hidden="true">H</div>';
  }
  /* The face and the name, which open the person.

     A card in Tending is about a plan, and everything on it led to the plan: hold it to
     edit, tap a button to act. Tapping the person did nothing at all — so the one thing on
     the card that is unmistakably a person was the one thing that did not lead to them.

     A real button, so the long-press-to-edit gesture steps aside for it (pointerDown
     ignores anything inside a button), and so a keyboard or VoiceOver reaches the profile
     without knowing the card's hold gesture exists. A group plan has no single profile to
     open, so it stays the plain row it was rather than offering something it cannot do. */
  function personHead(plan,title,phaseCopy){
    const inner=`${avatarMarkup(plan)}<div><div class="lifecycle-plan-name">${esc(title)}</div>${phaseCopy?`<div class="lifecycle-plan-phase">${esc(phaseCopy)}</div>`:''}</div>`;
    const person=plan?.groupActivity?null:personById(plan?.personId);
    if(!person) return `<div class="lifecycle-plan-person">${inner}</div>`;
    return `<button type="button" class="lifecycle-plan-person is-link" data-lifecycle-action="profile" data-plan-id="${esc(String(plan.id))}"
      aria-label="${esc(`Open ${person.name}’s profile`)}">${inner}</button>`;
  }
  /* One card is the week's next step; the others are the week, quietly listed.

     Every card used to be rendered identically, so nine open plans became nine full-width
     orange "Reach out" buttons stacked down the home screen — the same shape as a task
     list, which is the one thing Tending is not, and nine simultaneous claims on a
     capacity the product says is finite. `is-rest` keeps every action present and
     reachable and only takes the visual insistence out of the ones that are not next.

     "Held for Thursday" is dropped wherever the row directly above it already says
     Thursday — it was printing the same timestamp twice on every card. The two variants
     that say something the row does not, "This moment has arrived" and "Held without an
     exact time", are kept, and the full phrase stays in the aria-label on every card so
     nothing is lost to a screen reader. */
  /* A card is "next" when it is for today and "rest" when it is only ahead — Phase 18 moved
     that decision from list position to the day, so the second of two plans tonight is as
     loud as the first, and a plan on Friday is quiet however early it is in the list.

     The kicker says why the card is on the screen, in the same words a row would use for the
     same evening ("Happening today"), and the time beside it is only a time when the day is
     already said. "Monday, Sep 14, 7:00 PM" on the morning of Monday the 14th made the user
     work out that it meant tonight. */
  function cardMarkup(plan,section){
    const phase=phaseFor(plan),id=String(plan.id),title=planTitle(plan);
    const phaseCopy=phase==='after'?'This moment has arrived':(exactStart(plan)===null?'Held without an exact time':`Held for ${displayWhen(plan)}`);
    const repeatsTheWhen=phase!=='after' && exactStart(plan)!==null;
    const today=section==='today';
    const start=exactStart(plan),day=start===null?null:dayOffset(start);
    const kicker=phase==='after'?(day===0?'Earlier today':'Went by'):day===0?'Happening today':today?'Up next':'Coming up';
    const when=start===null?displayWhen(plan):day===0?timeOf(start):day===1?`Tomorrow, ${timeOf(start)}`:displayWhen(plan);
    return `<article class="lifecycle-plan-card${today?' is-next':' is-rest'}${plan.groupActivity?' group-plan':''}" data-lifecycle-plan-id="${esc(id)}" data-lifecycle-phase="${phase}" tabindex="0" role="group" aria-keyshortcuts="Enter Shift+F10" aria-label="${esc(`${activityLabel(plan)} with ${title}. ${phaseCopy}. Press Enter to edit this plan.`)}">
      <button type="button" class="sr-only lifecycle-edit-action" data-lifecycle-action="edit" data-plan-id="${esc(id)}" aria-label="Edit ${esc(activityLabel(plan))} with ${esc(title)}">Edit plan</button>
      <div class="lifecycle-plan-top"><span class="lifecycle-plan-kicker">${esc(kicker)}</span><span class="lifecycle-plan-when">${esc(when)}</span></div>
      ${personHead(plan,title,repeatsTheWhen?'':phaseCopy)}
      <div class="lifecycle-plan-copy">${esc(plan.what||activityLabel(plan))}</div>
      <div class="lifecycle-plan-actions">
        ${phase==='before'
          ? `<button type="button" class="btn primary" data-lifecycle-action="reach" data-plan-id="${esc(id)}">Reach out</button><button type="button" class="btn lifecycle-secondary" data-lifecycle-action="cancel" data-plan-id="${esc(id)}">Cancel plan</button>`
          : `<button type="button" class="btn primary" data-lifecycle-action="happened" data-plan-id="${esc(id)}">How’d it go?</button><button type="button" class="btn lifecycle-secondary" data-lifecycle-action="missed" data-plan-id="${esc(id)}">It didn’t happen</button>`}
      </div>
      ${today?planLinksMarkup(plan):''}
    </article>`;
  }

  /* ── Phase 18: the day, told plainly ─────────────────────────────────────────────────── */

  /* Whole local days from today to a moment: 0 today, 1 tomorrow, negative behind. */
  function dayOffset(ts){
    const start=new Date();start.setHours(0,0,0,0);
    const day=new Date(ts);day.setHours(0,0,0,0);
    return Math.round((day-start)/86400000);
  }
  function timeOf(ts){return new Date(ts).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});}
  function shortDay(ts){
    const offset=dayOffset(ts);
    if(offset===0)return 'today';
    if(offset===-1)return 'yesterday';
    return new Date(ts).toLocaleDateString(undefined,{weekday:'long',month:'short',day:'numeric'});
  }

  /* Whether "Ask Hearth" can honestly be offered. The typed conversation is the only one a
     button can open; with no endpoint or no consent there is nothing behind the button, and a
     button with nothing behind it is the one kind Hearth does not draw. */
  function canAskHearth(){
    try{return !!window.HearthIntelligence?.isAvailable?.();}catch(e){return false;}
  }

  /* Why a card is on the screen, from the record's own dates and nothing else. Hearth says
     when it was told and where the thing came from; it does not say what the thing means. */
  function planWhy(plan){
    const lines=[];
    const made=Number(plan?.planned);
    lines.push(Number.isFinite(made)&&made>0?`You made this plan ${shortDay(made)==='today'?'today':shortDay(made)==='yesterday'?'yesterday':`on ${shortDay(made)}`}.`:'You made this plan in Hearth.');
    lines.push(hasCalendarEvent(plan)?'It’s on your calendar too.':'Hearth is keeping it; it isn’t on your calendar.');
    return lines.join(' ');
  }
  function commitmentWhy(commitment){
    if(!commitment)return '';
    const lines=[];
    const made=Number(commitment.made);
    const said=Number.isFinite(made)&&made>0?shortDay(made):'';
    const from=commitment.provenance?.sourceType==='external'?'Hearth read this in an email':'You told Hearth';
    lines.push(said?`${from} ${said==='today'||said==='yesterday'?said:`on ${said}`}.`:`${from}.`);
    const due=Number(commitment.dueAt);
    if(Number.isFinite(due)&&due>0){
      const offset=dayOffset(due);
      lines.push(offset===0?`You said by ${timeOf(due)}.`:offset<0?`You’d said ${shortDay(due)}. It’s still here in case it’s still on your mind.`:`You said ${shortDay(due)}.`);
    }else{
      lines.push('There’s no date on it, so nothing is late.');
    }
    return lines.join(' ');
  }
  function itemWhy(item){
    if(!item)return '';
    if(item.source==='commitment')return commitmentWhy((COMMITMENTS||[]).find(c=>c&&String(c.id)===String(item.sourceId)));
    if(item.source==='occurrence_outcome')return 'This was planned, and Hearth doesn’t know yet whether it happened. Your answer is kept either way.';
    if(item.source==='occurrence')return item.reason&&/email/.test(item.reason)?'From an email you accepted into Hearth.':'A plan Hearth is keeping for you.';
    if(item.source==='opportunity')return 'You told Hearth about this, and its date is close.';
    if(item.source==='proposal')return 'Hearth read this in an email and hasn’t kept anything from it yet.';
    return '';
  }
  function whyMarkup(text){
    if(!text)return '';
    return `<details class="today-why"><summary>Why this is here</summary><p>${esc(text)}</p></details>`;
  }

  /* The quiet ways further in from a plan: where it sits in the week, and asking about it. */
  function planLinksMarkup(plan){
    const id=esc(String(plan.id));
    const occurrenceId=linkedOccurrenceId(plan);
    const links=[
      occurrenceId&&exactStart(plan)!==null?`<button type="button" class="today-link" data-today-action="plan" data-plan-id="${id}" aria-label="${esc(`See ${activityLabel(plan)} with ${planTitle(plan)} in Plan`)}">View plan</button>`:'',
      canAskHearth()?`<button type="button" class="today-link" data-today-action="ask" data-plan-id="${id}" aria-label="${esc(`Ask Hearth about ${activityLabel(plan)} with ${planTitle(plan)}`)}">Ask Hearth</button>`:''
    ].filter(Boolean).join('');
    return `<div class="today-foot">${links}${whyMarkup(planWhy(plan))}</div>`;
  }

  function personChipMarkup(personId){
    const person=personId==null?null:personById(personId);
    if(!person||person.archived)return '';
    const colors=typeof catColors==='function'?catColors(person):CAT_COLORS._default;
    return `<button type="button" class="today-person" data-today-action="person" data-person-id="${esc(String(person.id))}" aria-label="${esc(`Open ${person.name}’s page`)}">
      <span class="avatar sm today-avatar" style="${avatarBG(person,colors)}" aria-hidden="true">${avatarInner(person)}</span><span class="today-person-name">${esc(person.name)}</span>
    </button>`;
  }

  /* Something for today that is not a plan card: a promise due, the user's own intention, an
     email waiting on an answer, an evening nobody has said happened.

     One shape for all of them — why, what, who, and the smallest next step — so the screen
     reads as a day rather than as four kinds of notification. The answers are the ones each
     source already had; nothing here decides anything a row did not already decide. */
  function todayItemMarkup(item){
    const attentionId=esc(item.id);
    const ask=canAskHearth()?`<button type="button" class="today-link" data-today-action="ask" data-attention-id="${attentionId}" aria-label="${esc(`Ask Hearth about: ${item.headline}`)}">Ask Hearth</button>`:'';
    let data='',line=item.headline,kicker=item.reason,actions='';
    if(item.source==='commitment'){
      const commitment=(COMMITMENTS||[]).find(c=>c&&String(c.id)===String(item.sourceId));
      if(!commitment)return '';
      const id=esc(String(commitment.id));
      data=` data-commitment-id="${id}"`;
      const kind=typeof commitmentKind==='function'?commitmentKind(commitment):item.kind;
      if(kind==='intention'&&item.band==='open')kicker='You meant to';
      if(kind==='follow_up'){
        actions=`<button type="button" class="btn primary" data-commitment-open="${id}" aria-label="${esc(`Answer: ${line}`)}">How did it go?</button>`;
      }else{
        /* Reaching out comes first only when reaching out is the thing: a promise to call Dad
           is done by calling him, and a promise to post Sarah a form is done by posting it. */
        const reach=item.personId&&commitmentIsContact(commitment)
          ?`<button type="button" class="btn primary" data-today-action="reach" data-person-id="${esc(String(item.personId))}" aria-label="${esc(`Reach out to ${item.personName||'them'}`)}">Reach out</button>`:'';
        actions=`${reach}<button type="button" class="btn ${reach?'lifecycle-secondary':'primary'}" data-today-action="done" data-commitment-id="${id}" aria-label="${esc(`Done: ${line}`)}">Done</button>
          <button type="button" class="today-rest" data-today-action="rest" data-attention-id="${attentionId}" aria-label="${esc(`Let this rest: ${line}`)}">Let it rest</button>`;
      }
    }else if(item.source==='occurrence_outcome'){
      const id=esc(String(item.sourceId));
      const dayText=Number.isFinite(item.when)?new Date(item.when).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'}):'';
      const what=`${item.headline}${dayText?`, ${dayText}`:''}`;
      data=` data-outcome-occurrence-id="${id}"`;
      kicker=`${item.reason}${dayText?` · ${dayText}`:''}`;
      line=`${item.headline} — did it happen?`;
      actions=`<button type="button" class="btn primary" data-outcome-answer="happened" data-occurrence-id="${id}" aria-label="${esc(`It happened: ${what}`)}">It happened</button>
        <button type="button" class="btn lifecycle-secondary" data-outcome-answer="did_not_happen" data-occurrence-id="${id}" aria-label="${esc(`It didn’t happen: ${what}`)}">It didn’t happen</button>`;
    }else if(item.source==='proposal'){
      const id=esc(String(item.sourceId));
      data=` data-proposal-id="${id}"`;
      actions=`${item.acceptable?`<button type="button" class="btn primary" data-proposal-accept="${id}" aria-label="${esc(`Add this to Hearth: ${item.headline}`)}">Add this</button>`:''}
        ${item.replyable?`<button type="button" class="btn ${item.acceptable?'lifecycle-secondary':'primary'}" data-attention-reply="${attentionId}" aria-label="${esc(`Write back: ${item.headline}`)}">Reply</button>`:''}
        <button type="button" class="today-rest" data-proposal-reject="${id}" aria-label="${esc(`Leave this out: ${item.headline}`)}">Not this</button>`;
    }else if(item.source==='occurrence'){
      data=` data-occurrence-id="${esc(String(item.sourceId))}"`;
      actions=`<button type="button" class="btn primary" data-today-action="plan" data-occurrence-id="${esc(String(item.sourceId))}" aria-label="${esc(`See ${item.headline} in Plan`)}">View plan</button>`;
    }else if(item.source==='opportunity'){
      data=` data-opportunity-id="${esc(String(item.sourceId))}"`;
      kicker=item.band==='today'?'Today':kicker;
    }else{
      return '';
    }
    return `<article class="today-card tending-asking" data-attention-id="${attentionId}"${data}>
      <div class="today-kicker">${esc(kicker||'')}</div>
      <p class="today-line">${esc(line)}</p>
      ${personChipMarkup(item.personId)}
      ${actions?`<div class="today-actions">${actions}</div>`:''}
      <div class="today-foot">${ask}${whyMarkup(itemWhy(item))}</div>
    </article>`;
  }
  /* Something the user said they would do, shown beside the plans rather than only as the
     one question above them.

     Tending's job is "what deserves my attention", not "what open plans exist" — and a
     promise due on Thursday deserves attention in a way that a plan for next month does
     not. Until now the only commitment Tending could show was a single card at the top,
     one per session, and everything else Hearth was holding stayed invisible until its
     turn came round.

     Deliberately a row and not a card. A commitment is smaller than a plan: there is no
     time, no place, nobody to meet, and usually nothing to do but the thing itself. Giving
     it the same weight as a dinner would turn the screen into a task list, which is the one
     shape this surface must never take. */
  function commitmentRowMarkup(c){
    const id=esc(String(c.id));
    const kind=typeof commitmentKind==='function'?commitmentKind(c):'follow_up';
    /* A commitment carries `personName` only when whoever wrote it happened to denormalise
       one. Reading only that field had the row saying "You told them you'd…" directly under
       a brief that said "You told Mum you'd…", from the same record — two sentences about
       one promise disagreeing about who it is to. The person is the source of truth. */
    const owner=c.personName||(typeof personById==='function'?(personById(c.personId)||{}).name:'')||'';
    const first=owner?String(owner).split(' ')[0]:'them';
    const what=String(c.text||'').trim();
    const line = kind==='promise' ? (what?`You told ${first} you’d ${what}`:`A promise to ${first}`)
      : kind==='intention' ? (what?`You wanted to ${what}`:`You wanted to reach out to ${first}`)
      : kind==='reminder' ? (what?what:`Something about ${first}`)
      : `How it went with ${first}`;
    const label = kind==='promise'?'Promised':kind==='intention'?'You meant to':kind==='reminder'?'Reminder':'Follow up';
    /* Only a date the user actually gave. `commitmentDueAt` falls back to when the record
       was written so that ripeness and ordering have something to work with, and reading
       that fallback here put "· Today" on "I should catch up with Jake sometime" and
       "· Overdue" on it the next morning — a deadline Hearth invented and then held the
       user to. Undated is undated, and the row simply carries no time. */
    const due=Number(c&&c.dueAt);
    const when=Number.isFinite(due)&&due>0?bucketFor(due):'';
    return `<div class="tending-commitment tending-asking" data-commitment-id="${id}">
      <div class="tc-main">
        <div class="tc-label">${esc(label)}${when?` · ${esc(when)}`:''}</div>
        <div class="tc-line">${esc(line)}</div>
      </div>
      <button type="button" class="tc-open" data-commitment-open="${id}" aria-label="${esc(`Answer: ${line}`)}">Open</button>
    </div>`;
  }

  /* Something Hearth was told once, whose date has come close enough to be worth seeing
     again. Derived on every read from canonical life context — there is no opportunity
     store, and nothing here is remembered between renders — so this is a third projection
     alongside plans and commitments rather than a fourth thing to keep in step.

     Two at most, and below both of them on the screen. A plan and a promise are things the
     user decided; this is only Hearth noticing, and it should never outrank either. */
  const TENDING_OPPORTUNITY_LIMIT = 5;
  let opportunityProjection = null;
  function currentOpportunityProjection(){
    if(!window.HearthOpportunity || !window.HearthLifeContext) return null;
    if(!opportunityProjection){
      try{
        opportunityProjection = window.HearthOpportunity.createOpportunityProjection({
          lifeContext: window.HearthLifeContext,
          getPeople: () => (typeof PEOPLE!=='undefined' && Array.isArray(PEOPLE)) ? PEOPLE : [],
          getOccurrences: () => window.HearthCalendarStack?.occurrences || null,
          getCommitments: () => (typeof COMMITMENTS!=='undefined' && Array.isArray(COMMITMENTS)) ? COMMITMENTS : []
        });
      }catch(e){ return null; }
    }
    return opportunityProjection;
  }
  function tendingOpportunities(){
    const projection=currentOpportunityProjection();
    if(!projection) return [];
    try{ return projection.surfaced({limit:TENDING_OPPORTUNITY_LIMIT}); }catch(e){ return []; }
  }

  /* ── What deserves attention, as one question rather than five ─────────────────────────

     Tending used to ask each source separately — ripe commitments capped at three, noticed
     opportunities capped at two, in that fixed order — which meant the order on screen was
     decided by which `for` loop ran first rather than by what was actually pressing. A
     promise overdue since Tuesday sat underneath a birthday three weeks out because
     commitments happened to be composed before opportunities, and neither list could ever
     see the other.

     `js/domain/attention.js` is now the single answer. It reads the same canonical stores,
     scores them against one frozen table, drops what the user has already dismissed, and
     hands back one ordered list. The markup below is unchanged — a commitment still renders
     through `commitmentRowMarkup`, an opportunity still through `opportunityRowMarkup` —
     because what needed replacing was the ordering, not the rows. */
  function hearthAttention(){
    if(window.HearthAttention) return window.HearthAttention;
    if(!window.HearthAttentionModel) return null;
    try{
      window.HearthAttention = window.HearthAttentionModel.createAttentionProjection({
        store: window.HearthAttentionState || null,
        getPeople: () => (typeof PEOPLE!=='undefined' && Array.isArray(PEOPLE)) ? PEOPLE : [],
        /* The same eligibility Tending has always applied — open, unarchived, ripe, and
           capped — rather than the raw array. Attention decides the order between sources;
           what counts as a commitment worth showing at all was already decided here. */
        getCommitments: () => tendingCommitments(),
        getOccurrences: () => window.HearthCalendarStack?.occurrences || null,
        opportunities: currentOpportunityProjection(),
        /* The ingestion runtime rather than the bare store, so accepting from Tending goes
           through Phase 08's own gate and its canonical writes. */
        proposals: typeof window.hearthExternalContext==='function' ? window.hearthExternalContext() : null,
        journalEntries: window.HearthJournal || null,
        /* Tending already draws a plan as a card. The same evening must not also become a
           row underneath it, so an occurrence a plan is projecting is marked as already
           surfaced rather than surfaced twice. */
        hasPlanCard: occurrence => (PLANS||[]).some(plan => !plan.done
          && String(linkedOccurrenceId(plan)||'')===String(occurrence.id)),
        /* Whether the message behind a row can actually be answered. The reply runtime is
           the only thing that knows — it holds the providers, and it applies the same
           strict person resolution a send would — so the row asks it rather than guessing
           from the fact that something arrived by email. With no runtime and no provider
           this is false everywhere, and no row offers Reply. */
        canReply: candidate => {
          const replies=typeof window.hearthEmailReplies==='function'?window.hearthEmailReplies():null;
          return !!replies&&replies.replyable(candidate);
        },
        commitmentLeadMs: typeof COMMITMENT_LEAD_MS==='number' ? COMMITMENT_LEAD_MS : undefined,
        /* How long "did it happen?" is asked about an evening no card holds: the fortnight a
           plan card already stays after its own evening, so the same question lasts the same
           time whichever way the plan was made. */
        outcomeWindowDays: typeof PLAN_FADE_DAYS==='number' ? PLAN_FADE_DAYS : undefined
      });
    }catch(e){ return null; }
    return window.HearthAttention;
  }
  window.hearthAttention=hearthAttention;

  /* How many rows Tending will carry at once. Five, which is what the two old caps added up
     to — capacity is finite and a surface that shows everything shows nothing. What changed
     is that the five are now chosen by what is pressing rather than reserved per source. */
  const TENDING_ATTENTION_LIMIT = 5;
  function tendingAttention(){
    const attention=hearthAttention();
    if(!attention) return [];
    try{ return attention.surfaced({limit:TENDING_ATTENTION_LIMIT, presentation:'row'}); }
    catch(e){ return []; }
  }

  /* Something read in an email that nobody has answered yet.

     Phase 08 could read a message into a structured proposal and had nowhere to ask about
     it. This is that place, and the answer still goes back through Phase 08 — "Add this"
     calls its accept, "Not this" calls its reject, and neither writes anything here.

     The email's own sentence is quoted rather than paraphrased, for the same reason an
     opportunity quotes the user's fact back: Hearth did not hear the conversation, it read
     one line, and showing the line is the honest form of what it knows. */
  function proposalRowMarkup(item){
    const id=esc(String(item.sourceId));
    return `<div class="tending-commitment tending-attention tending-asking" data-attention-id="${esc(item.id)}" data-proposal-id="${id}">
      <div class="tc-main">
        <div class="tc-label">${esc(item.reason)}</div>
        <div class="tc-line">${esc(item.headline)}</div>
      </div>
      <div class="tc-actions">
        ${item.acceptable?`<button type="button" class="tc-open" data-proposal-accept="${id}" aria-label="${esc(`Add this to Hearth: ${item.headline}`)}">Add this</button>`:''}
        ${item.replyable?`<button type="button" class="tc-open" data-attention-reply="${esc(item.id)}" aria-label="${esc(`Write back: ${item.headline}`)}">Reply</button>`:''}
        <button type="button" class="tc-open tc-quiet" data-proposal-reject="${id}" aria-label="${esc(`Leave this out: ${item.headline}`)}">Not this</button>
      </div>
    </div>`;
  }

  /* The end of a day, offered once. Dismissing it answers only today — the row's identity
     carries the date, so tomorrow evening is a different question rather than a suppression
     that has to be remembered and reset. Nothing is written by showing this. */
  function journalInvitationRowMarkup(item){
    return `<div class="tending-commitment tending-attention tending-asking" data-attention-id="${esc(item.id)}" data-journal-day="${esc(item.sourceId)}">
      <div class="tc-main">
        <div class="tc-label">${esc(item.reason)}</div>
        <div class="tc-line">${esc(item.headline)}</div>
      </div>
      <div class="tc-actions">
        <button type="button" class="tc-open" data-journal-write="${esc(item.sourceId)}" aria-label="Write about today">Tell Hearth</button>
        <button type="button" class="tc-open tc-quiet" data-attention-dismiss="${esc(item.id)}" aria-label="Not tonight">Not tonight</button>
      </div>
    </div>`;
  }

  /* Something already on the day that Tending is not already drawing as a card — in practice
     a plan accepted from an email, which is a real occurrence with no plan projected over it.
     Opens the person it is with, because that is where everything else about them lives. */
  function occurrenceRowMarkup(item){
    return `<div class="tending-commitment tending-attention" data-attention-id="${esc(item.id)}" data-occurrence-id="${esc(String(item.sourceId))}">
      <div class="tc-main">
        <div class="tc-label">${esc(item.reason)}</div>
        <div class="tc-line">${esc(item.headline)}</div>
      </div>
      ${item.personId?`<button type="button" class="tc-open" data-opportunity-open="${esc(String(item.personId))}" aria-label="${esc(`Open ${item.personName||'them'}`)}">Open</button>`:''}
    </div>`;
  }

  /* A plan whose time is over, that nobody has said happened.

     The clock is not evidence that an evening took place, so Hearth asks — once the plan is
     over, about that one plan, by its own id. Both answers go to the one settlement every
     path shares, through the command layer, which is what makes a second tap, a second
     device or a row left stale harmless.

     The row carries the plan's date because two dinners with the same person in one week
     are two questions, and an answer must never be able to land on the other one. */
  function outcomeRowMarkup(item){
    const id=esc(String(item.sourceId));
    const day=Number.isFinite(item.when)?new Date(item.when).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'}):'';
    const what=`${item.headline}${day?`, ${day}`:''}`;
    return `<div class="tending-commitment tending-attention tending-asking" data-attention-id="${esc(item.id)}" data-outcome-occurrence-id="${id}">
      <div class="tc-main">
        <div class="tc-label">${esc(item.reason)}${day?` · ${esc(day)}`:''}</div>
        <div class="tc-line">${esc(item.headline)} — did it happen?</div>
      </div>
      <div class="tc-actions">
        <button type="button" class="tc-open" data-outcome-answer="happened" data-occurrence-id="${id}" aria-label="${esc(`It happened: ${what}`)}">It happened</button>
        <button type="button" class="tc-open tc-quiet" data-outcome-answer="did_not_happen" data-occurrence-id="${id}" aria-label="${esc(`It didn’t happen: ${what}`)}">It didn’t happen</button>
      </div>
    </div>`;
  }

  /* One attention item, drawn by whichever renderer already owned its shape. */
  function attentionRowMarkup(item){
    if(item.source==='commitment'){
      /* The follow-up card above may already be asking about exactly this promise, in the
         same words, with three answers under it. A row saying it again turns one question
         into two things to read and gives the user two places to answer it from. Whichever
         is asking, the promise is on the screen once. */
      if(hhActiveIntention && String(hhActiveIntention.id)===String(item.sourceId)
        && (document.getElementById('tendingFollowUp')?.innerHTML||'').trim()) return '';
      const commitment=(COMMITMENTS||[]).find(c=>c&&String(c.id)===String(item.sourceId));
      return commitment?commitmentRowMarkup(commitment):'';
    }
    if(item.source==='opportunity'){
      const noticed=tendingOpportunities().find(o=>String(o.id)===String(item.sourceId));
      return noticed?opportunityRowMarkup(noticed):'';
    }
    if(item.source==='proposal') return proposalRowMarkup(item);
    if(item.source==='journal_invitation') return journalInvitationRowMarkup(item);
    if(item.source==='occurrence') return occurrenceRowMarkup(item);
    if(item.source==='occurrence_outcome') return outcomeRowMarkup(item);
    return '';
  }

  /* The on-screen morning brief stood here. Phase 18 retired it from Tending: the Today
     section is now the first thing on the screen and holds the same pressing items, from the
     same attention list, in the same order — so a brief above it could only ever print those
     items a second time. `attention.brief()` is untouched and still composes the morning
     notification, which is the one place a summary is genuinely shorter than what it
     summarises. */

  /* Hearth hands the fact back with its date and stops there. It does not say what the user
     should do about someone moving away, because it does not know — and a suggestion built
     from a sentence it half-understood is exactly the kind of confident wrongness that makes
     a person stop trusting the rest. The row is the user's own words and a date. */
  function opportunityRowMarkup(o){
    const first=String(o.subject?.name||'').split(' ')[0]||'them';
    const when=bucketFor(o.relevantUntil);
    const line=`${first} — ${String(o.text||'').trim()}`;
    return `<div class="tending-commitment" data-opportunity-id="${esc(String(o.id))}">
      <div class="tc-main">
        <div class="tc-label">${esc(when||'Coming up')}</div>
        <div class="tc-line">${esc(line)}</div>
      </div>
      <button type="button" class="tc-open" data-opportunity-open="${esc(String(o.subject?.personId||''))}" aria-label="${esc(`Open ${first}`)}">Open</button>
    </div>`;
  }

  /* What is worth putting on the screen now. Ripe commitments only — a promise due next
     week is being held, not surfaced — and capped, because capacity is finite and a
     surface that shows everything is a surface that shows nothing. */
  const TENDING_COMMITMENT_LIMIT = 3;
  function tendingCommitments(){
    if(typeof commitmentIsRipe!=='function') return [];
    return (COMMITMENTS||[])
      .filter(c=>c && c.status==='open' && commitmentIsRipe(c))
      .filter(c=>{ const p=personById(c.personId); return !p || !p.archived; })
      .sort((a,b)=>commitmentDueAt(a)-commitmentDueAt(b) || (a.made||0)-(b.made||0))
      .slice(0, TENDING_COMMITMENT_LIMIT);
  }

  /* The day, composed: what is for today, what is coming up, or that nothing needs the user.

     `attention.js` still decides what deserves attention and in what order, and
     `js/domain/tending-day.js` only sorts that answer into today and later. Both lists are
     read fresh on every render, so an answer given anywhere — a tap here, a sentence to the
     hearth, a calendar moving an evening — is on this screen the next time it draws. */
  function composeTendingDay(open){
    const attention=hearthAttention();
    let cards=[],rows=[];
    try{ cards=attention?attention.surfaced({limit:25,presentation:'card'}):[]; }catch(e){ cards=[]; }
    try{ rows=tendingAttention(); }catch(e){ rows=[]; }
    const items=[...cards,...rows];
    const plans=open.map(plan=>({id:String(plan.id),occurrenceId:linkedOccurrenceId(plan),start:exactStart(plan),phase:phaseFor(plan)}));
    const Day=window.HearthTendingDay;
    const questionPriority=window.HearthAttentionModel?.BASE_PRIORITY?.occurrence_outcome;
    if(!Day){
      // Without the layout module Tending draws what it drew before Phase 18: plans, then rows.
      return {today:plans.slice(0,1).map(p=>({key:`plan:${p.id}`,type:'plan',planId:p.id})),
        later:[...plans.slice(1).map(p=>({key:`plan:${p.id}`,type:'plan',planId:p.id})),...rows.map(item=>({key:`item:${item.id}`,type:'item',item}))],
        quiet:!plans.length&&!rows.length,items:rows};
    }
    return {...Day.composeDay({plans,items,questionPriority:Number.isFinite(questionPriority)?questionPriority:undefined}),items:rows};
  }

  function renderLifecyclePlans(){
    const peopleHost=document.getElementById('people'),restHost=document.getElementById('peopleRest');
    if(!peopleHost)return;
    const open=(typeof tendingOpenPlans==='function'?tendingOpenPlans():[]).slice().sort((a,b)=>planSortValue(a)-planSortValue(b));
    const day=composeTendingDay(open);
    const attentionItems=day.items;
    const planFor=id=>open.find(plan=>String(plan.id)===String(id));
    const todayMarkup=day.today.map(entry=>entry.type==='plan'
      ? (planFor(entry.planId)?cardMarkup(planFor(entry.planId),'today'):'')
      : todayItemMarkup(entry.item)).filter(Boolean);
    const laterMarkup=day.later.map(entry=>entry.type==='plan'
      ? (planFor(entry.planId)?cardMarkup(planFor(entry.planId),'later'):'')
      : attentionRowMarkup(entry.item)).filter(Boolean);
    peopleHost.innerHTML='';if(restHost)restHost.innerHTML='';
    const sectionRow=document.querySelector('#screen-home .section-row');
    /* "Coming up" heads what is ahead, so it appears only when something is. */
    if(sectionRow)sectionRow.style.display=laterMarkup.length?'flex':'none';
    const hasPeople=(PEOPLE||[]).some(person=>!person.archived);
    if(!todayMarkup.length && !laterMarkup.length && !hasPeople){
      peopleHost.innerHTML=`<div class="today-empty ui"><div class="today-empty-title">This is where what deserves your attention lives.</div><div class="today-empty-sub">Add someone who matters, or just tell Hearth what’s on your mind.</div><button class="btn primary" style="margin-top:18px" onclick="openAddPerson()">Add someone</button></div>`;
    }else if(!todayMarkup.length){
      /* A day with nothing for today is the product working. It says so, and says what
         Hearth is doing instead, and it offers nothing to do — no button here is the point. */
      peopleHost.innerHTML=`<div class="today-empty today-quiet ui" role="status"><div class="today-empty-title">Nothing needs you right now.</div><div class="today-empty-sub">${laterMarkup.length?'Hearth is holding what’s coming up, so today is yours.':'That is a good week, not an empty one. Hearth is still holding everything you told it.'}</div></div>`;
    }else{
      peopleHost.innerHTML=todayMarkup.join('');
    }
    if(restHost)restHost.innerHTML=laterMarkup.join('');
    /* Recorded only when the user is actually looking at Tending. A background refresh
       marking things seen would quietly retire the one nudge they never got. */
    const home=document.getElementById('screen-home');
    if(home && home.style.display!=='none' && attentionItems.length){
      const attention=hearthAttention();
      try{ attention&&attention.markSeen(attentionItems.map(item=>item.id)); }catch(e){}
    }
    if(typeof renderCircle==='function')renderCircle();
    if(typeof renderHearth==='function')renderHearth();
    if(typeof window.renderHearthEveningLegend==='function')window.renderHearthEveningLegend();
    const count=(PEOPLE||[]).filter(person=>!person.archived).length;
    const profileCount=document.getElementById('profCount');if(profileCount)profileCount.textContent=typeof peopleCountLabel==='function'?peopleCountLabel(count):`${count} people`;
    const hearthText=document.getElementById('hearthText');if(hearthText)hearthText.textContent='Hearth is holding what matters, so it does not all have to stay in your head.';
    armPhaseTimer(open);
  }
  function phaseSignature(plans){return (plans||[]).map(plan=>`${String(plan.id)}:${phaseFor(plan)}`).join('|');}
  function renderedPhaseSignature(){return [...document.querySelectorAll('.lifecycle-plan-card')].map(card=>`${card.dataset.lifecyclePlanId}:${card.dataset.lifecyclePhase}`).join('|');}
  function armPhaseTimer(openPlans){
    clearTimeout(phaseTimer);phaseTimer=0;
    const home=document.getElementById('screen-home');
    if(!home||home.style.display==='none')return;
    const now=Date.now();
    const next=(openPlans||[]).map(exactStart).filter(ts=>ts!==null&&ts>now).sort((a,b)=>a-b)[0];
    const delay=next?Math.max(30,Math.min(TIMER_MAX_MS,next-now+20)):TIMER_MAX_MS;
    phaseTimer=setTimeout(()=>{
      if(document.visibilityState==='hidden')return;
      const current=(typeof tendingOpenPlans==='function'?tendingOpenPlans():[]).slice().sort((a,b)=>planSortValue(a)-planSortValue(b));
      if(phaseSignature(current)!==renderedPhaseSignature())renderLifecyclePlans();
      else armPhaseTimer(current);
    },delay);
  }

  function ensureModal(){
    if(document.getElementById('hearthLifecycleSheet'))return;
    document.body.insertAdjacentHTML('beforeend',`<div class="lifecycle-overlay" id="hearthLifecycleOverlay"></div><section class="lifecycle-sheet" id="hearthLifecycleSheet" role="dialog" aria-modal="true" aria-labelledby="hearthLifecycleTitle" aria-hidden="true" inert><div class="lifecycle-sheet-grab" aria-hidden="true"></div><div id="hearthLifecycleBody"></div></section><div class="sr-only" id="hearthLifecycleLive" role="status" aria-live="polite" aria-atomic="true"></div>`);
    document.getElementById('hearthLifecycleOverlay').addEventListener('click',closeModal);
    document.getElementById('hearthLifecycleSheet').addEventListener('click',modalClick);
    document.getElementById('hearthLifecycleSheet').addEventListener('change',modalChange);
    document.getElementById('hearthLifecycleSheet').addEventListener('input',modalInput);
  }
  function presentModal(mode){
    ensureModal();
    const sheet=document.getElementById('hearthLifecycleSheet'),overlay=document.getElementById('hearthLifecycleOverlay');
    modalReturnFocus=document.activeElement;
    sheet.dataset.mode=mode;sheet.classList.add('show');sheet.removeAttribute('aria-hidden');sheet.inert=false;overlay.classList.add('show');
    const phone=document.querySelector('.phone');if(phone){shellWasInert=phone.inert;phone.inert=true;}
    document.addEventListener('keydown',modalKeydown,true);
    requestAnimationFrame(()=>document.getElementById('hearthLifecycleTitle')?.focus({preventScroll:true}));
  }
  function closeModal(){
    const sheet=document.getElementById('hearthLifecycleSheet'),overlay=document.getElementById('hearthLifecycleOverlay');
    if(!sheet?.classList.contains('show'))return;
    sheet.classList.remove('show');sheet.setAttribute('aria-hidden','true');sheet.inert=true;overlay?.classList.remove('show');
    const phone=document.querySelector('.phone');if(phone)phone.inert=shellWasInert;
    document.removeEventListener('keydown',modalKeydown,true);
    /* Resolved when focus is actually moved, not now.

       Anything that re-renders Tending between this frame and the next replaces the card
       elements, and a node captured here would by then be detached — focusing it silently
       does nothing and the user lands on the document body. That became reachable once a
       plan edit could refresh the shelf on its way out, so the card is looked up again
       inside the frame that uses it. The plan id is a string and survives any re-render. */
    const returnTargetIsUseful=modalReturnFocus&&modalReturnFocus!==document.body&&modalReturnFocus!==document.documentElement&&document.contains(modalReturnFocus);
    const returnTarget=returnTargetIsUseful?modalReturnFocus:null;
    const focusPlanId=activePlanId?String(activePlanId):null;
    modalReturnFocus=null;activePlanId=null;activeMemoryId=null;
    delete window.__hearthCompletedMemoryContext;
    requestAnimationFrame(()=>{
      const card=focusPlanId?[...document.querySelectorAll('.lifecycle-plan-card')].find(item=>item.dataset.lifecyclePlanId===focusPlanId):null;
      const target=(returnTarget&&document.contains(returnTarget)?returnTarget:null)
        ||card||document.querySelector('.lifecycle-plan-card,#hearthEveningLegend');
      if(target)target.focus({preventScroll:true});
    });
  }
  function modalKeydown(event){
    const sheet=document.getElementById('hearthLifecycleSheet');if(!sheet?.classList.contains('show'))return;
    if(event.key==='Escape'){event.preventDefault();closeModal();return;}
    if(event.key!=='Tab')return;
    const focusable=[...sheet.querySelectorAll('button,input,textarea,select,[tabindex]:not([tabindex="-1"])')].filter(element=>!element.disabled&&element.offsetParent!==null);
    if(!focusable.length)return;
    const first=focusable[0],last=focusable[focusable.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }
  function localParts(ts){
    if(ts===null)return {date:'',time:''};
    const date=new Date(ts),pad=value=>String(value).padStart(2,'0');
    return {date:`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`,time:`${pad(date.getHours())}:${pad(date.getMinutes())}`};
  }
  function parseLocal(dateValue,timeValue){
    const date=/^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue||''),time=/^(\d{2}):(\d{2})$/.exec(timeValue||'');
    if(!date||!time)return null;
    const made=new Date(+date[1],+date[2]-1,+date[3],+time[1],+time[2],0,0);
    return made.getFullYear()===+date[1]&&made.getMonth()===+date[2]-1&&made.getDate()===+date[3]&&made.getHours()===+time[1]&&made.getMinutes()===+time[2]?made.getTime():null;
  }
  function openEditor(planId){
    const plan=planById(planId);if(!plan)return;
    ensureModal();activePlanId=String(plan.id);activeMemoryId=null;
    const parts=localParts(exactStart(plan)),undated=exactStart(plan)===null,minutes=durationMinutes(plan);
    document.getElementById('hearthLifecycleBody').innerHTML=`<div class="lifecycle-sheet-head"><div><div class="lifecycle-sheet-kicker">Plan details</div><h2 id="hearthLifecycleTitle" tabindex="-1">Edit ${esc(planTitle(plan))}</h2></div><button type="button" class="lifecycle-close" data-lifecycle-modal="close" aria-label="Close plan editor">×</button></div>
      <form id="hearthLifecycleEditForm" novalidate>
        <label class="lifecycle-field"><span>Activity</span><input id="hleActivity" value="${esc(plan.activity||'')}" maxlength="120" autocomplete="off"></label>
        <label class="lifecycle-field"><span>Details</span><textarea id="hleDetails" rows="3" maxlength="500">${esc(plan.details||plan.what||'')}</textarea></label>
        <label class="lifecycle-check"><input type="checkbox" id="hleUndated"${undated?' checked':''}><span>Keep this without an exact time</span></label>
        <div class="lifecycle-time-fields">
          <label class="lifecycle-field"><span>Date</span><input type="date" id="hleDate" value="${esc(parts.date)}"${undated?' disabled':''}></label>
          <label class="lifecycle-field"><span>Start time</span><input type="time" id="hleTime" value="${esc(parts.time)}"${undated?' disabled':''}></label>
        </div>
        <label class="lifecycle-field"><span>Duration</span><select id="hleDuration">${[30,45,60,90,120].map(value=>`<option value="${value}"${value===minutes?' selected':''}>${value<60?`${value} minutes`:value===60?'1 hour':`${value/60} hours`}</option>`).join('')}</select></label>
        <p class="lifecycle-form-error" id="hleError" role="alert"></p>
        <div class="lifecycle-sheet-actions"><button type="button" class="btn lifecycle-secondary" data-lifecycle-modal="close">Not now</button><button type="submit" class="btn primary">Save changes</button></div>
      </form>`;
    document.getElementById('hearthLifecycleEditForm').addEventListener('submit',saveEditor);
    presentModal('edit');
  }
  async function saveEditor(event){
    event.preventDefault();
    const plan=planById(activePlanId);if(!plan)return;
    const error=document.getElementById('hleError');error.textContent='';
    const activity=document.getElementById('hleActivity').value.trim();
    const details=document.getElementById('hleDetails').value.trim();
    const undated=document.getElementById('hleUndated').checked;
    const minutes=Number(document.getElementById('hleDuration').value)||60;
    const start=undated?null:parseLocal(document.getElementById('hleDate').value,document.getElementById('hleTime').value);
    if(!activity&&!details){error.textContent='Add an activity or a few plan details.';return;}
    if(!undated&&start===null){error.textContent='Choose a date and time Hearth can read.';return;}
    if(!undated&&start<Date.now()-60000){error.textContent='Choose a current or future time for this plan.';return;}
    const occurrenceId=linkedOccurrenceId(plan),commands=calendarCommands(),onCalendar=hasCalendarEvent(plan);
    if(undated&&onCalendar){error.textContent='This plan is on your calendar. Choose another exact time instead of removing it here.';return;}
    let receipt=null;
    if(occurrenceId&&commands){
      /* Dropping the time from a plan that is not on any calendar is an ordinary local
         edit, so it goes the local route rather than through the command that exists to
         move a calendar event. */
      receipt=undated
        ? await commands.propose_occurrence_change(occurrenceId,{title:details||activity,startDate:null,endDate:null})
        : await commands.update_calendar_event(occurrenceId,{title:details||activity,startDate:start,endDate:start+minutes*60000});
      if(!receipt?.ok){error.textContent=receipt?.message||'Nothing was changed.';return;}
    }else if(hasLegacyCalendarLink(plan)){
      const agreed=window.confirm('Save this change in Hearth? This older calendar entry cannot be updated from this plan and will keep its earlier details. No one will be contacted.');
      if(!agreed)return;
    }
    const saved=mutatePlan(plan.id,target=>{
      target.activity=activity;target.details=details;target.what=details||activity;
      target.durationMinutes=minutes;target.duration=minutes===60?'1 hour':minutes<60?`${minutes} minutes`:`${minutes/60} hours`;
      if(undated){delete target.whenTimestamp;delete target.whenLabel;target.when=target.when||'This week';}
      else{target.whenTimestamp=start;target.whenLabel=new Date(start).toLocaleString(undefined,{weekday:'long',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});target.when=bucketFor(start);}
      target.updatedAt=Date.now();target.stateLog=Array.isArray(target.stateLog)?target.stateLog:[];target.stateLog.push({state:target.state||'reach_out_later',at:Date.now(),edited:true});
    });
    if(!saved){error.textContent='Hearth could not save this change. The plan is still as it was.';return;}
    renderLifecyclePlans();renderProfileHistory(openPersonId);
    closeModal();
    const suffix=receipt?.externalWritten?' Apple Calendar is up to date.':hasLegacyCalendarLink(plan)?' The older calendar entry is unchanged.':'';
    announce(`Plan updated.${suffix}`);if(typeof showToast==='function')showToast(`Plan updated.${suffix}`);
  }
  function modalInput(event){
    if(event.target.id==='hleUndated')return;
  }
  function modalChange(event){
    if(event.target.id==='hleUndated'){
      const disabled=event.target.checked;
      ['hleDate','hleTime'].forEach(id=>{const field=document.getElementById(id);if(field)field.disabled=disabled;});
    }
  }

  async function cancelPlan(planId){
    const plan=planById(planId);if(!plan||phaseFor(plan)!=='before')return;
    const occurrenceId=linkedOccurrenceId(plan),commands=calendarCommands(),onCalendar=hasCalendarEvent(plan);
    /* Hearth asks its own question first, always. Letting go of a plan is the user's
       decision whether or not a calendar is involved, and the command layer's confirmation
       is about the external write specifically — it stays silent when there is nothing
       outside Hearth to touch, which must not become a plan cancelling without being
       asked about. */
    const copy=onCalendar
      ? 'Cancel this plan and remove it from your calendar? It will leave Tending and stay in the profile history. No one will be contacted.'
      : hasLegacyCalendarLink(plan)
        ? 'Cancel this plan in Hearth? Its older calendar entry cannot be removed from here and will stay in Calendar. No one will be contacted.'
        : 'Cancel this plan? It will leave Tending and stay in the profile history. No one will be contacted.';
    if(!window.confirm(copy))return;
    let receipt=null;
    if(occurrenceId&&commands){
      // The sentence above already named the calendar, so the command does not ask again.
      const run=()=>commands.cancel_occurrence(occurrenceId,{externalAction:onCalendar?'delete':'leave'});
      receipt=onCalendar&&window.HearthCalendarStack?.reviewed
        ? await window.HearthCalendarStack.reviewed('tending_cancel_plan',run)
        : await run();
      if(!receipt?.ok){announce(receipt?.message||'Nothing was changed.');return;}
    }
    if(!mutatePlan(plan.id,target=>{target.outcome='cancelled';target.cancellationOutcome='cancelled';target.cancelledAt=Date.now();setPlanState(target,'released');}))return;
    renderLifecyclePlans();renderProfileHistory(openPersonId);
    requestAnimationFrame(()=>document.querySelector('.lifecycle-plan-card,#hearthEveningLegend')?.focus({preventScroll:true}));
    const message=receipt?.message||'Plan canceled. It remains in profile history. No one was contacted.';
    announce(message);if(typeof showToast==='function')showToast(message+(hasLegacyCalendarLink(plan)?' The calendar entry is unchanged.':''));
  }
  /* The card's answer belongs to the plan, and the bridge carries it to the occurrence.
     `mutatePlan` writes through a verified path that raises no `state:plans`, so without this
     the canonical record went on reading "still standing" — no contact recorded, nothing
     cancelled — until the next launch reconciled it, and every read of the occurrence
     disagreed with the card the user had just answered. */
  function carryPlanOutcome(){
    if(typeof window.hearthReconcilePlans==='function')window.hearthReconcilePlans('plan-outcome');
  }
  function didNotHappen(planId){
    const plan=planById(planId);if(!plan||phaseFor(plan)!=='after')return;
    if(!mutatePlan(plan.id,target=>{target.outcome='did_not_happen';target.didNotHappenAt=Date.now();target.closedAt=Date.now();setPlanState(target,'completed');}))return;
    carryPlanOutcome();
    renderLifecyclePlans();renderProfileHistory(openPersonId);
    requestAnimationFrame(()=>document.querySelector('.lifecycle-plan-card,#hearthEveningLegend')?.focus({preventScroll:true}));
    announce('Marked as didn’t happen. No memory was created.');
    if(typeof showToast==='function')showToast('This plan left Tending and remains in profile history. No memory was created.');
  }
  function verifiedFactualMemory(plan){
    const ids=planPersonIds(plan),snapshot=participantSnapshot(plan),key=`completed-plan:${plan.id}`,text=factualMemoryText(plan);
    const memory=window.HearthMemories?.create?.({text,factualText:text,reflectionText:'',ts:exactStart(plan)||Date.now(),createdAt:Date.now(),source:'completed_plan',kind:'event',tone:'neutral',detailed:false,personIds:ids,participantSnapshot:snapshot,scope:ids.length>1?'group':ids.length===1?'person':'weekly',sourceContext:{sourceType:'plan',sourceId:String(plan.id)},idempotencyKey:key});
    if(!memory)return null;
    const verified=window.HearthMemories?.find?.(memory.id);
    return verified&&verified.idempotencyKey===key?verified:null;
  }
  function openMemoryFollowUp(plan,memory){
    ensureModal();activePlanId=String(plan.id);activeMemoryId=String(memory.id);
    const agentAvailable=!!window.HearthAgent?.isAvailable?.();
    window.__hearthCompletedMemoryContext={planId:String(plan.id),memoryId:String(memory.id),personIds:planPersonIds(plan)};
    document.getElementById('hearthLifecycleBody').innerHTML=`<div class="lifecycle-sheet-head"><div><div class="lifecycle-sheet-kicker">Memory kept</div><h2 id="hearthLifecycleTitle" tabindex="-1">Add anything else?</h2></div><button type="button" class="lifecycle-close" data-lifecycle-modal="finish" aria-label="Finish for now">×</button></div>
      <p class="lifecycle-memory-fact">${esc(memory.factualText||memory.text)}</p>
      <p class="lifecycle-memory-invite">The factual memory is already safe. You can add detail without creating another record.</p>
      <div class="lifecycle-follow-actions">${agentAvailable?'<button type="button" class="showup-option" data-lifecycle-modal="speak"><b>Speak or record details</b><span>Activate the Hearth agent to add what you remember.</span></button>':'<button type="button" class="showup-option" data-lifecycle-modal="manual"><b>Write details</b><span>Realtime voice is not available. Nothing was sent.</span></button>'}<button type="button" class="showup-option" id="hearthLifecycleMediaButton" data-lifecycle-modal="media"><b>Add a photo or video</b><span>Keep one attachment on this device in this prototype.</span></button><button type="button" class="showup-back" data-lifecycle-modal="finish">Finish for now</button></div>
      <input class="sr-only" id="hearthLifecycleMedia" type="file" tabindex="-1" aria-label="Choose one photo or video" accept="image/png,image/jpeg,image/gif,image/webp,image/heic,image/heif,video/mp4,video/webm,video/quicktime">
      <div id="hearthLifecycleManual"></div><div id="hearthLifecycleMediaPreview" class="lifecycle-media-preview"></div><p class="lifecycle-form-error" id="hearthLifecycleFollowError" role="alert"></p>`;
    presentModal('followup');
  }
  async function happened(planId){
    const plan=planById(planId);if(!plan||phaseFor(plan)!=='after')return;
    const memory=verifiedFactualMemory(plan);
    if(!memory){announce('Hearth could not save the factual memory. The plan is still in Tending.');if(typeof showToast==='function')showToast('The memory couldn’t be verified, so the plan is still in Tending.');return;}
    if(!mutatePlan(plan.id,target=>{target.outcome='happened';target.happenedAt=Date.now();target.completedMemoryId=memory.id;target.reflectionMemoryKeptAt=Date.now();setPlanState(target,'reflected');})){
      announce('The factual memory is safe, but Hearth could not close the plan.');return;
    }
    carryPlanOutcome();
    renderLifecyclePlans();renderProfileHistory(openPersonId);if(typeof renderTalesLibrary==='function')renderTalesLibrary();
    announce('Factual memory saved. You can add details or finish for now.');openMemoryFollowUp(plan,memory);
  }
  /* The outreach clock, moved by an evening the user said happened — and put back if they
     later say it didn't.

     `lastTended` is set from many places and none of them say why, so taking one of its moves
     back would otherwise be a guess about which. The answer records the move it made, on the
     person beside the clock: which occurrence, what it set, and what was there before. That
     record is the whole causal link, and it is only ever read to undo the move it describes.

     It moves to when the evening was held — the same time the occurrence records — never to
     the moment of the tap, and never backwards: a dinner confirmed a week late is not contact
     today, and an older evening does not undo a newer call.

     Putting it back is exact or it does not happen. If anything else has moved the clock since,
     that later move is real and stays. If a later evening holds the clock, it stays; and when
     that one is taken back too, the clock drops past every evening beneath it that no longer
     happened — but never past an evening that still did. An answer that found the clock already
     ahead moved nothing and so recorded nothing, and answering the newest evening first is the
     order Tending asks in, so the floor is read from the records themselves rather than from
     the moves: the newest evening this person still says happened, at or before where the clock
     stands. It can only hold the clock up, never carry it forward. */
  const OUTREACH_ANSWER_LIMIT=8;
  function moveOutreachClockForOutcome(person,occurrence){
    const at=Number(occurrence?.occurredAt);
    if(!person||occurrence?.occurredAt==null||!Number.isFinite(at))return false;
    const before=person.lastTended==null?null:Number(person.lastTended);
    if(before!==null&&before>=at)return false;
    let moves=Array.isArray(person.lastTendedByOutcome)?person.lastTendedByOutcome:[];
    // Something else set the clock after the last recorded move, so none of those moves hold it now.
    if(moves.length&&moves[moves.length-1].set!==before)moves=[];
    person.lastTended=at;
    person.lastTendedByOutcome=[...moves,{occurrenceId:String(occurrence.id),set:at,previous:before}].slice(-OUTREACH_ANSWER_LIMIT);
    return true;
  }
  function restoreOutreachClockForOutcome(person,occurrenceId,stillHappened,floorFor){
    const moves=Array.isArray(person?.lastTendedByOutcome)?person.lastTendedByOutcome.slice():[];
    const top=moves[moves.length-1];
    if(!top||top.set!==person.lastTended||top.occurrenceId!==String(occurrenceId))return false;
    moves.pop();
    let value=top.previous;
    while(moves.length&&!stillHappened(moves[moves.length-1].occurrenceId))value=moves.pop().previous;
    const floor=typeof floorFor==='function'?floorFor(person,occurrenceId,top.set):null;
    if(floor!==null&&floor!==undefined&&(value===null||floor>value))value=floor;
    if(value===null)delete person.lastTended;else person.lastTended=value;
    if(moves.length)person.lastTendedByOutcome=moves;else delete person.lastTendedByOutcome;
    return true;
  }
  /* The newest evening this person still says happened, at or before where the clock stands —
     read from the canonical records, and only from the answers that move it: a plan with a time
     that no card in Tending holds. A call the user logged never moved the clock, so it may not
     move it now. */
  function answeredContactBefore(person,exceptId,ceiling){
    const store=window.HearthCalendarStack?.occurrences;
    if(!person||typeof store?.forPerson!=='function')return null;
    let newest=null;
    try{
      store.forPerson(String(person.id)).forEach(one=>{
        if(!one||String(one.id)===String(exceptId))return;
        if(one.legacyPlanId!==null||one.startDate===null||one.occurredAt===null)return;
        if(ceiling!==null&&ceiling!==undefined&&one.occurredAt>ceiling)return;
        if(newest===null||one.occurredAt>newest)newest=one.occurredAt;
      });
    }catch(e){ return null; }
    return newest;
  }
  function outcomePeople(occurrence){
    return (occurrence?.participantIds||[]).map(personById).filter(person=>person&&!person.archived);
  }
  function applyOutcomeToOutreachClock(receipt){
    if(!receipt?.ok||!receipt.changed||!receipt.occurrence)return;
    const people=outcomePeople(receipt.occurrence);
    let moved=false;
    if(receipt.outcome==='happened'){
      people.forEach(person=>{moved=moveOutreachClockForOutcome(person,receipt.occurrence)||moved;});
    }else if(receipt.previous==='happened'){
      const store=window.HearthCalendarStack?.occurrences;
      const stillHappened=id=>{const one=store?.find?.(id);return !!one&&one.occurredAt!==null&&one.occurredAt!==undefined;};
      people.forEach(person=>{moved=restoreOutreachClockForOutcome(person,receipt.occurrence.id,stillHappened,answeredContactBefore)||moved;});
    }
    if(moved&&typeof save==='function')save();
  }

  /* Answering a plan no card in Tending holds — an evening agreed in conversation, or one
     accepted from an email. The store's settlement decides; this only reports what it did.

     "It happened" is contact, so the outreach clock moves with it, the way a kept promise
     that was a phone call moves it in `answerCommitment`, and only on the answer that
     recorded it — never on a repeat or a refusal. "It didn't happen" moves nothing, because
     there was nothing to record. No memory is written either way: a plan that happened is
     kept as a plan that happened, and what it meant is the user's to add.

     A failure of any kind still ends in a redrawn row and a sentence, so the answers are
     never left standing down with nothing said. */
  async function answerOccurrenceOutcome(occurrenceId,answer){
    const commands=calendarCommands();
    let receipt={ok:false,reason:'unavailable'};
    if(commands&&typeof commands.mark_occurrence_did_not_happen==='function'){
      try{
        receipt=answer==='happened'
          ? await commands.mark_occurrence_happened(occurrenceId)
          : await commands.mark_occurrence_did_not_happen(occurrenceId);
      }catch(error){ receipt={ok:false,reason:'failed'}; }
    }
    if(receipt.ok&&receipt.changed&&receipt.outcome==='happened')applyOutcomeToOutreachClock(receipt);
    renderLifecyclePlans();
    if(openPersonId!==null&&openPersonId!==undefined){renderProfileHistory(openPersonId);renderPersonKnowledge(openPersonId);}
    requestAnimationFrame(()=>document.querySelector('#screen-home [data-outcome-answer],.lifecycle-plan-card,#hearthEveningLegend')?.focus({preventScroll:true}));
    const message=!receipt.ok
      ? (receipt.reason==='already_settled'?'Hearth already has a different answer for this one, so nothing changed. You can change it on their page, in Shared history.':'Hearth couldn’t save that. Nothing changed.')
      : !receipt.changed ? 'Hearth already has this.'
        : receipt.outcome==='happened' ? 'Kept as time together.'
          : 'Marked as didn’t happen. It stays in your shared history.';
    announce(message);if(typeof showToast==='function')showToast(message);
    return receipt;
  }
  /* The user changing an answer from the person's shared history: it happened after all, or
     it didn't. Reached only after the row's Change control has been opened and the other
     answer pressed, so no single tap anywhere can flip what Hearth holds.

     Everything that reads the evening reads the one record the command corrects, so
     interactions, "when did we last connect" and the page all follow it. The one consequence
     that lives elsewhere is the outreach clock, and it moves by the same rule as the first
     answer — forward to the evening when it happened, back to exactly where it was when it
     didn't, and only where this evening is what moved it. */
  async function correctOccurrenceOutcome(occurrenceId,answer){
    const commands=calendarCommands();
    let receipt={ok:false,reason:'unavailable'};
    if(commands&&typeof commands.correct_occurrence_outcome==='function'){
      try{ receipt=await commands.correct_occurrence_outcome(occurrenceId,answer); }
      catch(error){ receipt={ok:false,reason:'failed'}; }
    }
    applyOutcomeToOutreachClock(receipt);
    if(openPersonId!==null&&openPersonId!==undefined){renderProfileHistory(openPersonId);renderPersonKnowledge(openPersonId);}
    renderLifecyclePlans();
    requestAnimationFrame(()=>document.querySelector(`#personPlanHistory [data-outcome-change="${CSS.escape(String(occurrenceId))}"]`)?.focus({preventScroll:true}));
    const message=receipt.ok?receipt.message:(receipt.message||'Hearth couldn’t change that just now, so your answer is as it was. You can try again.');
    announce(message);if(typeof showToast==='function')showToast(message);
    return receipt;
  }
  function manualReflection(){
    const host=document.getElementById('hearthLifecycleManual');if(!host)return;
    host.innerHTML=`<label class="lifecycle-field"><span>Add details to this memory</span><textarea id="hearthLifecycleReflection" rows="4" maxlength="1200" placeholder="What else would you like to remember?"></textarea></label><button type="button" class="btn primary lifecycle-save-detail" data-lifecycle-modal="save-reflection">Save details</button>`;
    requestAnimationFrame(()=>document.getElementById('hearthLifecycleReflection')?.focus());
  }
  async function startAgentForMemory(){
    const error=document.getElementById('hearthLifecycleFollowError');if(error)error.textContent='';
    let status=null;
    try{status=await window.HearthAgent?.start?.({origin:'completed_plan_followup'});}catch(ignore){}
    if(!status||status.available===false||status.state==='disabled'){
      if(error)error.textContent='Realtime voice isn’t available right now. Nothing was sent. You can write the details here instead.';
      manualReflection();return;
    }
    if(error)error.textContent='Hearth is listening. Anything the agent keeps for this completed plan updates this same memory.';
  }
  function saveReflection(){
    const field=document.getElementById('hearthLifecycleReflection'),error=document.getElementById('hearthLifecycleFollowError');
    const reflection=field?.value.trim()||'';if(!reflection){if(error)error.textContent='Add a few words before saving.';field?.focus();return;}
    const memory=window.HearthMemories?.find?.(activeMemoryId);if(!memory)return;
    const factual=memory.factualText||memory.text||'';
    const updated=window.HearthMemories?.update?.(memory.id,{factualText:factual,reflectionText:reflection,text:`${factual}\n\n${reflection}`,source:'completed_plan'});
    if(!updated){if(error)error.textContent='The details couldn’t be saved. The factual memory is still safe.';return;}
    if(typeof renderTalesLibrary==='function')renderTalesLibrary();
    if(error)error.textContent='Details added to the same memory.';announce('Details added to the same memory.');
  }
  function readMedia(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error('read_failed'));reader.onload=()=>resolve(String(reader.result||''));reader.readAsDataURL(file);});}
  async function attachMedia(file){
    const error=document.getElementById('hearthLifecycleFollowError'),preview=document.getElementById('hearthLifecycleMediaPreview');
    if(error)error.textContent='';if(!file)return;
    const type=String(file.type||'').toLowerCase(),video=['video/mp4','video/webm','video/quicktime'].includes(type),image=['image/png','image/jpeg','image/gif','image/webp','image/heic','image/heif'].includes(type);
    if(!video&&!image){if(error)error.textContent='That file type isn’t supported here. The factual memory is still safe.';return;}
    const maxBytes=video?17*1024*1024:6*1024*1024;
    if(file.size>maxBytes){if(error)error.textContent=`That ${video?'video':'photo'} is too large for this on-device prototype. The factual memory is still safe.`;return;}
    let data='';
    try{data=await readMedia(file);}catch(ignore){if(error)error.textContent='That file couldn’t be read. The factual memory is still safe.';return;}
    const safe=hearthSafeMediaURL(data,{allowVideo:true});
    if(!safe){if(error)error.textContent='That file couldn’t be stored safely here. The factual memory is still safe.';return;}
    const updated=window.HearthMemories?.update?.(activeMemoryId,{photo:safe,mediaType:type});
    if(!updated){if(error)error.textContent='The attachment couldn’t be saved. The factual memory is still safe.';return;}
    if(preview)preview.innerHTML=video?`<video controls playsinline src="${safe}"></video>`:`<img src="${safe}" alt="Attached memory photo">`;
    if(preview)preview.insertAdjacentHTML('beforeend','<button type="button" class="btn lifecycle-secondary lifecycle-remove-media" data-lifecycle-modal="remove-media">Remove attachment</button>');
    const mediaButton=document.getElementById('hearthLifecycleMediaButton');
    if(mediaButton)mediaButton.innerHTML='<b>Replace attachment</b><span>Choose a different photo or video.</span>';
    if(error)error.textContent=`${video?'Video':'Photo'} added to the same memory. This prototype keeps it only in local app storage.`;
    if(typeof renderTalesLibrary==='function')renderTalesLibrary();announce(`${video?'Video':'Photo'} added to the same memory.`);
  }
  window.hearthEnrichCompletedMemory=function(memoryId,{reflectionText,text,photo,mediaType}={}){
    const memory=window.HearthMemories?.find?.(memoryId);if(!memory)return null;
    const factual=memory.factualText||memory.text||'';
    const reflection=String(reflectionText??text??'').trim();
    const patch={factualText:factual};
    if(reflection){patch.reflectionText=reflection;patch.text=`${factual}\n\n${reflection}`;}
    if(photo!==undefined){patch.photo=photo;patch.mediaType=mediaType||'';}
    return window.HearthMemories?.update?.(memory.id,patch)||null;
  };
  function removeMedia(){
    const error=document.getElementById('hearthLifecycleFollowError');
    const updated=window.HearthMemories?.update?.(activeMemoryId,{photo:null,mediaType:''});
    if(!updated){if(error)error.textContent='The attachment could not be removed. The factual memory is still safe.';return;}
    const preview=document.getElementById('hearthLifecycleMediaPreview');if(preview)preview.innerHTML='';
    const mediaButton=document.getElementById('hearthLifecycleMediaButton');if(mediaButton)mediaButton.innerHTML='<b>Add a photo or video</b><span>Keep one attachment on this device in this prototype.</span>';
    if(error)error.textContent='Attachment removed. The factual memory is still safe.';
    if(typeof renderTalesLibrary==='function')renderTalesLibrary();announce('Attachment removed from the same memory.');
    if(mediaButton)requestAnimationFrame(()=>mediaButton.focus({preventScroll:true}));
  }

  function modalClick(event){
    const action=event.target.closest('[data-lifecycle-modal]')?.dataset.lifecycleModal;if(!action)return;
    event.preventDefault();
    if(action==='close'||action==='finish'){closeModal();return;}
    if(action==='speak'){startAgentForMemory();return;}
    if(action==='manual'){manualReflection();return;}
    if(action==='media'){document.getElementById('hearthLifecycleMedia')?.click();return;}
    if(action==='remove-media'){removeMedia();return;}
    if(action==='save-reflection'){saveReflection();}
  }
  function handleAction(action,planId){
    const plan=planById(planId);if(!plan)return;
    if(action==='reach'){
      if(plan.groupActivity){
        const names=joinedNames(participantNames(plan));
        if(typeof showToast==='function')showToast(`Hearth won’t contact ${esc(names)} for you. Reach out in the way that feels right.`);
        announce('No one was contacted. Reach out in the way that feels right.');
      }else if(typeof window.hearthReachOutNow==='function')window.hearthReachOutNow(plan.id);
      return;
    }
    if(action==='edit'){openEditor(plan.id);return;}
    if(action==='profile'){
      const person=personById(plan.personId);
      if(person&&typeof window.openPerson==='function')window.openPerson(person.id);
      return;
    }
    if(action==='cancel')void cancelPlan(plan.id);
    else if(action==='missed')didNotHappen(plan.id);
    else if(action==='happened')void happened(plan.id);
  }
  function documentClick(event){
    if(Date.now()<suppressClickUntil&&event.target.closest('.lifecycle-plan-card')){event.preventDefault();event.stopPropagation();return;}
    /* A commitment row leads to the same question the card at the top of Tending asks, so
       the answer is given in one place and means one thing wherever it was reached from. */
    const commitment=event.target.closest('[data-commitment-open]');
    if(commitment){
      event.preventDefault();event.stopPropagation();
      const id=commitment.dataset.commitmentOpen;
      if(typeof window.hearthAskCommitment==='function' && window.hearthAskCommitment(id)){
        document.getElementById('tendingFollowUp')?.scrollIntoView({block:'nearest',behavior:'smooth'});
      }
      return;
    }
    /* Answering an email Hearth read.

       Both answers are Phase 08's, called by their own names: `accept` runs the canonical
       write and the acceptability gate behind it, `reject` records the no so the same
       message never asks again. Nothing about the proposal is decided here — this is a
       button, and the domain is still the only thing that can say yes. */
    const accept=event.target.closest('[data-proposal-accept]');
    if(accept){
      event.preventDefault();event.stopPropagation();
      const runtime=typeof window.hearthExternalContext==='function'?window.hearthExternalContext():null;
      const result=runtime?runtime.accept(accept.dataset.proposalAccept):{ok:false,reason:'unavailable'};
      if(typeof showToast==='function'){
        showToast(result.ok?'Kept. Hearth has it now.':'Hearth couldn’t keep that one. Nothing changed.');
      }
      renderLifecyclePlans();
      return;
    }
    /* Whether a plan that went by happened. Both buttons stand down at the first press, so
       a double tap is one answer; the settlement behind them is idempotent regardless. */
    const outcomeAnswer=event.target.closest('[data-outcome-answer]');
    if(outcomeAnswer){
      event.preventDefault();event.stopPropagation();
      outcomeAnswer.closest('[data-outcome-occurrence-id]')?.querySelectorAll('[data-outcome-answer]').forEach(button=>{button.disabled=true;});
      void answerOccurrenceOutcome(outcomeAnswer.dataset.occurrenceId,outcomeAnswer.dataset.outcomeAnswer);
      return;
    }
    /* Changing an answer is two presses on purpose: Change opens the row's question, and only
       the other answer inside it writes anything. Never mind closes it and writes nothing. */
    const outcomeChange=event.target.closest('[data-outcome-change],[data-outcome-change-cancel]');
    if(outcomeChange){
      event.preventDefault();event.stopPropagation();
      const row=outcomeChange.closest('.plan-history-row');
      const opener=row?.querySelector('[data-outcome-change]'),panel=row?.querySelector('.plan-history-correct');
      if(!opener||!panel)return;
      const open=outcomeChange.hasAttribute('data-outcome-change')&&panel.hidden;
      // One question at a time: opening this one closes any other left open on the page.
      if(open)document.querySelectorAll('#personPlanHistory .plan-history-correct:not([hidden])').forEach(other=>{
        other.hidden=true;other.closest('.plan-history-row')?.querySelector('[data-outcome-change]')?.setAttribute('aria-expanded','false');
      });
      panel.hidden=!open;opener.setAttribute('aria-expanded',String(open));
      requestAnimationFrame(()=>(open?panel.querySelector('.plan-history-correct-line'):opener)?.focus({preventScroll:true}));
      return;
    }
    const outcomeCorrect=event.target.closest('[data-outcome-correct]');
    if(outcomeCorrect){
      event.preventDefault();event.stopPropagation();
      outcomeCorrect.closest('.plan-history-correct')?.querySelectorAll('button').forEach(button=>{button.disabled=true;});
      void correctOccurrenceOutcome(outcomeCorrect.dataset.occurrenceId,outcomeCorrect.dataset.outcomeCorrect);
      return;
    }
    /* Answering the message itself. This opens a draft and nothing more: the reply is
       inert until the user approves it in the sheet, and Hearth cannot send from here. */
    const replyTo=event.target.closest('[data-attention-reply]');
    if(replyTo){
      event.preventDefault();event.stopPropagation();
      if(typeof window.openEmailReply==='function')window.openEmailReply({attentionId:replyTo.dataset.attentionReply});
      return;
    }
    const rejectProposal=event.target.closest('[data-proposal-reject]');
    if(rejectProposal){
      event.preventDefault();event.stopPropagation();
      const runtime=typeof window.hearthExternalContext==='function'?window.hearthExternalContext():null;
      if(runtime)runtime.reject(rejectProposal.dataset.proposalReject);
      renderLifecyclePlans();
      return;
    }
    /* The Journal invitation, answered either way. Writing opens Phase 07's own sheet with
       today already filled in; declining dismisses tonight's invitation and nothing else. */
    const journalWrite=event.target.closest('[data-journal-write]');
    if(journalWrite){
      event.preventDefault();event.stopPropagation();
      if(typeof window.openJournalEntry==='function')window.openJournalEntry(journalWrite.dataset.journalWrite);
      return;
    }
    const dismiss=event.target.closest('[data-attention-dismiss]');
    if(dismiss){
      event.preventDefault();event.stopPropagation();
      const attention=hearthAttention();
      if(attention)attention.dismiss(dismiss.dataset.attentionDismiss);
      renderLifecyclePlans();
      return;
    }
    /* Something Hearth noticed opens the person it is about, and nothing else. There is no
       opportunity sheet and no "act on this" — the row said what Hearth was told, and what
       to do with it is a decision that belongs on their page, next to everything else the
       user knows about them. */
    const opportunity=event.target.closest('[data-opportunity-open]');
    if(opportunity){
      event.preventDefault();event.stopPropagation();
      const personId=opportunity.dataset.opportunityOpen;
      if(personId && typeof window.openPerson==='function')window.openPerson(personId);
      return;
    }
    const today=event.target.closest('[data-today-action]');
    if(today){
      event.preventDefault();event.stopPropagation();
      handleTodayAction(today.dataset.todayAction,today.dataset);
      return;
    }
    const button=event.target.closest('[data-lifecycle-action]');if(!button)return;
    event.preventDefault();event.stopPropagation();handleAction(button.dataset.lifecycleAction,button.dataset.planId);
  }

  /* The next steps a Today card offers. Each is a door that already existed — the person's
     page, the show-up sheet, the commitment's own answer, attention's own dismissal, Plan —
     reached from where the user is looking rather than from wherever it used to live. None
     of them contacts anyone or writes to a calendar: Reach out opens the sheet in which the
     user chooses how, and anything beyond Hearth is still answered there. */
  function handleTodayAction(action,data){
    /* The person's own id, not the attribute's string: the page and the show-up sheet find
       people by it, and a numeric id handed over as text finds nobody. */
    const person=data.personId!=null?personById(data.personId):null;
    if(action==='person'){
      if(person&&typeof window.openPerson==='function')window.openPerson(person.id);
      return;
    }
    if(action==='reach'){
      if(person&&typeof window.openShowUpSheet==='function')window.openShowUpSheet(person.id);
      return;
    }
    if(action==='done'){
      const commitment=(COMMITMENTS||[]).find(c=>c&&String(c.id)===String(data.commitmentId));
      if(!commitment||typeof window.answerCommitment!=='function')return;
      window.answerCommitment(commitment.id,'did');
      renderLifecyclePlans();
      announce('Done. Hearth closed it and kept the record.');
      requestAnimationFrame(()=>document.querySelector('#tendingFollowUp .tf-btn,#people .today-card,#people .lifecycle-plan-card')?.focus({preventScroll:true}));
      return;
    }
    if(action==='rest'){
      const attention=hearthAttention();
      const item=attention?attention.find(data.attentionId):null;
      const result=attention?attention.dismiss(data.attentionId):{ok:false};
      renderLifecyclePlans();
      const whose=item&&item.personName?` It’s still on ${String(item.personName).split(' ')[0]}’s page.`:'';
      const message=result&&result.ok?`Hearth will let this rest.${whose}`:'Hearth couldn’t set that aside just now. Nothing changed.';
      announce(message);if(typeof showToast==='function')showToast(message);
      return;
    }
    if(action==='plan'){
      window.hearthOpenPlanAt({planId:data.planId,occurrenceId:data.occurrenceId});
      return;
    }
    if(action==='ask'){
      window.hearthAskAboutTending({planId:data.planId,attentionId:data.attentionId});
    }
  }

  /* A plan, found where it sits in the week. Plan opens on that day, on that evening, so
     "View plan" from tonight's dinner lands on seven o'clock rather than on now. The
     occurrence is read at the moment of the tap, so a plan moved a minute ago is found at
     the time it has now. */
  window.hearthOpenPlanAt=function({planId=null,occurrenceId=null}={}){
    const plan=planId!=null?planById(planId):null;
    const id=occurrenceId||linkedOccurrenceId(plan);
    let occurrence=null;
    try{occurrence=id?window.HearthCalendarStack?.occurrences?.find?.(id)||null:null;}catch(e){occurrence=null;}
    const start=Number.isFinite(occurrence?.startDate)?occurrence.startDate:(plan?exactStart(plan):null);
    if(typeof window.go==='function')window.go('plan');
    if(start!==null&&window.HearthCalendarSurface&&typeof window.HearthCalendarSurface.mount==='function'){
      window.HearthCalendarSurface.mount({day:start,focusOccurrenceId:id?String(id):null});
    }
    return {ok:start!==null,occurrenceId:id?String(id):null,day:start};
  };

  /* Asking Hearth about the thing in front of the user.

     The conversation is told what they were looking at — the card's own sentence and reason,
     and the ids of the person and plan behind it — and retrieves everything else itself,
     through the same tools as any other turn. Nothing about the person is composed here and
     handed over as prose: that would be a second, drifting description of their life. */
  window.hearthAskAboutTending=function({planId=null,attentionId=null}={}){
    const plan=planId!=null?planById(planId):null;
    const attention=hearthAttention();
    let item=null;
    try{item=attentionId&&attention?attention.find(attentionId):null;}catch(e){item=null;}
    if(!plan&&!item)return {ok:false,reason:'not_found'};
    const occurrenceId=plan?linkedOccurrenceId(plan):(item.source==='occurrence'||item.source==='occurrence_outcome'?item.sourceId:null);
    const focus=plan
      ? {kind:'plan',headline:`${activityLabel(plan)} with ${planTitle(plan)}`,reason:phaseFor(plan)==='after'?'This plan’s time has come':(exactStart(plan)!==null&&dayOffset(exactStart(plan))===0?'Happening today':'Coming up'),
        personIds:plan.groupActivity?planPersonIds(plan).map(String):[String(plan.personId)],planId:String(plan.id),occurrenceId:occurrenceId?String(occurrenceId):null,attentionId:null}
      : {kind:item.source,headline:item.headline,reason:item.reason,personIds:item.personId?[String(item.personId)]:[],
        planId:null,occurrenceId:occurrenceId?String(occurrenceId):null,commitmentId:item.source==='commitment'?String(item.sourceId):null,attentionId:item.id};
    if(typeof window.hearthSetConversationFocus==='function')window.hearthSetConversationFocus(focus);
    if(typeof window.openHearthConversation==='function')window.openHearthConversation();
    return {ok:true,focus};
  };
  function clearPress(){
    if(!press)return;clearTimeout(press.timer);press.card?.classList.remove('is-holding');press=null;
  }
  function pointerDown(event){
    const card=event.target.closest('.lifecycle-plan-card');if(!card||event.target.closest('button,input,textarea,select,a')||event.button!==0)return;
    clearPress();
    const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    press={card,id:card.dataset.lifecyclePlanId,x:event.clientX,y:event.clientY,fired:false,timer:setTimeout(()=>{
      if(!press||press.card!==card)return;press.fired=true;suppressClickUntil=Date.now()+700;
      if(!reduced)card.classList.add('is-holding');
      try{window.getSelection()?.removeAllRanges();}catch(ignore){}
      openEditor(press.id);
    },HOLD_MS)};
  }
  function pointerMove(event){if(press&&Math.hypot(event.clientX-press.x,event.clientY-press.y)>MOVE_TOLERANCE)clearPress();}
  function pointerEnd(event){
    if(!press)return;const fired=press.fired;clearPress();
    if(fired){event.preventDefault();event.stopPropagation();suppressClickUntil=Date.now()+700;}
  }
  function lifecycleKeydown(event){
    const card=event.target.closest?.('.lifecycle-plan-card');if(!card||event.target.closest('button'))return;
    if(event.key==='Enter'||event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10')){event.preventDefault();openEditor(card.dataset.lifecyclePlanId);}
  }
  function lifecycleContextMenu(event){const card=event.target.closest('.lifecycle-plan-card');if(!card)return;event.preventDefault();openEditor(card.dataset.lifecyclePlanId);}
  /* Shared history, over the canonical records rather than over `PLANS`.

     `PLANS` is the workflow store Tending owns, and reading it as the definition of what two
     people have shared meant the page could only see evenings that began with a tap. Seven
     paths in Hearth write an Occurrence and one of them writes a plan row, so a dinner
     accepted from an email sat in the store, dated, with her id on it, and her page said
     nothing had ever happened. `js/domain/person-history.js` composes the two — the
     Occurrence as the spine, the plan consulted for the one thing it is authority for — and
     deduplicates them by the identifiers that already join them.

     With no occurrence store on the device the composition falls back to exactly what this
     rendered before: every plan for that person, ordered newest first. */
  function personHistoryEntries(personId){
    const compose=window.HearthPersonHistory?.composePersonHistory;
    if(typeof compose!=='function')return [];
    let occurrences=[];
    try{occurrences=window.HearthCalendarStack?.occurrences?.all?.()||[];}catch(e){occurrences=[];}
    try{return compose({personId:String(personId),occurrences,plans:PLANS||[],planPersonIds}).entries;}
    catch(e){return [];}
  }
  /* What the row is called. A plan-backed entry keeps the label Tending gave it, including
     "Reach out" for an intention that has no activity — the occurrence's title is derived
     from other fields and would quietly read "Time together" instead. */
  function entryLabel(entry){
    const plan=entry.planId?planById(entry.planId):null;
    if(plan)return activityLabel(plan);
    return entry.title||'Time together';
  }
  function entryDate(entry){
    if(entry.at===null)return 'No exact date';
    const date=new Date(entry.at);
    if(!Number.isFinite(date.getTime()))return 'Date not recorded';
    // An all-day plan was held on a day, not at midnight; saying an hour would invent one.
    if(entry.allDay===true)return date.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
    return date.toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
  }
  /* Which answer this row could be changed to, or null.

     Only an evening the user answered on a "did it happen?" question — a plan no card in
     Tending holds — can be changed here, read from the canonical record rather than the
     entry, because that record is what the correction will be refused or accepted by. A
     plan card keeps its answer on its plan, and a plan nobody has answered has nothing to
     change; both are left as they are. */
  function entryCorrection(entry){
    if(!entry||entry.planId||!entry.occurrenceId)return null;
    const store=window.HearthCalendarStack?.occurrences;
    const record=store?.find?.(entry.occurrenceId);
    if(!record||record.legacyPlanId!==null||record.startDate===null||!store.isAnswered?.(record))return null;
    return record.occurredAt!==null?'did_not_happen':'happened';
  }
  function historyRowMarkup(entry){
    const name=entryLabel(entry),date=entryDate(entry),status=entryStatus(entry);
    const main=`<div><div class="plan-history-name">${esc(name)}</div><div class="plan-history-date">${esc(date)}</div></div>`;
    const correction=entryCorrection(entry);
    if(!correction)return `<div class="plan-history-row" data-person-history-key="${esc(entry.key)}">${main}<span class="plan-history-status">${esc(status)}</span></div>`;
    const id=esc(String(entry.occurrenceId)),panel=`plan-history-correct-${id}`;
    const what=`${name}${entry.at!==null?`, ${date}`:''}`;
    const [question,answer]=correction==='happened'?['Happened after all?','It happened']:['Didn’t happen after all?','It didn’t happen'];
    /* Opening lands on the question, not on the answer beneath it, so a keyboard, Switch Control
       or VoiceOver user hears what is being asked and a repeated press cannot write. */
    return `<div class="plan-history-row plan-history-correctable" data-person-history-key="${esc(entry.key)}">${main}
      <div class="plan-history-side"><span class="plan-history-status">${esc(status)}</span>
        <button type="button" class="plan-history-change" data-outcome-change="${id}" aria-expanded="false" aria-controls="${panel}" aria-label="${esc(`Change “${status}” for ${what}`)}">Change</button></div>
      <div class="plan-history-correct" id="${panel}" role="group" aria-labelledby="${panel}-question" hidden>
        <p class="plan-history-correct-line" id="${panel}-question" tabindex="-1">${esc(question)}</p>
        <div class="plan-history-correct-actions">
          <button type="button" class="tc-open" data-outcome-correct="${correction}" data-occurrence-id="${id}" aria-label="${esc(`${answer}: ${what}`)}">${esc(answer)}</button>
          <button type="button" class="tc-open tc-quiet" data-outcome-change-cancel="${id}">Never mind</button>
        </div>
      </div>
    </div>`;
  }
  /* Where it stands. A plan says so itself, in the words Tending has always used. Without
     one, the occurrence's own lifecycle is the honest answer — and "In Tending" is not
     available to it, because nothing in Tending is holding it.

     There is a fourth state, and leaving it out put "Coming up" next to a dinner from last
     week: an evening whose date has gone by that nobody ever closed. Hearth was not told
     whether it happened, so it may not say "Happened" — it states what it recorded and does
     not interpret what it did not see. "Went by" is the whole of what it knows. The tense
     comes from `composePersonHistory`, which already decides it; re-deriving it from
     `occurredAt` here is what produced a plan that was upcoming forever.

     Once somebody answers, it says what they answered, in the words a plan in Tending has
     always used for the same answer: "Happened", or "Didn’t happen" — which is not "Let
     rest", because the user did not let it go; they said it did not take place.

     Contact comes first, in the same order `settledOutcome` reads a record: an evening that
     happened and was later let go is still an evening that happened, and "when did we last
     connect" counts it, so the page must not call it "Let rest". */
  function entryStatus(entry){
    const plan=entry.planId?planById(entry.planId):null;
    if(plan)return historyStatus(plan);
    if(entry.occurredAt!==null||entry.lifecycleStatus==='completed')return 'Happened';
    if(entry.lifecycleStatus==='cancelled')return entry.outcome==='did_not_happen'?'Didn’t happen':'Let rest';
    return entry.tense==='past'?'Went by':'Coming up';
  }
  function renderProfileHistory(personId){
    if(personId===null||personId===undefined)return;
    const memoryNest=document.querySelector('#sheet .history-nest');if(!memoryNest)return;
    let section=document.getElementById('personPlanHistory');
    if(!section){section=document.createElement('section');section.id='personPlanHistory';section.className='plan-history-nest ui';memoryNest.parentNode.insertBefore(section,memoryNest);}
    const entries=personHistoryEntries(personId);
    section.innerHTML=`<div class="plan-history-head"><div><div class="history-kicker">Plans</div><div class="history-title">Shared history</div></div></div>${entries.length?`<div class="plan-history-list">${entries.map(historyRowMarkup).join('')}</div>`:'<div class="plan-history-empty">Plans you make together will stay here after they leave Tending.</div>'}`;
  }
  window.hearthRenderPlanHistory=renderProfileHistory;
  const priorOpenPerson=window.openPerson;
  if(typeof priorOpenPerson==='function')window.openPerson=function(id){const result=priorOpenPerson.apply(this,arguments);renderProfileHistory(id);return result;};

  /* The person sheet is a read-through view of canonical records, never another owner of
     them. Each helper asks the same domain implementation the agent uses and returns an
     empty list when that dependency is unavailable, so one missing domain cannot close the
     whole sheet. Bounds match get_person_context. */
  function personIntentions(personId){
    if(personId===null||personId===undefined) return [];
    try{
      const createStore=window.HearthCommitments?.createCommitmentStore;
      if(typeof createStore!=='function') return [];
      const store=createStore({
        list:()=>Array.isArray(COMMITMENTS)?COMMITMENTS:[],
        persist:()=>false
      });
      return store.unresolved({personId:String(personId),limit:4});
    }catch(e){ return []; }
  }
  /* Contact that needed no plan — the call, the text, the coffee nobody arranged.

     A planned evening that happened is contact too, and `interactions()` rightly returns it:
     it is what "when did I last see Carly" is answered from, and nothing here narrows that
     answer. But this page already draws every planned evening under Shared history, with
     "Happened" beside it, and drawing it here as well had one dinner on one page twice under
     two headings. So the two sections take one rule each, from the one definition both read:
     Shared history leaves out what `isRecordedInteraction` names, and this keeps only that.
     Without that module shared history draws nothing, so there is nothing to draw twice and
     every contact stays here. */
  function personInteractions(personId){
    if(personId===null||personId===undefined) return [];
    try{
      const occurrences=window.HearthCalendarStack?.occurrences;
      if(!occurrences||typeof occurrences.interactions!=='function') return [];
      const planFree=window.HearthPersonHistory?.isRecordedInteraction;
      const contact=occurrences.interactions(String(personId),{limit:50});
      return (typeof planFree==='function'?contact.filter(planFree):contact).slice(0,3);
    }catch(e){ return []; }
  }
  function personOpportunities(personId){
    if(personId===null||personId===undefined) return [];
    const projection=currentOpportunityProjection();
    if(!projection) return [];
    try{return projection.surfaced({personId:String(personId),limit:3});}catch(e){return [];}
  }

  function personKnowledgeDate(value){
    let date=null;
    const dateOnly=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value??''));
    if(dateOnly){
      date=new Date(Number(dateOnly[1]),Number(dateOnly[2])-1,Number(dateOnly[3]));
    }else{
      const timestamp=Number(value);
      if(Number.isFinite(timestamp)&&timestamp>0) date=new Date(timestamp);
    }
    if(!date||!Number.isFinite(date.getTime())) return '';
    return date.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
  }

  function personIntentionRowMarkup(commitment){
    const kind=typeof commitmentKind==='function'?commitmentKind(commitment):'follow_up';
    const owedParty=personById(commitment?.owedToPersonId);
    const owedFirst=String(owedParty?.name||'').trim().split(/\s+/)[0];
    const label=kind==='promise'?(owedFirst?`You told ${owedFirst}`:'Promise')
      :kind==='intention'?'You meant to'
      :kind==='reminder'?'You asked Hearth to remind you'
      :'Follow up';
    const due=personKnowledgeDate(commitment?.dueAt);
    return `<div class="person-knowledge-row" data-person-intention-id="${escapeHtml(String(commitment?.id??''))}">
      <div class="person-knowledge-main">
        <div class="person-knowledge-kind">${escapeHtml(label)}</div>
        <div class="person-knowledge-text">${escapeHtml(String(commitment?.text||''))}</div>
      </div>
      ${due?`<div class="person-knowledge-date">${escapeHtml(due)}</div>`:''}
    </div>`;
  }

  const PERSON_INTERACTION_CHANNELS=Object.freeze({
    in_person:'In person',
    phone:'Phone call',
    video:'Video call',
    text:'Text',
    email:'Email',
    other:'Other'
  });
  function personInteractionRowMarkup(occurrence){
    const title=String(occurrence?.title||'').trim();
    /* What was said about that time — "talked about Hearth" — kept on the occurrence itself
       when the user told Hearth about it. Shown under the title so the row is the moment, not
       only its date. */
    const note=String(occurrence?.intention||'').trim();
    const when=personKnowledgeDate(occurrence?.occurredAt);
    const channel=PERSON_INTERACTION_CHANNELS[occurrence?.channel]||'How you connected wasn’t recorded.';
    return `<div class="person-knowledge-row" data-person-interaction-id="${escapeHtml(String(occurrence?.id??''))}">
      <div class="person-knowledge-main">
        ${title?`<div class="person-knowledge-text">${escapeHtml(title)}</div>`:''}
        ${note&&note!==title?`<div class="person-knowledge-note">${escapeHtml(note)}</div>`:''}
        <div class="person-knowledge-kind">${escapeHtml(channel)}</div>
      </div>
      ${when?`<div class="person-knowledge-date">${escapeHtml(when)}</div>`:''}
    </div>`;
  }

  function personOpportunityRowMarkup(opportunity){
    const when=personKnowledgeDate(opportunity?.date);
    return `<div class="person-knowledge-row" data-person-opportunity-id="${escapeHtml(String(opportunity?.id??''))}">
      <div class="person-knowledge-main">
        <div class="person-knowledge-text">${escapeHtml(String(opportunity?.text||''))}</div>
      </div>
      ${when?`<div class="person-knowledge-date">${escapeHtml(when)}</div>`:''}
    </div>`;
  }

  /* The groups the user has put them in, from the one store the conversation writes to, each a
     way into that group. Nothing is drawn when there are none. */
  function personGroups(personId){
    if(personId===null||personId===undefined) return [];
    try{ return window.HearthGroups?.groupsFor(personId)||[]; }catch(e){ return []; }
  }
  function personGroupRowMarkup(group){
    const count=hearthPeopleCount(group.memberCount);
    return `<button type="button" class="person-knowledge-row person-knowledge-link" data-person-group-id="${escapeHtml(String(group.id))}" aria-label="${escapeHtml(`${group.name}, ${count}`)}">
      <span class="person-knowledge-main"><span class="person-knowledge-text">${escapeHtml(group.name)}</span></span>
      <span class="person-knowledge-date">${escapeHtml(count)}</span>
    </button>`;
  }

  function personKnowledgeGroup(domain,heading,rows){
    if(!rows.length) return '';
    const headingId=`personKnowledge${domain[0].toUpperCase()}${domain.slice(1)}Heading`;
    return `<section class="person-knowledge-group" data-person-knowledge-domain="${domain}" aria-labelledby="${headingId}">
      <h2 class="person-knowledge-heading" id="${headingId}">${heading}</h2>
      <div class="person-knowledge-list">${rows.join('')}</div>
    </section>`;
  }
  function renderPersonKnowledge(personId){
    const host=document.getElementById('personKnowledge');
    if(!host) return;
    host.replaceChildren();
    if(personId===null||personId===undefined) return;
    const intentions=personIntentions(personId);
    const interactions=personInteractions(personId);
    const opportunities=personOpportunities(personId);
    const groups=personGroups(personId);
    host.innerHTML=[
      personKnowledgeGroup('intentions','Intentions',intentions.map(personIntentionRowMarkup)),
      personKnowledgeGroup('interactions','Interactions',interactions.map(personInteractionRowMarkup)),
      personKnowledgeGroup('opportunities','What Hearth noticed',opportunities.map(personOpportunityRowMarkup)),
      personKnowledgeGroup('groups','Groups',groups.map(personGroupRowMarkup))
    ].filter(Boolean).join('');
  }
  window.hearthRenderPersonKnowledge=renderPersonKnowledge;
  document.addEventListener('click',event=>{
    const row=event.target.closest?.('#personKnowledge [data-person-group-id]');
    if(!row) return;
    event.preventDefault();
    window.openHearthGroup?.(row.dataset.personGroupId);
  });
  const personKnowledgePriorOpenPerson=window.openPerson;
  if(typeof personKnowledgePriorOpenPerson==='function')window.openPerson=function openPersonWithKnowledge(id){
    const result=personKnowledgePriorOpenPerson.apply(this,arguments);
    renderPersonKnowledge(id);
    return result;
  };

  function install(){
    ensureModal();
    window.renderPeople=renderLifecyclePlans;
    document.addEventListener('click',documentClick,true);
    document.addEventListener('pointerdown',pointerDown,true);
    document.addEventListener('pointermove',pointerMove,true);
    document.addEventListener('pointerup',pointerEnd,true);
    document.addEventListener('pointercancel',clearPress,true);
    document.addEventListener('keydown',lifecycleKeydown,true);
    document.addEventListener('contextmenu',lifecycleContextMenu,true);
    document.getElementById('hearthLifecycleSheet').addEventListener('change',event=>{if(event.target.id==='hearthLifecycleMedia')void attachMedia(event.target.files?.[0]);});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')renderLifecyclePlans();});
    window.addEventListener('focus',()=>renderLifecyclePlans());
    renderLifecyclePlans();
  }
  window.HearthPlanLifecycle={phaseFor,render:renderLifecyclePlans,openEditor,happened,didNotHappen,cancelPlan,historyStatus,personIds:planPersonIds};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
})();
