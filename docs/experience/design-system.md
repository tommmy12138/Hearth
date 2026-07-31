# Hearth Design System

> **Proposed planning reference:** `docs/DESIGN.md` governs the current experience direction. This document may guide a future-native system but does not become implementation authority until approved.

**Status:** Foundation  
**Authority:** Visual-system source of truth  
**Applies to:** SwiftUI implementation, prototypes, components, feature specifications, Light Mode, Dark Mode, accessibility, motion, and visual review  
**Owner:** Hearth product owner  
**Last reviewed:** 2026-07-17

---

## Legacy reference standard

The existing Hearth prototype and prior approved designs are evidence of product learning, not a design ceiling.

For every legacy pattern, the responsible agent must determine whether to:

- preserve it because it remains the best solution
- improve it while preserving the validated user outcome
- merge it into a clearer system
- replace it with a better native iOS pattern
- defer it with explicit approval
- reject it with a documented reason
- classify it as an obsolete duplicate

Legacy behavior must not be followed rigidly when a better solution improves:

- product clarity
- emotional safety
- accessibility
- native iOS behavior
- maintainability
- privacy
- performance
- information architecture
- visual coherence
- long-term product quality

At the same time, no validated product capability may disappear silently.

The requirement is to preserve validated value, not legacy implementation or appearance.

---

## 1. Purpose of this document

This document defines Hearth’s visual design system.

It establishes:

- semantic color roles
- typography roles
- spacing
- layout margins
- radii
- borders
- shadows
- materials
- iconography
- imagery
- component-state styling
- Light and Dark Mode behavior
- accessibility constraints
- token naming and implementation rules
- migration rules from the legacy prototype

The goal is not to copy the prototype’s CSS, layout, components, or visual decisions by default.

The goal is to preserve Hearth’s validated visual character while replacing accumulated one-off values with a coherent, testable system.

---

## 2. Design-system principles

The visual system must be:

- semantic
- restrained
- accessible
- consistent
- platform-aware
- adaptable to Light and Dark Mode
- compatible with Dynamic Type
- reusable without becoming generic
- expressive enough for Hearth’s emotional character
- small enough to understand

A token should describe purpose, not appearance alone.

Prefer:

- `color.text.primary`

Avoid:

- `cream`
- `slightlyLighterBrown`
- `orange2`

Legacy names may remain in the prototype but should not define rebuild architecture.

---

## 3. Validated visual DNA

The latest prototype provides evidence for these current directions. Each remains open to refinement when a better solution serves Hearth:

- warm dark backgrounds rather than neutral black
- warm paper backgrounds rather than sterile white
- ember-orange as the primary accent
- warm gold as a secondary accent
- sage, shelter-plum, and quiet blue as supporting semantic families
- editorial serif typography for emotional and narrative content
- functional sans-serif typography for controls and metadata
- restrained borders
- translucent raised surfaces
- soft, low-contrast shadows
- medium-to-large rounded corners
- calm gradients used sparingly
- an established Hearth spark as the signature visual
- spacious mobile layout
- Light and Dark Mode as equal experiences

These directions are approved as a starting system, not as an untouchable visual ceiling.

The rebuild may refine or replace individual palette, typography, shape, material, and layout choices when the result better expresses Hearth and improves usability.

Exact values and even selected visual approaches may change through native design exploration, contrast testing, and user evaluation.

---


## Design exploration requirement

Before final production tokens are locked, the Hearth Experience agent should explore improved visual directions rather than merely normalizing legacy CSS.

Exploration should test:

- more native iOS typography
- improved Light and Dark palettes
- cleaner surface hierarchy
- reduced card overuse
- stronger editorial layouts
- more coherent navigation
- improved memory presentation
- better media treatment
- more restrained ember effects
- clearer accessibility states

The legacy palette and typography pairing are starting hypotheses, not permanent requirements.

---

# Part I — Token architecture

## 4. Token layers

Use three token layers.

### Foundation tokens

Raw values such as:

- color values
- spacing units
- font sizes
- radii
- opacity
- shadow definitions

Foundation tokens must not normally be used directly in feature code.

