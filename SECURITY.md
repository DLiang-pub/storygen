# Security

This is a self-hosted app for adult-supervised use, not a multi-user service. Default local startup listens only on loopback. Generation routes use same-origin checks, bounded inputs, signed generation passes, and anonymous request counters. These controls do not authenticate individual users and are not a currency spending cap.

The preparation service binds to loopback and uses a fresh shared secret. Do not expose its port. Canonical reference assets and private custom-asset directories are denied direct HTTP access. The build rejects private custom assets and symlinks in its distribution.

Store provider keys in ignored `.dev.vars` or your deployment's secret store. Never use a client-exposed environment variable for keys. Do not publish runtime state or real-child references. Treat generated books and backups as personal data when you customize the fictional hero.

For a vulnerability, use GitHub's private security reporting if available rather than posting credentials, private images or exploit details in a public issue. Rotate any accidentally exposed key with its provider; deleting it from the latest commit does not erase Git history.
