# Architecture

StoryGen has a phone-friendly React client, API routes running in a Workers-compatible runtime, and a Node preparation service for the complete local workflow.

## Generation

1. The browser compresses an optional upload and submits story choices, an idempotency identifier, and bounded recent-adventure metadata.
2. The writing pipeline considers three premises, selects one, and produces a structured nine-page design. Story checks and editorial review can trigger one bounded revision.
3. Signed generation passes connect the accepted story, scene state, character identity, wardrobe, and creation details to artwork. Original worlds and casts are described per story; predefined options remain available.
4. A style reference and fictional hero sheet guide rendering. Page 1 provides a continuity reference; later pages can run concurrently. Physical state sheets are requested only when needed.
5. Page narration overlaps suitable artwork work. Media checks and targeted recovery avoid replacing an entire book because one page failed.
6. Complete books are validated and archived on the home server; the browser can restore them into its own library.

## Reliability and boundaries

The preparation service owns durable checkpoints and serves only authenticated loopback requests. The browser talks to same-origin API routes, not directly to that service. Capability tokens and signed passes bind operations to accepted work. Provider acknowledgements are saved so polling can continue without starting another paid request. Uncertain requests stop within bounded recovery policies.

The public build rejects private custom-asset directories and symlinks. Canonical references are accessible internally to generation routes but blocked from direct HTTP access. API keys stay server-side. Anonymous request counters reduce casual abuse; they do not authenticate a user or enforce a monetary budget.

## Storage

| Store | Contents | Lifetime |
| --- | --- | --- |
| Browser IndexedDB | Current story, up to 20 archived books, local preferences | Until deleted, evicted, or browser data is cleared |
| Local D1 / SQLite | Request counters and generation ledger metadata | Application retention rules |
| Preparation directory | Inputs, accepted jobs, checkpoints, temporary media | Seven-day preparation cleanup |
| Image-job directory | Provider task and rendering recovery records | Image-provider cleanup policy |
| Server book library | Validated finished manifests, pictures and narration | Separate from temporary preparation retention |

Full texts and media are not copied into the novelty history: the writer receives bounded summaries and plot/cast information. Book exports include their media; treat them as personal files when using a real child's character.

## Code map

- `app/page.tsx`, `app/globals.css`: studio, reader and shelf.
- `app/story-design.js`, `app/story-scene-plan.js`, `app/story-craft.js`: shared story contracts.
- `app/api/generate-story*`: writing, editorial checks and polling.
- `app/api/generate-page-image`, `app/api/generate-page-narration`: media.
- `scripts/local/preparation-manager.mjs`: checkpointed job lifecycle.
- `scripts/local/book-library.mjs`: filesystem library and transfers.
- `app/story-storage.ts`, `app/book-library.ts`: browser storage and server synchronization.
- `tests/`: contract, recovery, storage and HTTP-boundary regression coverage.
