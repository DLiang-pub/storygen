# Public release validation — 30 November 2026

This release updates the original public StoryGen repository with the current story-first pipeline, studio, reader, library, and recovery implementation. It retains the fictional Sam character and original public demo book.

## Verified

- Production build completed.
- 504 automated regression tests passed using local fixtures and mocked providers.
- Portable local startup ran with no API key, created its local database, and started the authenticated preparation service.
- The built-in book opened in the current reader; studio and reader screenshots were captured from this public edition.
- Phone-width layout checked at 390 pixels with no horizontal document overflow.
- Public-file audit checked tracked paths, credential patterns, symlinks, local machine paths, and embedded image metadata.
- A separate private-source comparison found no private hero sheet, private style sheet, or private sample-page bytes in the release. Personal names, private account identifiers, hosting identity, and the private network address were also checked.
- Added reference illustrations were visually reviewed; fictional scenery and creatures were retained. The style reference was replaced with already-public Sam artwork. Large-antagonist sheets containing child-sized scale figures were replaced by their character-free context plates.

## Scope and limitations

No new paid story was generated for this publication. Automated provider tests establish pipeline behavior, not live access to every configured model or the quality of every future story. The included sample artwork predates this release and is labeled as a demonstration.

The full local launcher was exercised on macOS. Windows and hosted Cloudflare deployment were not verified. A standalone Worker does not supply the Node filesystem preparation service.

No private application history was merged: this update starts from the existing public repository and imports a sanitized file snapshot. The private family deployment remains separate.
