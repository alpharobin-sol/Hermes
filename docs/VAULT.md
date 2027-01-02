# The Hermes vault

The Hermes vault is Hermes's own Solana program (owner's decisions, 23 and 25 Oct 2026). You opt in by depositing USDC. The vault lends it through protocols Hermes has checked, moves it when rates or risk change, and pays it back when you withdraw. Routed deposits stay as they are: your wallet signs, and the money goes straight to the protocol.

It is not live. It holds no funds and is not deployed. Real funds wait on an outside security review, caps, and the owner's deploy (Before real funds, below).

Code: [`vault/`](../vault). An Anchor 1.2 program, `hermes-vault`, with tests on LiteSVM.

## What it does

- One vault per asset. The first is USDC.
- You deposit USDC and get vault shares, an SPL token in your wallet. Shares grow in value as the vault earns.
- You withdraw by burning shares. You get your part of everything the vault holds, at today's value.
- A fee on each withdrawal, at most 0.5% (The withdrawal fee, below). The vault takes nothing on deposits or earnings.
- Withdrawals never stop. No role can pause them. They wait only when the money is lent out and the protocol has none free, the same as lending there yourself.

## Where it can lend

Up to four strategies at once, each with its own cap.

- Kamino Lend, built in. The vault deposits into a Kamino reserve and holds its collateral token in an account it owns. Its value is read from the reserve on chain.
- Any other protocol, through an adapter. An adapter is a small program that speaks the vault's standard (Adapter standard, below). This is how the vault can lend anywhere: Jupiter Lend, Project 0, a stablecoin vault, or whatever passes Hermes's checks later.

A new strategy goes in only through an admin proposal that waits out the timelock (Roles, below). So does a higher cap.

## Roles

| Role | Who | Can | Can't |
| --- | --- | --- | --- |
| Admin | A multisig | Propose changes: a new strategy, a higher cap, new roles, the timelock, a write-off, the withdrawal fee and its wallet. Each proposal also carries a post-quantum signature and waits at least a day. Unpause deposits, enable a strategy, accept a loss, remove an empty strategy | Move funds. Skip the timelock. Stop withdrawals |
| Allocator | A Hermes key | Move funds from idle into an enabled strategy within its cap, and back | Take funds out of the vault. Add a strategy. Raise a cap |
| Guardian | A Hermes key | Pause deposits, lower caps, disable a strategy, pull funds back to idle, cancel a pending proposal | Add risk. Raise anything. Stop withdrawals |

A new admin takes over only once it accepts. The program's upgrade authority creates the vault, so nobody else can start one with Hermes's program under a different admin.

## How the value is worked out

The vault's value is its idle USDC plus each strategy at its live value, read in the same transaction.

- Idle is the vault's own count, not the token account's balance. Tokens sent to the vault without a deposit aren't counted, so nobody can move the share price by donating.
- A Kamino strategy is its collateral at the reserve's exchange rate. The reserve must be refreshed in the same slot.
- An adapter strategy is the value in its position account. The adapter must update it in the same slot.
- Shares and value each carry one virtual unit of the asset, so the first deposit can't be used to round later ones down.

Two bounds protect holders from a bad reading.

- Withdrawals are priced at the live value or at the most the vault could have earned since the last deposit or withdrawal (100% a year, plus two base units per strategy), whichever is lower. A value that jumps, by a bug or a manipulated reserve, can't pay a withdrawal more than its share.
- Deposits are priced at the live value, so a jump can only cost the depositor. If the value fell more than 1% since the last reading, deposits stop until the admin accepts the loss. Accepting can only lower the recorded value.

## The withdrawal fee

Owner's call, 2 Jan 2027: a fee on each withdrawal. Deposits and earnings pay nothing.

- The rate is in basis points, from 0 to 50 (0.5%). The program refuses more, so a higher rate needs a new program. It starts at 0.
- Only an admin proposal sets the rate and the fee wallet (`WithdrawalFee`), with its post-quantum signature. It waits out the timelock, so you see a new rate at least a day before it applies and can withdraw at the old one. The guardian can cancel it.
- The fee is worked out on what your shares are worth and rounded down. Your minimum (`min_assets`) counts what you receive, the fee taken off.
- The fee stays in the vault's idle account as fees owed. It belongs to no share, so it never moves the share price for anyone who stays or deposits next.
- `collect_fees` sends the fees owed to the fee wallet's USDC account. Anyone can call it. A withdrawal never touches that account, so a fee account that is closed or frozen (USDC's issuer can freeze any account) stops collecting, never a withdrawal.
- Each withdrawal's event carries what you received and the fee, and each collection its amount.

## When a strategy breaks

Every deposit and withdrawal reads every strategy. If a protocol stops answering, the vault can't read its value, and withdrawals would stop with it. The admin can write it off:

1. The admin proposes `WriteOff` for the strategy. The guardian can cancel it. It waits out the timelock.
2. Once executed, the strategy counts at nothing and takes no new funds. Withdrawals go on at the value left.
3. Deposits stop, since the value fell, until the admin accepts the lower value.
4. If the protocol comes back, the allocator or guardian pulls its funds back to idle. What comes back raises the value for everyone holding shares then.
5. Once empty, the admin removes it and the slot is free.

A write-off can never enable the strategy again.

## Adapter standard

An adapter is trusted code: it holds what the vault sends it. Each one goes through `docs/INTEGRATIONS.md`, an outside review, and a timelocked proposal, and its upgrade authority must sit with the vault's admin multisig or be removed.

