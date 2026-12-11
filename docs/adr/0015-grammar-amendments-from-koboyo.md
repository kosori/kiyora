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