### Semantic tokens

Purpose-based values such as:

- `text.primary`
- `surface.raised`
- `accent.primary`
- `border.subtle`
- `status.destructive`

Feature code should primarily use semantic tokens.

### Component tokens

Values scoped to a reusable component where semantic tokens alone are insufficient.

Examples:

- `personCard.background`
- `bottomNavigation.height`
- `memoryHero.radius`

Component tokens must not duplicate global semantics without reason.

---

## 5. Naming pattern

Recommended Swift naming:

```swift
HearthColor.Text.primary
HearthColor.Surface.raised
HearthSpacing.md
HearthRadius.lg
HearthTypography.display
HearthShadow.floating
```

Avoid token names tied to one screen unless the token is truly component-specific.

---

# Part II — Color

## 6. Color philosophy

Hearth’s palette should feel warm, quiet, intimate, and grounded.

Color should communicate:

- hierarchy
- interaction
- state
- emotional warmth
- relationship or category distinction where useful

Color must not communicate:

- moral value
- relationship quality
- urgency without real urgency
- completion as superiority
- ranking

---

## 7. Primary palette reference

The prototype currently uses these validated reference values:

### Dark reference

- background: `#17120F`
- raised background: `#211A16`
- ember: `#E0713E`
- ember soft: `#F0A167`
- gold: `#F0D29A`
- primary warm text: `#F8ECDC`
- muted text: `#9E8C7A`
- faint text: `#695849`
- brass: `#D2A761`
- sage: `#98AC91`

### Light reference

- background: `#F7F1E8`
- raised background: `#FFFAF2`
- ember: `#D96535`
- ember soft: `#F4B184`
- gold: `#A9803D`
- primary warm text: `#352A22`
- muted text: `#918274`
- faint text: `#B7AA9A`
- brass: `#A9803D`
- sage: `#72836E`

These are reference anchors, not permission to hardcode values throughout the app.

All values require final contrast verification in native implementation.

---

## 8. Semantic color roles

### Background

- `background.primary`
- `background.secondary`
- `background.grouped`
- `background.overlay`

### Surface

- `surface.base`
- `surface.raised`
- `surface.sunken`
- `surface.translucent`
- `surface.selected`
- `surface.disabled`

### Text

- `text.primary`
- `text.secondary`
- `text.tertiary`
- `text.inverse`
- `text.accent`
- `text.disabled`

### Accent

- `accent.primary`
- `accent.primarySoft`
- `accent.secondary`
- `accent.secondarySoft`

### Border

- `border.subtle`
- `border.standard`
- `border.emphasis`
- `border.focus`
- `border.destructive`

### Status

- `status.success`
- `status.warning`
- `status.destructive`
- `status.information`
- `status.recording`

### Overlay

- `overlay.scrim`
- `overlay.light`
- `overlay.heavy`

---

## 9. Proposed semantic mapping

### Dark Mode

- `background.primary` → warm near-black
- `background.secondary` → slightly raised warm brown-black
- `surface.base` → warm dark surface
- `surface.raised` → higher-contrast warm surface
- `text.primary` → warm cream
- `text.secondary` → warm muted taupe
- `text.tertiary` → faint brown
- `accent.primary` → ember
- `accent.primarySoft` → soft ember
- `accent.secondary` → gold
- `border.subtle` → low-opacity warm cream

### Light Mode

- `background.primary` → warm paper
- `background.secondary` → warm off-white
- `surface.base` → paper surface
- `surface.raised` → brighter warm surface
- `text.primary` → warm dark ink
- `text.secondary` → muted warm gray-brown
- `text.tertiary` → faint warm gray
- `accent.primary` → deeper ember
- `accent.primarySoft` → peach ember
- `accent.secondary` → brass gold
- `border.subtle` → low-opacity warm ink

---

## 10. Supporting semantic families

The prototype uses supporting families that may distinguish relational intentions or content types:

- Tending / sage
- Stoke / ember
- Shelter / plum
- Rekindle / brass
- Build / quiet blue

These may be preserved only when they have an approved semantic purpose.

They must not become:

- relationship scores
- emotional diagnoses
- universal categories forced on every person
- meaning communicated by color alone

