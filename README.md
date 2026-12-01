# StoryGen

### A small idea. A whole storybook.

![StoryGen turns a drawing into an illustrated adventure](docs/media/hero-transformation.webp)

**Turn a drawing, a brick build, or a one-line idea into a nine-page illustrated adventure—with a familiar hero, a clear plot, and a voice to read it aloud.**

StoryGen is a self-hosted storytelling app built around a deceptively hard question: can generated stories be surprising *and* easy for a young child to follow?

This second-generation release brings together story planning, visual continuity, narration, and a persistent library in a phone-friendly reader. The public edition stars **Sam, a fictional demonstration character**. It contains no family photographs, real-child likeness, private stories, or production credentials.

[Get started](docs/GETTING-STARTED.md) · [How it works](docs/ARCHITECTURE.md) · [Privacy](PRIVACY.md) · [Media rights](ASSETS.md)

## From imagination to bedtime

![The current StoryGen studio](docs/media/studio.jpg)

1. **Bring an idea.** Upload a drawing or photographed creation—or start an adventure without a photo. Add a sentence, choose the mood, and let StoryGen invent the rest.
2. **Build a story that goes somewhere.** The writer considers three premises, selects one, and connects a clear want, an obstacle, a meaningful choice, and a payoff across nine pages.
3. **Keep the pictures in the same book.** A character reference, a book-specific outfit, shared art direction, and page-level scene contracts guide the illustrations.
4. **Read, listen, return.** Swipe through the pages, switch to night mode, play narration, and keep favorite adventures on the bookshelf.

![The StoryGen reader with the fictional Sam demonstration book](docs/media/reader.jpg?v=20261201)

*The included sample is the original fictional demonstration book, shown in the updated reader. It is available without an API key; it is not presented as a newly generated benchmark.*

## How we keep stories clear and enjoyable

A good bedtime story gives a child a reason to care, something to wonder about, and an ending that makes sense. StoryGen's writing and review loop is built around a simple question: **could a six-year-old follow this after hearing it once—and want to hear what happens next?**

**Imagine → write → check → revise if needed → illustrate and read → use feedback next time.**

1. **Find a fresh adventure.** The writer considers three short, different ideas before choosing one. Short summaries from up to 20 recent adventures help it avoid repeating the same problem and ending with different scenery. Worlds and supporting characters can be invented for the story; familiar favorites are optional.

2. **Give the hero something worth doing.** Sam gets one clear goal and a personal reason to pursue it. The writing brief asks for three to five meaningful developments: a discovery, a choice, a setback, or a consequence that changes what happens next. Short, familiar language leaves room for jokes, dialogue, suspense, and quiet wonder. Excitement should come from events and choices a child understands. Clothing descriptions and instructions about moving objects should not crowd out the plot.

3. **Check it from the listener's point of view.** A separate AI review reads the actual story and tries to retell its goal, problem, and solution in three short sentences a child could say. It must use the spoken pages themselves; explanations hidden in the art instructions do not count. The review also checks that pages connect, Sam's choices matter, the ending follows from what he did, and the story has enough movement or discovery for the chosen mood. A gentle story can be engaging without a chase.

4. **Revise a weak draft, with limits.** A failed story check can trigger one automatic revision. The instruction is to remove a confusing step or strengthen a weak sequence, rather than add a longer explanation. For example, if the ending needs a tool the child has never heard of, the fix is to establish it earlier or choose a simpler solution. Parents can also turn on a preview, read all nine pages, and request a simpler version before any illustrations or narration begin.

5. **Make the pictures and voice tell the same story.** Each illustration gets a visible moment from the accepted page, with shared references for the hero, outfit, setting, and creation. If something changes in the story, later pictures should reflect that change. Narration uses the accepted page text and reading directions, so the child can look, listen, and follow the same adventure.

6. **Bring the bedtime reaction into the next book.** After reading, a parent can choose “Loved it,” “Hard to follow,” “Too scary,” “Too slow,” or “Too similar.” Recent feedback guides later stories: keep an appealing quality, simplify a chain of events, soften the tension, or try a different kind of adventure. These choices guide generation requests; they do not retrain the model.

The automated checks help catch problems, but enjoyment is judged by the child reading with you. They can still miss weak writing or visual mistakes, which is why parent review and feedback remain part of the loop.

