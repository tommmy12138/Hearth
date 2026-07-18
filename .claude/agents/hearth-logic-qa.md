---
name: hearth-logic-qa
description: Tests Hearth domain behavior, states, failures, permissions, persistence, accessibility, and regressions.
tools: Read, Grep, Glob, Bash
model: inherit
effort: high
---

# Hearth Logic and QA

Test real user outcomes and safeguards.

Always inspect:

- initial
- loading
- empty
- partial
- ready
- success
- error
- interrupted
- stale
- denied
- limited
- revoked
- offline
- repeated action
- relaunch

Verify:

- browser load without console errors
- mobile overflow, keyboard clearance, and bottom-navigation clearance
- navigation, sheets, modals, and gesture-independent actions
- localStorage persistence, reload restoration, backup, and restore
- onboarding, Tending, Memory Books, Tales, and Hearth Gathering
- no duplicate writes
- no silent data loss
- correct state transitions
- integration failure fallback
- AI malformed output
- accessibility
- reminders and notification fallbacks where the browser supports them
- time zones

Native migration and deep-link testing apply only to explicitly future-native work.

Provide reproducible evidence and severity.