Each supporting color requires:

- text or icon support
- Light and Dark variants
- contrast validation
- documented use

---

## 11. Destructive color

The prototype includes recording red and occasional generic red values.

The rebuild must define one semantic destructive family.

Use destructive color only for:

- deletion
- unrecoverable loss
- recording state when platform convention supports it
- genuine errors requiring attention

Do not use red for ordinary relationship drift, missed plans, or “not this week.”

---

## 12. Color-accessibility rules

All text and meaningful icons must meet approved contrast standards.

Requirements:

- normal text: minimum WCAG AA contrast
- large text: minimum WCAG AA large-text contrast
- controls: sufficient contrast against surrounding surfaces
- focus and selected states: distinguishable without color alone
- disabled states: still understandable
- media overlays: tested against varied imagery

No token is approved until contrast is tested in both appearance modes.

---

# Part III — Typography

## 13. Typography philosophy

Hearth uses typography to balance emotional warmth with functional clarity.

Two roles are required:

### Editorial role

Used for:

- meaningful headlines
- memory text
- reflective prompts
- person names in expressive contexts
- affirmations
- narrative content

### Interface role

Used for:

- buttons
- labels
- metadata
- navigation
- settings
- form fields
- status
- accessibility-critical controls

---

## 14. Prototype typography reference

The prototype uses:

- **EB Garamond / Georgia** for editorial content
- **Inter / system sans-serif** for interface content

This pairing is validated visual evidence.

The native rebuild must make an explicit font decision:

### Option A — Preserve branded fonts

Use an approved editorial serif and Inter if:

- font licensing is confirmed
- assets are bundled correctly
- Dynamic Type scaling is implemented
- weight availability is sufficient
- fallback behavior is defined

### Option B — Native-first typography

Use Apple system typography and a native or approved serif treatment if it better supports:

- Dynamic Type
- accessibility
- platform consistency
- loading reliability
- localization

The final family decision requires explicit approval.

No developer may silently substitute unrelated fonts.

---

## 15. Typography roles

Define these semantic roles:

- `display`
- `largeTitle`
- `title1`
- `title2`
- `title3`
- `headline`
- `body`
- `bodyEmphasized`
- `callout`
- `subheadline`
- `footnote`
- `caption1`
- `caption2`
- `buttonPrimary`
- `buttonSecondary`
- `navigationLabel`
- `metadata`
- `overline`

Each role must define:

- family
- base size
- weight
- line height
- letter spacing
- Dynamic Type mapping
- maximum intended width behavior
- truncation policy

---

## 16. Typography reference scale

Prototype evidence clusters around:

- 30 px wordmark
- 24–25 px expressive headings
- 20–21 px narrative or section content
- 18 px person names
- 14–15.5 px controls and body UI
- 12–13.5 px helper text and metadata
- 10–11.5 px compact navigation and labels

The rebuild should consolidate these into a smaller semantic scale.

Recommended initial mapping:

- Display: 34
- Large title: 30
- Title 1: 26
- Title 2: 22
- Title 3: 20
- Headline: 17
- Body: 17
- Callout: 16
- Subheadline: 15
- Footnote: 13
- Caption 1: 12
- Caption 2: 11

These are starting references and must map to Dynamic Type styles rather than remain fixed point sizes.

---

## 17. Typography rules

- Do not use fixed-height containers for text.
- Do not reduce font size merely to avoid layout work.
- Use line limits only when loss of content is acceptable.
- Preserve full text for important relational context.
- Avoid all-caps except short overlines.
- Use tracking sparingly.
- Avoid excessive bold.
- Use serif for emotional emphasis, not every screen.
- Use interface typography for controls even inside editorial surfaces.

---

# Part IV — Spacing and layout

## 18. Base spacing unit

Use a 4-point base system.

Approved spacing scale:

- `xxs` = 4
- `xs` = 8
- `sm` = 12
- `md` = 16
- `lg` = 20
- `xl` = 24
- `xxl` = 32
- `xxxl` = 40
- `huge` = 48

Rare exceptions require component documentation.

---

