# Grammar amendments from Koboyo, enumerated

ADR-0005 froze the copied grammar. This ADR amends it by an enumerated allow-list only: each item below is a deliberate, tested divergence; anything not listed stays as copied, and a further divergence needs a further ADR.

Evidence: `bunx koboyo check` (koboyo 0.15.0) on `arrows: elbow\nA -> B` passes with 2 nodes and 1 edge; the word form `arrows elbow` instead parses as extra nodes upstream (3 nodes), so only the keyed spelling is upstream-attested — Kiyora accepts both spellings below.

## Allow-list

- **A1 — `arrows:` directive.** `arrows elbow` (word form) and `arrows: elbow` (keyed form) set `GraphDiagram.arrows`, one of `straight | elbow | curved`. The bridge maps it to the connector `route`; absent, connectors draw `straight` as before. An unknown value warns (`unknown-attribute`) and falls back to `straight`.
- **A2 — Second title everywhere.** The first title wins in graph, sequence, class and mindmap diagrams. A later title line is always consumed — never a node, never an error — and emits an `attribute-ignored` warning, `duplicate title ignored`.
- **A3 — Sequence arrows.** Reverse tokens (`<-`, `<--`, `<-.-`, …) swap message ends. Bidirectional tokens (`<->`, `<-->`, `<-.->`, `<>`, …) set the new optional `Message.bidirectional`. Chained `A -> B -> C` splits per hop, the `: label` applying to every hop, following the graph precedent. Self-messages keep their existing warning-and-drop.
- **A4 — Mindmap branch id dedupe.** Branch ids are uniquified (`uniqueId` over the slug) so duplicate labels get distinct ids. Internal bugfix; tree structure unchanged.
- **A5 — Open-chevron sequence heads and hanging icon badges (schema v4).** Live-verified against Koboyo: sequence message arrowheads are open two-stroke chevrons, where architecture diagrams keep the filled arrow. Sequence messages therefore wear the new `open-chevron` head at the end (and at the start when bidirectional); graph edges are unchanged. A graph's `icons: badge` directive — `icons: hanging` parses to the same value — stamps a `badge: { name, position: 'hanging' }` on each figure node whose `icon:` attribute resolves to a shipped dataset icon (a small alias table maps source words like `api`, `browser` and `cache` to dataset names); `icons: inside` stamps nothing this slice and still warns. Only the hanging position exists; the badge's chip sizes are Kiyora's own constants, not measured from Koboyo. One schema bump to v4 carries both: the spike found `sticky.fit` shipped without a bump before the migration chain existed, but every additive change since the chain landed (v2's optional source, v3's icon kind) bumped, and an old build would silently strip a badge while rejecting an open-chevron head as corrupt — the bump turns both into one honest newer-version refusal.

## Explicit non-goals

- No dotted/dashed split: Kiyora keeps conflating `-.->` with `-->` (its `isDotted`), matching live Koboyo's behaviour.
- No trailing-text family headers or a wider refusal blocklist beyond the exact refusals the bridge's diagnosis names.
- No package/tier aliases, and ERD field order is unchanged.
- No sequence `activate`/`note`/blocks/self-message loops; deferred to a later slice with its own probes.
- No serializer: source stays authored text, the AST is never written back.

## Consequences

- `packages/dsl/src` is no longer byte-identical to the copied parser; the golden fixtures remain its specification, and new behaviour gets new fixtures generated from the parser, never hand-written.
- Diagnostics stay honest (invariant 7): a refusal or a duplicate title is a named diagnostic with a span, never a silent drop or a junk node.

## Polish-2 amendments (A6–A11)

Recorded ahead of their slices: each entry is probed Koboyo behaviour the polish-2 work implements against, and an entry is not implemented because it is recorded here. Per invariant 3, Koboyo measurements are qualitative targets only; every layout constant this work ships is Kiyora's own.

- **A6 — Cardinality-token relations.** In class and ERD grammar, `A 1:N B: label` sets `fromCard`/`toCard` on the relation, and the label stays centre-only: Koboyo draws no end text, glyphs only. Coarse `1:N` is one-or-many — the `||--|{` glyphs, not `||--o{`. Dotted crowfoot tokens (`||..o{`) draw the same glyphs dashed. The connector scan goes longest-first, so a dotted token is never misread as a shorter token plus junk.
  Evidence: CLI probe — glyphs only, no end text; `1:N` renders as one-or-many.
