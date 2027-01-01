# Contributing

Hermes's code is all rights reserved ([LICENSE](LICENSE)). The team writes the code. Bug reports and route requests are welcome from anyone through [issues](../../issues/new/choose).

## Reporting

- **A bug:** use the bug report form. Add the page, your browser and wallet, and the transaction link if one was sent. Never share a seed phrase or private key: no one from Hermes will ask for one.
- **A route:** use the route request form. Each route goes through [the integration gate](docs/INTEGRATIONS.md) before it takes deposits.
- **A security issue:** don't open an issue. See [SECURITY.md](SECURITY.md#reporting-a-vulnerability).
- **A question:** ask in the [Telegram group](https://t.me/+I2pSaIdIykgwMDQ0) or read the [Docs](https://www.hermesagg.xyz/docs).

## How the team works

1. Read [AGENTS.md](AGENTS.md) first. It holds what is live, every decision and the rules.
2. Branch from `main`. One change per branch.
3. Check your change before you push:

   ```bash
   cd backend && npm run build && npm test
   cd frontend && npm run check:type && npm run check:shape && npm run check:tokens && npm run build
   cd frontend && npm run check:screens -- <site> <paths>   # every page the change touches
   cd mobile && npx tsc --noEmit && npx expo lint           # when the Android app changes
   ```

4. Open a pull request with the template filled in. CI runs the secret scan and builds the API, the site and the Android app on every pull request, and labels it by the parts it changes.
5. Squash-merge once CI is green and the change is checked.
6. Update AGENTS.md, the Docs page and the README's Built from 1 December list when what users see changes. A new setting goes in its `.env.example`.

## Where things live

| Folder | What | Runs on |
| --- | --- | --- |
| `backend/` | The API (Express, TypeScript) | Render |
| `frontend/` | The website, the app, Docs and the admin (Next.js) | Vercel |
| `mobile/` | Hermes for Android (Expo) | Solana dApp Store |
| `design-system/` | The brand book and tokens | |
| `docs/` | Team notes ([index](docs/README.md)) | |
| `.github/` | CI, Dependabot, labels, templates | GitHub |

## Keys and secrets

- Keys live only in Render's and Vercel's settings, never in the code. Each `.env.example` lists every setting with an empty value or a public default.
- `.env` files are ignored by git. Never commit one, a keypair or a keystore.
- CI runs [gitleaks](https://github.com/gitleaks/gitleaks) with [`.gitleaks.toml`](.gitleaks.toml) on every pull request and fails on anything that looks like a key. To run it yourself: `gitleaks git . --config .gitleaks.toml`.
- If a key reaches a commit, treat it as public: revoke it at its provider first, then remove it from the code.

## Rules

- Never fake or mock data or success. A route shows only with a live rate. No hardcoded APY or TVL.
- Live rates come from the chain or the protocol. An aggregator only where no live source exists, named as the source.
- Never handle private keys or seed phrases. The API builds unsigned transactions only.
- Secrets stay on the server.
- A route takes deposits only after it passes [the integration gate](docs/INTEGRATIONS.md).
- Show where every number comes from.
- Plain words and short sentences. Never "audited", "risk-free", "guaranteed" or "safest", and never promise a return. Hermes "routes to" or "integrates with" a protocol, never "partnered with", until a deal is agreed.
