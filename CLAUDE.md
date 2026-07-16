# Hearth Project Instructions

## Product Overview

Hearth is an iOS-first relationship-care application.

Its purpose is to help people show up for the small number of people they truly love, at the right time.

Core positioning:

> Hearth helps you show up for the ones you love, at the right time.

Hearth should feel warm, calm, intimate, intentional, and human. It must never feel like a CRM, productivity dashboard, sales tool, task manager, or gamified social network.

The current project is an interactive HTML/CSS/JavaScript prototype used to validate product behavior and design before native iOS implementation.

## Current Technical State

- The working application begins at `index.html`.
- The original untouched prototype is stored in `archive/`.
- Never modify files inside `archive/`.
- Preserve existing functionality before reorganizing or refactoring.
- Do not introduce a framework, package manager, build system, backend, database, or dependency unless explicitly requested.
- Do not convert this project to React, Vue, Next.js, Swift, or SwiftUI without explicit approval.

## Product Principles

1. Relationships are not tasks.
2. Recommendations should feel caring rather than demanding.
3. The app should reduce guilt, pressure, and social obligation.
4. Hearth focuses on a small number of meaningful relationships.
5. Every interaction should feel gentle and intentional.
6. Avoid excessive notifications, scoring, streaks, rankings, or gamification.
7. Use emotionally natural language rather than corporate or technical language.
8. Protect user trust and privacy.
9. Minimize onboarding friction.
10. Calendar, contacts, photos, and notifications must always feel optional and clearly explained.

## Established Product Decisions

- This is an iOS-first product.
- Do not create hover-dependent interactions.
- The primary weekly planning interaction uses one focused person card at a time.
- Swipe right means the user wants to make a plan.
- Swipe left means “not this week,” not rejection.
- Calendar connection is optional and managed later from the You section.
- The bottom navigation should remain persistent where appropriate.
- Primary product areas include Hearth, Tending, and You.
- Use “Hearth Gathering,” not “Hearth Evening.”
- Avoid calling the planning experience a “weekly ritual” unless specifically requested.
- Use “Group Memory,” not “Circle Book.”
- Completion may show a warm full-screen affirmation.
- Transitions should feel smooth and deliberate, never abrupt.
- Use the established Hearth spark visual instead of generic circles or stars.

## Design Direction

The visual character should be warm, editorial, spacious, calm, emotionally intimate, and native to iOS.

Avoid bright corporate dashboards, excessive gradients, neon colors, heavy shadows, overly rounded bubble interfaces, dense information layouts, yellow circle placeholders, unnecessary animations, Android-specific patterns, and desktop hover effects.

## Design Consistency

Before adding a new visual value:

1. Search for an existing design token or established value.
2. Reuse existing colors, spacing, typography, radii, and shadows.
3. Do not add near-duplicate CSS values without a clear reason.
4. Preserve Dark Mode and light-mode behavior.
5. Check the design at common mobile widths.
6. Respect iPhone safe areas and bottom navigation spacing.
7. Keep important content visible without unnecessary scrolling when practical.

## Accessibility

- Maintain readable color contrast.
- Do not communicate meaning through color alone.
- Give icon-only buttons accessible labels.
- Use semantic HTML where possible.
- Preserve visible keyboard focus states.
- Use proper button elements for actions.
- Respect reduced-motion preferences.
- Ensure text can grow without overlapping or clipping.
- Use touch targets appropriate for mobile interfaces.

## Coding Standards

- Write clear, readable HTML, CSS, and JavaScript.
- Prefer simple solutions over clever abstractions.
- Use descriptive names.
- Avoid unnecessary global variables.
- Avoid inline event handlers in new code.
- Do not duplicate functions or CSS rules.
- Do not leave dead code, commented-out experiments, or debug output.
- Do not silently change unrelated code.
- Do not rewrite an entire file when a targeted edit is sufficient.
- Preserve existing behavior unless the task explicitly changes it.

## Working Procedure

Before making changes:

1. Read the relevant files.
2. Explain what currently controls the requested behavior.
3. Identify affected files and potential regressions.
4. Propose a concise implementation plan.
5. Wait for approval for major redesigns, architecture changes, deletion, or broad refactors.
6. Only make changes to related and neccesary codes.

After making changes:

1. Review the diff.
2. Check for syntax errors.
3. Test the affected interaction.
4. Check nearby interactions for regressions.
5. Summarize exactly what changed.
6. List every file modified.
7. State anything that could not be verified.

## Git Safety

- Check `git status` before editing.
- Never modify files in `archive/`.
- Never run destructive Git commands without explicit permission.
- Do not commit automatically unless asked.
- Keep changes focused so they can be reverted cleanly.

## Command Safety

- Briefly explain commands before running them.
- Prefer commands limited to this repository.
- Do not install global dependencies without explicit permission.
- Do not delete files or directories without explicit permission.
- Never expose, print, commit, or store passwords, API keys, access tokens, or personal user data.

## Testing Checklist

For meaningful UI changes, verify:

- The page loads without console errors.
- Navigation still works.
- Buttons and swipe interactions still work.
- Modals open and close correctly.
- The Hearth planning flow can be completed.
- The completion affirmation appears correctly.
- Dark Mode remains legible.
- Mobile layout does not overflow horizontally.
- Content is not hidden behind the bottom navigation.
- Existing animations remain smooth.

## Communication Style

- Assume the owner is learning software development.
- Use plain language.
- Explain unfamiliar terminal commands.
- Distinguish prototype fixes from production-ready implementation.
- Do not claim something was tested unless it was actually tested.
- Be honest about uncertainty.

## Definition of Done

A task is complete only when the requested behavior works, nearby behavior still works, the visual result matches Hearth, no new console errors are introduced, and the final response identifies what changed and what was tested.
