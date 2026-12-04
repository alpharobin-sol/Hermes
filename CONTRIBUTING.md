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
3. Build both parts before you push:

   ```bash
   cd backend && npm run build
   cd frontend && npm run build
   ```

4. Open a pull request with the template filled in. CI builds both parts on every pull request.
5. Merge once CI is green and the change is checked.
6. Update AGENTS.md and the Docs page when what users see changes.

## Rules

- Never fake or mock data or success. A route shows only with a live rate. No hardcoded APY or TVL.
- Live rates come from the chain or the protocol. An aggregator only where no live source exists, named as the source.
- Never handle private keys or seed phrases. The API builds unsigned transactions only.
- Secrets stay on the server.
- A route takes deposits only after it passes [the integration gate](docs/INTEGRATIONS.md).
- Show where every number comes from.
- Plain words and short sentences. Never "audited", "risk-free", "guaranteed" or "safest", and never promise a return. Hermes "routes to" or "integrates with" a protocol, never "partnered with", until a deal is agreed.