## 19. Horizontal margins

Prototype evidence commonly uses 18–24 px mobile margins.

Recommended semantic margins:

- compact screen margin: 16
- standard screen margin: 20
- spacious/editorial screen margin: 24

A feature must choose one documented layout mode.

Do not introduce arbitrary 17, 18, 22, or 26 point screen margins.

---

## 20. Vertical rhythm

Use spacing to distinguish:

- screen header
- section header
- section body
- card groups
- primary decision
- supporting context
- bottom-navigation clearance

Recommended relationships:

- label to field: `xs`
- title to subtitle: `xs`
- related controls: `sm`
- card internal blocks: `md`
- section groups: `xl`
- major screen regions: `xxl`

---

## 21. Safe areas

All screens must respect:

- top safe area
- bottom safe area
- home indicator
- keyboard
- persistent bottom navigation
- sheets
- Dynamic Island and notch behavior

Do not use fixed padding to imitate safe-area behavior.

---

## 22. Content width

The prototype uses a 430 px max-width phone shell.

The native app must use responsive iPhone width.

Rules:

- full-width content uses semantic screen margins
- reading-heavy content may use a narrower readable width
- cards must not become unnecessarily narrow
- landscape and larger devices require explicit behavior
- iPad optimization remains separately scoped

---

# Part V — Shape

## 23. Radius philosophy

Hearth should feel soft but not bubbly.

The prototype contains radii from 9 to 34 px, with heavy concentration around 11–20 px.

The rebuild should consolidate them.

Approved radius scale:

- `xs` = 8
- `sm` = 12
- `md` = 16
- `lg` = 20
- `xl` = 24
- `xxl` = 32
- `capsule` = system capsule
- `circle` = full circle

---

## 24. Radius usage

- small controls: `sm`
- standard cards: `md`
- prominent memory or reflective cards: `lg`
- sheets and large containers: `xl`
- floating bottom navigation: `xl`
- avatars: `circle`
- badges: `capsule`

Avoid using a different radius for every component.

---

## 25. Borders

Borders should be subtle and warm.

Approved widths:

- hairline: platform pixel
- standard: 1 point
- emphasis: 1.5 points
- focus: 2 points where needed

Use borders for:

- surface separation
- focus
- selection
- state
- input boundaries

Do not outline every element.

---

# Part VI — Shadows, materials, and elevation

## 26. Elevation philosophy

Hearth should feel layered, not floating everywhere.

Most hierarchy should come from:

- spacing
- typography
- surface contrast
- borders

Shadows are reserved for:

- floating navigation
- sheets
- prominent overlays
- signature spark
- selected elevated moments

---

## 27. Shadow roles

Define:

- `shadow.none`
- `shadow.subtle`
- `shadow.raised`
- `shadow.floating`
- `shadow.overlay`
- `shadow.spark`

Each shadow must define separate Light and Dark behavior.

Dark Mode shadows often require stronger opacity but less spread.

Light Mode shadows should remain warm and restrained.

---

## 28. Prototype shadow reference

Validated patterns include:

- soft navigation shadow
- inset highlight on cards
- limited ember glow for signature moments
- stronger upward shadow for bottom sheets
- subtle card lift on interaction

Avoid migrating:

- repeated glowing borders
- many simultaneous shadows
- decorative glow on ordinary controls
- desktop hover elevation as primary feedback

---

## 29. Materials and blur

Translucent material may be used for:

- floating bottom navigation
- overlays
- sheets
- temporary chrome

Rules:

- content must remain readable
- Reduce Transparency should be respected where applicable
- material must not hide state
- blur is not a substitute for hierarchy
- avoid excessive stacked translucent layers

---

## 30. Gradients

Gradients may be used sparingly for:

- Hearth spark
- reflective memory moments
- selected warm emphasis
- subtle ambient background depth

Avoid:

- gradient on every button
- high-saturation gradients
- gradients used to compensate for weak hierarchy
- gradients that reduce text contrast
- decorative gradients without semantic purpose

---

# Part VII — Iconography and signature visuals

## 31. Icon system

Prefer:

