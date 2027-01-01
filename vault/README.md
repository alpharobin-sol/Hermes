# Hermes vault

Hermes's own USDC vault program: deposit USDC for shares, and the vault lends it through checked protocols. Not deployed.

The spec, roles, adapter standard, post-quantum design and threat model: [docs/VAULT.md](../docs/VAULT.md).

| Path | What |
| --- | --- |
| `programs/hermes-vault` | The program |
| `tests/mock-adapter` | An adapter for tests, never deployed |
| `tests/integration` | LiteSVM tests |
| `scripts/fixtures.sh` | Fetches Kamino Lend's program and its USDC reserve from mainnet for the Kamino tests |

```sh
anchor build
./scripts/fixtures.sh
cargo test -p hermes-vault --lib
cargo test -p vault-tests
```

Keypairs are never committed (`*-keypair.json` is ignored).
