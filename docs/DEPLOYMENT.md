# Deployment

The verified entry point for this release is the local home-server launcher described in [Getting started](GETTING-STARTED.md). It runs a local Workers-compatible app and a separate authenticated Node preparation process. Keep both alive, keep the computer awake, and preserve `.wrangler/local-state` across source updates.

The listener defaults to loopback. Phone use requires a trusted private network or a separately configured authenticated gateway. No family network settings or machine-specific launch agents are included. Never expose the preparation port to the network.

## Cloud deployments

The source retains Cloudflare-compatible API routes and a browser-managed generation path. A standalone Worker does **not** run the Node filesystem preparation service or supply its persistent home-server library. Reproducing those features in a hosted service requires a different durable job/storage architecture.

Do not upload this directory as a production Worker and assume the complete local workflow is present. Configure your own database, secrets, bindings and access control; test the target environment. The placeholder database identifier and `.openai/hosting.json` contain no production project identity. The public release does not deploy or update a hosted demo.

## Upgrade checklist

Stop the app; back up local state; pull source updates; run `npm ci`, `npm test`, then `npm start`. The launcher applies migrations. Never replace runtime state with repository files, and keep credentials outside Git.