What the vault expects:

- A position account the adapter owns. Its first 8 bytes are `sha256("account:AdapterPosition")[..8]`, then the vault (32 bytes), the asset mint (32), the value in the asset's base units (u64) and the slot it was last updated (u64). 88 bytes at least. The vault reads `value` only when `slot` is the current slot.
- An inbox: a token account for the asset that the vault doesn't own. The vault transfers a deposit there first, then calls the adapter.
- Three instructions, with Anchor's discriminators:
  - `hermes_refresh`: updates the position's value and slot. Anyone may call it. Clients put it before any vault instruction that reads the value.
  - `hermes_deposit(amount)`: puts what arrived in the inbox to work.
  - `hermes_withdraw(amount)`: sends `amount` of the asset to the vault's idle account. The vault measures what arrived and refuses less.
- Accounts on each call: the adapter authority (signer), the position (writable), the inbox (writable), the vault's idle account (writable), the token program, then any accounts the adapter needs, in the order the client passed them.
- The signer is a PDA of the vault program, `["adapter", vault, strategy index]`, never the vault itself. An adapter checks it. The vault passes no other account as a signer.

[`vault/tests/mock-adapter`](../vault/tests/mock-adapter) is a working adapter for tests. It is never deployed.

## Post-quantum

Solana's signatures are Ed25519. A large enough quantum computer could forge them. No Solana program can be fully safe from that today: your wallet, the multisig and the upgrade authority all sign with Ed25519. What the vault does:

- Every admin proposal and every rotation of the post-quantum key carries a one-time Winternitz signature (WOTS, a hash-based signature, the idea behind SPHINCS+ and XMSS). The program checks it with SHA-256 alone. Someone who could forge every Ed25519 key still couldn't add a strategy or take over a role.
- The key changes with every use. Each signature names the next key's hash, so no key signs twice. The sequence number and the vault's address are part of every signed message, so a signature can't be replayed, here or on another vault.
- Parameters: 24-byte hashes (192 bits, about 96 bits against a quantum search), base 256, 26 chains, a 624-byte signature. The signer adds a salt until the check costs 2,000 hashes or fewer.
- Cost: a proposal takes about 256,000 compute units. Clients set a limit of about 400,000.
- Roles are keys the admin can replace, so the multisig and Hermes's keys can move to new schemes as Solana adds them.

The guardian and allocator sign with Ed25519 only. The guardian can only reduce risk. The allocator can only move funds between the vault and strategies the admin added.

## Threat model

| Threat | What stops it |
| --- | --- |
| A stolen allocator key | It can only move funds into enabled strategies within their caps. The guardian pulls them back and disables |
| A stolen guardian key | It can only pause deposits, lower caps and cancel. The admin undoes it |
| A stolen admin multisig | Every change also needs the post-quantum signature and waits at least a day. The guardian can cancel it meanwhile |
| A quantum attacker | The post-quantum signature on every admin change. Wallets, the multisig and the upgrade authority stay exposed, as everywhere on Solana |
| A raised fee | The program caps it at 0.5%. A new rate waits at least a day, so holders can leave at the old one |
| A frozen or closed fee account | Withdrawals don't touch it. Only collecting waits |
| A donation to move the price | Idle is counted by the vault, not by the token account |
| Rounding down the next depositor | One virtual unit on both sides of the price |
| A stale or manipulated reserve | Values must be from this slot. Withdrawals are capped at the most the vault could have earned |
| A loss in a strategy | Deposits stop once value falls 1%. Withdrawals go on at the lower value |
| A protocol that stops answering | The timelocked write-off |
| A bad adapter | Reviewed before it goes in, added by proposal, capped, signed for by its own PDA. It can still lose what it holds, up to its cap |
| Wrong accounts passed | Each account is checked against the strategy, the reserve and the vault |
| A program upgrade | The upgrade authority sits with the admin multisig behind its own timelock. A verified build ties the deployed program to this code |

## Measured

On LiteSVM, with Kamino Lend's mainnet program and its main-market USDC reserve.

| | Compute units |
| --- | --- |
| Allocate into Kamino | 54,907 |
| Withdraw, redeeming from Kamino | 49,864 |
| Allocate into an adapter | 25,084 |
| Withdraw, pulling from an adapter | 38,195 |
| Admin proposal with its post-quantum signature | 256,159 |

The program is 492 KB.

## Build and test

From `vault/`, with Agave 4 and Anchor 1.2.2:

```sh
anchor build
./scripts/fixtures.sh          # optional: Kamino Lend and its USDC reserve from mainnet, into tests/fixtures
cargo test -p hermes-vault --lib
cargo test -p vault-tests
```

The Kamino tests skip when the fixtures are missing. `tests/fixtures` is not committed: Kamino Lend has its own license, so the copy stays on your machine.

## Before real funds

- An outside security review of the program and of every adapter.
- Caps: a low deposit cap and per-strategy caps to start, raised by proposal.
- The owner picks the withdrawal fee's rate and the fee wallet, set by proposal before deposits open.
- The owner creates the program keypair and the admin multisig, and holds the post-quantum seed offline.
- A signing tool for the admin: it signs each proposal with the post-quantum seed and hands the multisig the transaction.
- A verified build, so anyone can check the deployed program against this code.
- The site, the Android app, Docs and the Terms explain the vault before it opens: that Hermes holds the funds, what it lends to, and that withdrawals can wait when a protocol's money is lent out.
