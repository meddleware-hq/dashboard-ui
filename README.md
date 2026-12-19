# @meddleware/dashboard-ui

The Meddleware dashboard, served at [`dash.meddleware.co.uk`](https://dash.meddleware.co.uk): a Vue 3 + Vite single-page app with the five
tools in one place and one wallet connection for all of them (the Walrus Storage, Sealed Storage, Access Gate and Token Issuance consoles as tabs
of one tool console, and the Treasury). Each tool comes from its own package, inside one shell with a network selector. It holds no financial logic: every number is read from the chain by the embedded tool.

- **Stack:** Vue 3, Vite, `@meddleware/design-tokens`, `@meddleware/ui`, `@meddleware/wallet-adapter`.
- **Image:** `quay.io/meddleware/dashboard-ui`, built on `quay.io/meddleware/static-server` (see `Dockerfile`).
- **Context for contributors and agents:** [CLAUDE.md](CLAUDE.md); the security review is `docs/audit/dashboard-ui-audit.md`.
- **Licence:** BSD Zero Clause ([0BSD](LICENSE)).

## Develop

```bash
npm ci
npm run dev          # Vite dev server
npm test             # unit tests (Vitest)
npm run test:e2e     # builds the e2e variant and runs the Playwright sweep (E2E_BROWSERS=all adds Firefox, WebKit and two mobile profiles)
npm run lint && npm run type-check
npm run build && npm run check:bundle && npm run check:csp
```

`npm run check:bundle` fails if a test hook reached the production bundle; `npm run check:csp` fails if the build has an inline script the image's Content-Security-Policy would refuse.

## Open standards

What this project speaks, what is planned and where you can extend it: [docs/INTEROP.md](docs/INTEROP.md).

## Contributing

How to run the checks and propose a change: [CONTRIBUTING.md](CONTRIBUTING.md).