- SF Symbols when semantically appropriate
- consistent stroke weight
- familiar iOS meanings
- approved custom Hearth icons only when necessary

Icons must:

- have accessible labels when interactive
- align optically with text
- use consistent sizing
- support selected and unselected states
- not communicate meaning by color alone

---

## 32. Icon sizes

Recommended roles:

- compact inline: 16
- standard control: 20
- navigation: 22–24
- prominent action: 28
- decorative/signature: component-defined

Do not use arbitrary icon sizes.

---

## 33. Hearth spark

The established Hearth spark is the signature visual.

It may appear in:

- primary Hearth navigation
- recording or Tell the Hearth
- completion affirmation
- selected brand moments
- empty states when meaningful

It must not be replaced with:

- generic yellow circles
- stars
- random flame emoji
- inconsistent spark variants

Rules:

- preserve a single approved geometry
- define Light and Dark behavior
- define static and animated states
- define Reduce Motion behavior
- avoid overuse

---

## 34. Avatars

Person avatars may use:

- chosen photo
- initials fallback
- approved category accent
- neutral placeholder

Rules:

- do not use color as the only identity cue
- maintain readable initials
- define photo crop behavior
- define missing and failed-image state
- preserve privacy
- avoid status rings that imply relationship quality

---

# Part VIII — Imagery and media

## 35. Memory media

Photos and video should feel integrated with the memory, not pasted onto a generic card.

Define:

- aspect-ratio families
- crop behavior
- full-screen viewing
- loading placeholder
- failure state
- deletion
- replacement
- caption behavior
- accessibility description
- video controls
- muted/autoplay policy

Autoplay with sound is not allowed.

---

## 36. Media aspect ratios

Recommended supported presentation roles:

- avatar: square/circle crop
- memory thumbnail: 4:3 or square
- memory hero: source-aware constrained ratio
- video preview: 16:9 or source-aware
- full-screen: aspect fit

Do not force every memory into one crop.

---

# Part IX — Component states

## 37. Required visual states

Every interactive component must define:

- default
- pressed
- selected
- focused
- disabled
- loading
- success where relevant
- error where relevant

Pointer hover may exist in prototypes but must not be required for iOS understanding.

---

## 38. Pressed state

Pressed feedback should be subtle and immediate.

Allowed:

- slight scale reduction
- surface change
- border emphasis
- haptic feedback
- opacity adjustment

Avoid:

- large bounce
- dramatic glow
- long animation
- layout shift

---

## 39. Disabled state

Disabled controls must:

- remain legible
- explain why when not obvious
- avoid appearing interactive
- preserve contrast
- not rely only on opacity below readable levels

Prefer hiding unavailable actions only when their absence will not confuse the user.

---

## 40. Focus state

Keyboard and accessibility focus must remain visible.

Focus treatment should use:

- border
- shape
- contrast
- platform focus behavior

Do not remove native focus without an equivalent.

---

# Part X — Light and Dark Mode

## 41. Equal-status themes

Light Mode and Dark Mode are both first-class.

Do not design one as a simple color inversion of the other.

Each must preserve:

- warmth
- hierarchy
- contrast
- material behavior
- media readability
- accent meaning
- signature spark identity

---

## 42. Dark Mode

Dark Mode should use:

- warm near-black, not pure black everywhere
- raised warm surfaces
- cream text
- restrained ember glow
- subtle warm borders

Avoid:

- low-contrast brown-on-brown text
- excessive glowing orange
- muddy surfaces
- pure black cards against pure black background

---

## 43. Light Mode

Light Mode should use:

- warm paper
- warm ink
- soft raised surfaces
- deeper ember for contrast
- restrained brass/gold

Avoid:

- sterile white
- washed-out muted text
- peach-on-cream low contrast
- heavy gray shadows
- yellow placeholder shapes

---

# Part XI — Accessibility and platform adaptation

## 44. Dynamic Type

All typography roles must use scalable metrics.

Components must support:

- multiline text
- larger vertical expansion
- reflow
- scrolling
- alternate layout at accessibility sizes

Do not cap text scaling in core content without an approved exception.

---

## 45. Differentiate without color

