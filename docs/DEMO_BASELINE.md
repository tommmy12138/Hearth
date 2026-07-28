# Hearth Demo UI/UX Baseline

**Status:** Approved release baseline  
**Release:** July 22, 2026 browser demo and first tester cohort  
**Owner decision:** Preserve the exact UI and UX of the original Hearth while hardening its behavior.

## Authority

For the current demo, this document and the verified browser experience govern presentation. Reliability work may fix broken behavior, accessibility, restoration, and failure handling without changing the established visual or emotional experience.

The SwiftUI rebuild remains preserved as future-native engineering work. Its generic system presentation is not the demo's design target.

## Required surfaces

- Onboarding: spacious and editorial, with one understandable decision at a time.
- Tending: one focused relationship card, never a queue or overdue backlog, with the Hearth Gathering entrance above it.
- My Folks: warm grouped person cards with identity, gentle context, and direct reach-out.
- Hearth: the immersive firelit emotional center with “Anyone on your heart?”, voice/text capture, and explicit Keep/Let go agency.
- Tales: an editorial living-memory shelf.
- You: warm settings for permissions, privacy, data ownership, reminders, and appearance.
- Hearth Gathering: arrive, look back, plan forward, review, and finish with a grounded affirmation.

## Exact visual DNA

- Night: background `#17120f`, raised surface `#211a16`, ember `#e0713e`, gold `#f0d29a`, primary text `#f8ecdc`.
- Day: background `#f7f1e8`, raised surface `#fffaf2`, ember `#d96535`, primary ink `#352a22`.
- Editorial typography: EB Garamond.
- Interface and metadata typography: Inter.
- Established radii: 34px, 24px, and 18px roles.
- Translucent floating navigation, restrained warm gradients, and low-contrast shadows.

## Signature interactions and components

- Preserve the custom central Hearth arch/flame/ember spark; do not replace it with a generic icon. It begins capture from any tab in one tap. See `docs/DECISIONS.md` (2026-07-27, interface arranged around the loop).
- Preserve the navigation composition: Tending, My Folks, central Hearth, Tales, You.
- Preserve the firelit Hearth room and restrained ember motion, including Reduce Motion behavior.
- Preserve the focused-person interaction: right means Show up, opening a choice between Reach out and Make time together; left means Not this week; accessible buttons remain available. See `docs/DECISIONS.md` (2026-07-20).
- Preserve Tales' book and editorial hierarchy rather than converting it into equal-weight lists.
- Preserve warm Light and Dark Mode, phone safe areas, persistent navigation, and mobile touch targets.
- Preserve relationship-centered language and explicit user consent before saving memories or reflections.

## Demo-critical outcomes

- Onboarding produces a usable Hearth and survives relaunch.
- A person can be added, viewed, remembered, and tended.
- A plan can be made, reviewed, completed, and reflected on without duplication.
- A person-scoped memory remains associated with that person's Memory Book.
- Hearth never saves a spoken or written story before the user chooses Keep.
- Hearth Gathering can create one-on-one and group plans and can be resumed safely.
- Tales, search, themes, backup, and restore behave consistently across reloads.

## Change rule

Any visible redesign, new navigation model, rewritten emotional language, removed capability, or replacement of a signature component requires explicit owner approval. Demo hardening should prefer the smallest behavior-only change.
