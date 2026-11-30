# Getting started

## Explore without a key

Install Node.js 22.13 or newer, then run the four commands in the repository README. `npm start` expects a completed `npm run build` and opens the local app at http://127.0.0.1:3810. The built-in nine-page Sam book works without an API key. This is fictional demonstration content.

The local launcher creates two processes: the web app on port 3810 and an authenticated preparation service on loopback port 3811. It applies local database migrations automatically. Stop both with Ctrl+C. Keep the computer awake while generating.

## Generate a new story

Copy `.dev.vars.example` to `.dev.vars` and enter `OPENAI_API_KEY`. Do not put credentials in a browser, source file, screenshot, or Git commit. Restart the app after editing configuration.

Choose **Make a story**, start with Sam or upload a creation, add an optional idea, and choose the mood. **Surprise Sam** lets the writer invent a setting; returning to an earlier adventure is optional. Once accepted, home-server preparation continues if the phone closes. Return to collect the book when complete.

OpenAI model access and billing are separate from this repository. The configured model identifiers live in:

- `app/api/story-provider.js`: writing models and reasoning effort.
- `app/api/generate-story/story-generator.js`: planning, editorial and repair requests.
- `app/api/image-rendering.js`: artwork model, quality, complexity.
- `app/api/generate-page-image/character-check.js`: visual checking model.
- `app/api/generate-page-narration/page-narration-generator.js`: speech configuration.

Use models available to your account that support the required structured outputs, image inputs, background polling, and rendering options. Merely replacing a model string does not guarantee compatible behavior. The default configuration preserves the current app's Astra/low writer and rich image rendering. No paid live generation was part of the public-release validation.

The optional Claude provider requires `ANTHROPIC_API_KEY`; it is not needed for default generation.

## Data and backups

The launcher stores its local database, preparation checkpoints, image jobs, and complete book library under `.wrangler/local-state/`. Back up that directory while the app is stopped. Do not delete it to resolve a connection issue. The browser keeps up to 20 books separately in IndexedDB; clearing browser data removes those local copies. Use the app's book export/import and server restore controls.

Preparation jobs have a seven-day cleanup policy; complete server-library books are separate and do not expire with those jobs. Application restarts can reconcile accepted jobs from saved checkpoints. An uncertain provider outcome may still require explicit recovery to avoid duplicate charges.

## Phone access

The default listener is `127.0.0.1`, accessible only on the host computer. For a trusted private network, run with `STORYGEN2_HOST=0.0.0.0` and use that computer's private network address on the phone. This exposes the web app on all interfaces: use your firewall and trusted-network access controls. Do not forward it to the public Internet. Never expose port 3811. No personal network address is bundled in this release.

## Development

Run `npm run setup:local` then `npm run dev` for Vite development. This mode uses the browser-managed flow and its own local database rather than the persistent preparation service. Use `npm run build` and `npm start` to test the complete home-server workflow.

`STORYGEN2_PORT` and `STORYGEN2_PREPARATION_PORT` can select two different local ports. Default ports are 3810 and 3811. Stop any older process before restarting.

## Troubleshooting

- **Blank or missing pictures:** the sample uses bundled files; check the build first. New images require working API access and supported models.
- **Model or permission error:** check access to every configured writing, checking, image, and speech model. Do not repeatedly start new books to diagnose credentials.
- **Port in use:** stop the older app or choose different ports.
- **Interrupted generation:** return to the saved preparation. Recovery preserves completed pages; do not delete state or start a second paid book unnecessarily.
- **Missing audio:** use browser read-aloud while checking the speech error.
- **Build failure:** use the committed lockfile with `npm ci` and the supported Node version. Build warnings and failed tests should be investigated before deployment.

For your own character, replace the fictional reference sheet and update the identity in `app/sam-wardrobe.js`, story prompts, UI and fixtures consistently. The old `STORY_CHILD_NAME` / `STORY_CHILD_APPEARANCE` environment customization is not supported by this edition.
