# Privacy

The public repository uses Sam, a fictional character. It contains no real-child reference sheet, family photograph, generated family book, personal network address, private production identifier, API key, or private Git history. The original public repository history is retained.

## When you run your own copy

Generation sends relevant uploaded images, character and style references, story choices, text and scene descriptions from your server to the selected AI providers. OpenAI supplies the default writing, image, review and speech calls. Selecting Claude adds Anthropic for writing. Provider retention and data-use terms are governed by your accounts and their current policies; this app does not override those terms.

Uploads are resized in the browser, which does not make them anonymous. Use only images you are comfortable processing through those providers.

The browser stores books and preferences in IndexedDB/local storage. In the full local workflow, your computer also stores preparation inputs, provider checkpoints, rendered media and complete books under `.wrangler/local-state/`. Temporary preparation retention is distinct from the permanent book library. D1 contains request counters and generation-ledger metadata. Logs may contain error or timing information. None of these local stores is an encrypted vault.

The app does not supply user accounts or cross-user isolation for a public service. Same-origin checks and anonymous counters are not authentication. Keep the deployment private or add suitable access control before sharing it. A public GitHub repository does not mean the live family app is public.

## Deletion and backup

Use the bookshelf to remove browser books. Removing a browser copy does not remove a separate server backup. Review server-library deletion/export controls and local filesystem backups separately. Clearing browser data destroys browser-only books. Preserve server state when upgrading; stop the app before making filesystem backups.

Never commit `.dev.vars`, `.env` files, local state, personal exports, screenshots containing private stories, or real-character references. The ignore rules and release audit help catch mistakes, but do not replace checking what you publish.
