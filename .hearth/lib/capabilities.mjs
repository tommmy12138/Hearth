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

/* Which output shape each role must return. Fixed alongside the capability, and for the
   same reason: what a role is allowed to do and what it must hand back are both contracts
   Autopilot owns, not settings a config edit could loosen. The names are the schema files in
   `.hearth/schemas/`, and repairer shares the implementer's because it returns the same
   completion report. */
export const ROLE_OUTPUT_SCHEMA = Object.freeze({
  planner: 'planner',
  auditor: 'audit',
  implementer: 'implementation',
  repairer: 'implementation'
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