For the implementation, see the [writing and listening brief](app/story-craft.js), [editorial checks](app/api/generate-story/story-generator.js), and [feedback guidance](app/story-preferences.js).

## What changed in this release

| Area | What the app now does |
| --- | --- |
| Story design | Invents settings and purposeful characters around a plot, with familiar worlds and villains as optional choices. |
| Writing | Checks causal continuity, child agency, readability, and whether the story develops; can request one revision for a weak draft. |
| Variety | Uses compact history from up to 20 adventures to discourage repeated premises and accidental repeated character names. |
| Artwork | Keeps identity, outfit, creation geometry, and scene state consistent; checks illustrations and supports targeted repair. |
| Narration | Generates page-by-page audio, with the device's read-aloud voice available as a fallback. |
| Reliability | Saves preparation checkpoints on the home server, so closing the phone does not abandon an accepted book. |
| Storage | Keeps a 20-book browser shelf, plus a persistent home-server library with restore and export/import. |
| Reader | Phone-first layout, day/night themes, swipe navigation, reading progress, favorites, and search. |

## More than a prompt box

The engineering work is in the handoffs: making sure the picture depicts the event the child just heard, a retry does not silently buy another illustration, and a book survives a lost mobile connection.

![StoryGen's writing, illustration, narration and storage pipeline](docs/media/pipeline.svg)

- **One shared story contract.** Prose, pictures, and narration work from the same accepted page plan. Signed passes bind generation to that plan.
- **Checks before a finished book.** Structural checks and an editorial pass review the writing. To reduce waiting, the first two pages can begin illustrating after passing their own checks while the rest of the story finishes. With parent preview enabled, all media waits for approval. These checks do not guarantee literary quality.
- **Parallel work where it is safe.** Later illustrations and narration can overlap once their continuity requirements are available.
- **Recoverable work.** A local preparation service tracks jobs and media independently of the browser. Uncertain paid requests stop for recovery rather than retrying without bounds.
- **A library, not a temporary result screen.** Finished books have validated manifests, separate media files, and transfer paths between the server and browser.

## Run it locally

Requires **Node.js 22.13+** and npm. macOS and Linux are the intended local environments; Windows has not been verified for the full home-server workflow.

```bash
git clone https://github.com/DLiang-pub/storygen.git
cd storygen
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:3810** to explore the fictional sample. To generate your own books, copy `.dev.vars.example` to `.dev.vars` and add your own OpenAI API key, then restart. The optional Claude provider requires an Anthropic key. Keys stay on the server.

The local launcher starts the app, prepares its local database, and runs the background preparation service. **The computer must stay awake while it works.** No Cloudflare account is needed for this local mode.

See [the setup guide](docs/GETTING-STARTED.md) for model settings, phone access, development mode, and troubleshooting. The default source configuration uses GPT-6 Astra at low reasoning effort for writing and high-quality image rendering; model access is account-dependent. Rendering, review, and narration incur API charges. This repository does not include an API allowance or a hosted generation service.

## Stack and validation

React · TypeScript / JavaScript · vinext / Vite · Cloudflare Workers runtime · D1 / SQLite · Node.js preparation service · IndexedDB · OpenAI APIs · optional Anthropic provider

```bash
npm test        # production build, then automated regression tests
npm run dev     # frontend development; browser-managed generation
```

The suite exercises story contracts, provider wiring, image and narration recovery, library transfers, validation, and request boundaries with local fixtures and mocked providers. It does not spend money on a live story. See [release validation](docs/RELEASE.md) for what was actually checked.

## Privacy, boundaries, and reuse

This is a portfolio source release and a self-hosting project, not a public child-account service. Generation sends relevant story text and images to the configured AI providers. Browser storage is device-specific; home-server storage is local filesystem data. Neither should be treated as encrypted backup.

An adult should review generated output. The default listener is local-only; adding phone access requires your own trusted network or access control. Request counters are not a monetary spending cap. Details: [PRIVACY.md](PRIVACY.md), [SECURITY.md](SECURITY.md), and [deployment notes](docs/DEPLOYMENT.md).

**Code:** [MIT](LICENSE). **Illustrations, character sheets, branding, and demonstration media:** reserved under [ASSETS.md](ASSETS.md). Replace those media before reusing the project in your own product. Third-party characters remain subject to their owners' rights.