- **A7 — Class tolerance.** `direction:` takes the colon form. A close-line `}[attrs]` closes the class silently, ignoring the attrs: Koboyo accepts it and applies no colour, and Kiyora matches. Field keys are bare `pk`/`fk` only — Koboyo warns and drops `(pk)` too; Kiyora's parser is unchanged here, and its render spelling becomes `(pk)` in a later slice.
  Evidence: CLI probe — `}[attrs]` accepted with no colour applied; `(pk)` warned and dropped upstream.
- **A8 — Sequence activation, notes and self-messages.** `activate`/`deactivate`, `note left/right/over`, and self-messages join the sequence grammar; this supersedes the sequence non-goal above for those three, while blocks stay deferred to a later PR. Koboyo's native block syntax is braces — `loop X { … }`, `} else {` — recorded here as the target spelling. Until the blocks slice, the mermaid converter still drops block lines with a warning; a later slice converts them to braces while the bridge still warns them undrawn.
  Evidence: CLI probe for the brace spelling; code for the converter's current drop.
- **A9 — Keyed `font-size:` and `spine:`; `fit:` warn-drop.** `font-size:` is honoured in the graph family only; in ERD and mindmap it is warn-ignored, matching upstream. The word form is warn-dropped in Kiyora — a deliberate honesty divergence from Koboyo's junk node (invariant 7). `spine:` keyed-aligns a chain. `fit:` is warn-drop only in this PR.
  Evidence: CLI probe — keyed form honoured upstream in graph, ignored in ERD/mindmap; word form becomes a junk node upstream.
- **A10 — Mindmap title stamp.** An authored title always stamps, even when it equals the root label; an untitled mindmap stamps the root label. This is the live app's behaviour and it wins over the CLI, where no title stamped "Diagram" — the discrepancy is recorded, not matched.
  Evidence: live app; CLI probe disagrees (no-title stamps "Diagram").
- **A11 — Schema v5, one bump.** A single bump carries an anchor offset field (the sequence desync) and a `staircase` route enum (self-calls). Explicitly not riders: a `textColour` field (derived contrast paint instead), connector end labels (the CLI proves Koboyo has none), a badge-inside enum, and a stadium figure.
  Evidence: code — sequence anchor desync and self-call routing in the current paint path; CLI probe — no connector end labels upstream.

## Polish-3 amendments (A12–A14)

Recorded ahead of its slice, for the same reason as A6–A11; this entry supersedes the trailing-text non-goal above.

- **A12 — First-token refusals.** Unsupported headers refuse by first token, with or without trailing arguments, at the first token's span, instead of misparsing as graph nodes: the bridge refuses its Mermaid set (case-sensitive, plus `^C4[A-Z]`) with a Mermaid message, and the native words (`gantt`, `timeline`, `venn`, `matrix`, `cycle`, `funnel`, `pyramid`, `wireframe`, …) and `chart <kind>` refuse as `unsupported family "<word>"`. Matching is exact-case for the native words — a lowercase `timeline` header refuses, a capitalised `Timeline` node draws — but the hijack stands: a lowercase native word opening a declaration line (`timeline = X`, `venn -> db`) is a node only when an edge/declaration token follows it, so other lowercase-word lines are refused rather than drawn. The camelCase Mermaid set is bridge-only; the DSL mirror covers the lowercase native and chart rules alone, so `parse()` by itself still misparses a camelCase Mermaid header as a graph — pre-existing, and the bridge catches it.
- **A13 — Group label constants.** A labelled group's label paints at 14px in the palette gray, flush-left with the container edge. These are Kiyora's own visual judgement (invariant 3), not a measurement copied from Koboyo; the 24-high label strip they sit in is unchanged.
- **A14 — Stadium figure and schema v6.** This supersedes A11's non-goal sentence excluding a stadium figure; A11 itself is unchanged. Koboyo's statemachine states are stadium-shaped, so ordinary statemachine states now default to the new `stadium` figure — a rounded rectangle whose corner radius is half the shorter side — instead of a rounded rectangle; an explicit shape (including `rectangle`) still wins, and start/end defaults are unchanged (bold gray circle / double-circle). One schema bump to v6 carries the new figure kind: an old build would silently strip a stadium while accepting the board, so the bump turns that into one honest newer-version refusal, following the A5/A11 precedent. No `pill` alias is added; Koboyo's token is `stadium` only.
