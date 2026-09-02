/* What a role is allowed to do, expressed once, in Autopilot's own vocabulary.

   The orchestrator must never reason about a provider's flags. It asks for a logical
   capability; the provider either enforces it or refuses to run. There is deliberately no
   third capability and no "unrestricted" — a provider that cannot enforce what a role needs
   is a stop, never a quiet widening. */

export const READ_ONLY = 'READ_ONLY';
export const WORKSPACE_WRITE = 'WORKSPACE_WRITE';

export const CAPABILITIES = Object.freeze([READ_ONLY, WORKSPACE_WRITE]);

/* Fixed, not configurable. Making this a setting would mean a config edit could hand the
   auditor the ability to fix what it is meant to be judging. */
export const ROLE_CAPABILITY = Object.freeze({
  planner: READ_ONLY,
  auditor: READ_ONLY,
  implementer: WORKSPACE_WRITE,
  repairer: WORKSPACE_WRITE
});

/* Which roles must be handed a machine-enforced output shape, by name in `.hearth/schemas/`.

   Only the planner, and the scope is the evidence rather than a preference. The planner is
   the one role whose answer is an entire document — thirty-nine thousand bytes for phase-06
   — and asked for that as prose wrapping a fenced JSON block, `codex exec` performed its
   investigation correctly and then never emitted a final message: twice against Hearth, and
   again in isolation. Given a schema it returned a conforming object first time.

   The other three were tried under schemas too, and qualification refused them: the
   implementer returned output the validator would not accept, twice in one lifecycle,
   having finalized perfectly well without one. Their reports are small, none has ever been
   observed failing to terminate, and constraining them fixed nothing and broke something.
   So they are left alone, and this map stays as narrow as the evidence for it.

   A role absent from this map is given no schema, which is a working state and not a gap. */
export const ROLE_OUTPUT_SCHEMA = Object.freeze({
  planner: 'planner'
});

export function outputSchemaFor(role) {
  return ROLE_OUTPUT_SCHEMA[role] ?? null;
}

export class CapabilityError extends Error {
  constructor(message) { super(message); this.name = 'CapabilityError'; }
}

export function capabilityFor(role) {
  const capability = ROLE_CAPABILITY[role];
  if (!capability) throw new CapabilityError(`no capability is defined for the role "${role}"`);
  return capability;
}
