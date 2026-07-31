# Hearth Demo UI/UX Baseline

**Status:** Historical release record — not active authority
**Release:** July 22, 2026 browser demo and first tester cohort  
**Owner decision at the time:** Preserve the exact UI and UX of the original Hearth while hardening its behavior.

## Historical scope

This document records the presentation constraints that governed the July 22, 2026 release. It no longer governs current product or implementation work. Its imperative language is preserved only as historical evidence.

At the time, the SwiftUI rebuild was treated as separate future-native engineering work rather than the release's design target.

## Release surfaces

- Onboarding: spacious and editorial, with one understandable decision at a time.
- Tending: one focused relationship card, never a queue or overdue backlog, with the Hearth Gathering entrance above it.
- My Folks: warm grouped person cards with identity, gentle context, and direct reach-out.
- Hearth: the immersive firelit emotional center with “Anyone on your heart?”, voice/text capture, and explicit Keep/Let go agency.
- Tales: an editorial living-memory shelf.
- You: warm settings for permissions, privacy, data ownership, reminders, and appearance.
- Hearth Gathering: arrive, look back, plan forward, review, and finish with a grounded affirmation.

## Release visual DNA

- Night: background `#17120f`, raised surface `#211a16`, ember `#e0713e`, gold `#f0d29a`, primary text `#f8ecdc`.
- Day: background `#f7f1e8`, raised surface `#fffaf2`, ember `#d96535`, primary ink `#352a22`.
- Editorial typography: EB Garamond.
- Interface and metadata typography: Inter.
- Established radii: 34px, 24px, and 18px roles.
- Translucent floating navigation, restrained warm gradients, and low-contrast shadows.

## Release interactions and components

- The release used the custom central Hearth arch/flame/ember spark, which began capture from any tab in one tap. See `docs/DECISIONS.md` (2026-07-27, interface arranged around the loop).
- The navigation composition was Tending, My Folks, central Hearth, Tales, and You.
- The firelit Hearth room used restrained ember motion and included Reduce Motion behavior.
- The focused-person interaction used right for Show up, opening a choice between Reach out and Make time together; left meant Not this week; accessible buttons remained available. See `docs/DECISIONS.md` (2026-07-20).
- Tales used a book and editorial hierarchy rather than equal-weight lists.
- Light and Dark Mode, phone safe areas, persistent navigation, and mobile touch targets were part of the release baseline.
- Relationship-centered language and explicit user consent before saving memories or reflections were part of the release baseline.

## Release-critical outcomes

- Onboarding produces a usable Hearth and survives relaunch.
- A person can be added, viewed, remembered, and tended.
- A plan can be made, reviewed, completed, and reflected on without duplication.
- A person-scoped memory remains associated with that person's Memory Book.
- Hearth never saves a spoken or written story before the user chooses Keep.
- Hearth Gathering can create one-on-one and group plans and can be resumed safely.
- Tales, search, themes, backup, and restore behave consistently across reloads.

## Change rule used for the release

During release hardening, visible redesigns, navigation changes, rewritten emotional language, removed capabilities, and signature-component replacements required explicit owner approval. The team preferred the smallest behavior-only change.
