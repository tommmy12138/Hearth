# Reflection and Memory Capture

> **Imported planning reference:** This file does not override `docs/DEMO_BASELINE.md` or the uppercase current-product documents. SwiftUI/native guidance is future-track only; browser-demo work must preserve the exact established UI and UX.

**Status:** Foundation feature specification  
**Last reviewed:** 2026-07-17

## Legacy reference standard

Legacy flows and screens are evidence, not required layouts. Preserve the validated user outcome and approved capability while actively improving clarity, accessibility, native iOS behavior, emotional safety, and coherence.


## Outcome

The user can capture a meaningful moment, reflection, promise, or context without turning every interaction into documentation work.

## Entry points

- after a completed plan
- Person profile
- Individual Memory Book
- Tales
- Hearth
- Tell the Hearth
- Group Memory
- Shared Chapter

## Inputs

- text
- voice transcription
- photo
- video
- associated people
- group
- Shared Chapter
- date or date precision

## Optionality

Reflection is never required after an interaction.

The product should not guilt the user for leaving no record.

## Tell the Hearth

Voice capture must:

- show recording state
- allow stop and cancel
- produce editable transcription
- preserve original intent
- explain AI processing
- handle interruption

## Promises and context

AI may suggest:

- promise
- important date
- context item
- memory title
- chapter association

Nothing inferred becomes fact without appropriate confirmation.

## Media

Text survives media failure.

Media association, storage, deletion, and availability must be explicit.

## Acceptance criteria

- manual text path always available
- memory is one authoritative object
- AI output is distinguishable
- associations are editable
- canceled media picker does not lose text
- save failure preserves draft
- reflection remains optional