Selected, active, warning, recording, and destructive states require:

- label
- shape
- icon
- border
- or another non-color indicator

---

## 46. Reduce Motion and Reduce Transparency

The design system must define alternatives for:

- spark animation
- screen transitions
- sheet transitions
- card swipes
- completion affirmation
- recording pulse
- blurred materials

---

## 47. Localization resilience

Layouts must support longer translated strings.

Rules:

- avoid fixed button widths for text actions
- allow labels to wrap
- avoid embedding text in images
- preserve hierarchy in Chinese and other future languages
- test right-to-left readiness where practical even if not V1

---

# Part XII — Implementation rules

## 48. Token use

Feature code must not introduce a new raw visual value when an approved token exists.

When no token fits:

1. identify the semantic need
2. search existing tokens
3. explain why reuse is insufficient
4. propose a new token
5. test both themes
6. test accessibility
7. update this document or component documentation
8. obtain approval

---

## 49. SwiftUI implementation

Recommended structure:

```swift
enum HearthSpacing { ... }
enum HearthRadius { ... }
enum HearthTypography { ... }
enum HearthShadow { ... }

extension Color {
    static let hearthBackgroundPrimary = ...
}
```

A more sophisticated theme structure may be approved if it creates genuine value.

Avoid environment-wide complexity without need.

---

## 50. Prototype implementation

HTML/CSS prototypes should mirror semantic tokens with CSS custom properties.

Example:

```css
:root {
  --color-background-primary: ...;
  --color-text-primary: ...;
  --space-md: 16px;
  --radius-md: 16px;
}
```

Do not preserve legacy token names merely because they already exist.

---

## 51. No one-off values

A one-off value is allowed only when:

- geometry is unique and meaningful
- media requires source-specific sizing
- safe-area or platform behavior requires calculation
- the value belongs to a documented component

Every exception should be easy to explain.

---

## 52. Visual regression review

Meaningful UI changes must verify:

- Light Mode
- Dark Mode
- smallest supported iPhone width
- largest supported iPhone width
- default Dynamic Type
- accessibility Dynamic Type
- VoiceOver labels and order
- Reduce Motion
- media absent
- media present
- loading
- empty
- error
- keyboard
- safe areas
- bottom navigation overlap

---

# Part XIII — Legacy migration

## 53. Preserve

Treat as validated visual evidence from the prototype, subject to improvement:

- warm palette direction
- ember and gold identity
- warm paper and warm dark backgrounds
- editorial/interface typography pairing
- restrained surface separation
- signature spark
- spacious rhythm
- deliberate motion
- Light and Dark character

---

## 54. Consolidate

Consolidate:

- hundreds of font sizes into semantic roles
- radii into the approved scale
- margins into layout modes
- shadows into named roles
- repeated ember gradients into limited component treatments
- category colors into approved semantic families
- duplicated card styles into reusable components

---

## 55. Reject

Do not migrate:

- desktop hover dependencies
- arbitrary one-off values
- duplicate CSS overrides
- yellow circle placeholders
- inconsistent shadow stacks
- hardcoded theme-specific colors inside feature code
- fixed-height text containers
- decorative gradients without purpose
- inaccessible muted text
- generic emoji iconography

---

# Part XIV — Open design decisions

## 56. Decisions still requiring approval

- exact branded font families
- whether Inter remains the interface font in native iOS
- final contrast-adjusted palette values
- exact category-color semantics
- final spark geometry and animation
- exact bottom-navigation material
- exact card elevation strategy
- full media aspect-ratio behavior
- whether users may choose System, Light, and Dark appearance
- high-contrast appearance support

No agent should silently finalize these.

---

## 57. Document relationships

This document governs visual tokens and system behavior.

Related documents:

- `experience-principles.md`
- `components.md`
- `motion.md`
- `accessibility.md`
- `docs/architecture/navigation.md`
- feature specifications

When a component or feature conflicts with this system, the conflict must be resolved and documented before implementation.

---

## 58. Final design-system rule

> Hearth’s visual system should make warmth feel disciplined.

Every color, type style, space, shape, shadow, and motion should help the user understand what matters without competing with it.
