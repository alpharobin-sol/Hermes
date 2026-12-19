import { C, Callout, DocTitle, List, Section, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("claim-links")

export default function ClaimLinksDocs() {
  return (
    <>
      <DocTitle slug="claim-links">
        <p>
          Send a position, or SOL, USDC or JupUSD from your wallet, to anyone with a link. They open it, connect a wallet
          and claim it, and a position keeps earning in its route. You can make them answer a question first.
        </p>
      </DocTitle>

      <Section slug="claim-links" id="how">
        <p>
          In Portfolio, Gift sits beside Withdraw on each staking token and Jupiter Lend position, and beside the SOL, USDC
          and JupUSD in your wallet. Pick how much, sign once, and Hermes gives you a link to send. SOL waits in the link
          as wrapped SOL and arrives as plain SOL, and a gift of SOL keeps back what your wallet needs for the fee and the
          link&apos;s account.
        </p>
        <p>
          Your browser makes a new wallet just for that link. Your one transaction moves the tokens into it and opens its token account, whose rent comes back to you when the
          link is claimed or taken back. The link carries that wallet&apos;s key after the <C>#</C>. Browsers
          never send that part of an address to any server, so Hermes never sees the key: only the link wallet&apos;s
          public address.
        </p>
      </Section>

      <Section slug="claim-links" id="claiming">
        <p>
          The person you send it to opens the link, sees what it holds and what it earns today, connects their wallet and
          taps Claim. Their wallet approves the claim and pays its network fee, a tiny amount of SOL, plus their own token account
          if they don&apos;t have one yet. The link signs for its tokens, and they land in their wallet.
        </p>
        <p>
          Turn on Sponsor gas when you make a link and you pay the claim instead: the gift also puts about 0.0008 SOL in
          the link, enough for the claim&apos;s network fee and the claimer&apos;s token account. The person claiming then
          needs no SOL at all, and their wallet has nothing to approve. Whatever the claim doesn&apos;t use comes back to
          you.
        </p>
        <p>A link can be claimed once. After that it shows that it was claimed.</p>
      </Section>

      <Section slug="claim-links" id="question">
        <p>
          Write a question and its answer when you make a link. The person who opens
          the link sees only the question. The link&apos;s key is encrypted with the answer, so the gift opens only once they
          answer right.
        </p>
        <List>
          <li>Case, spaces and punctuation don&apos;t count.</li>
          <li>A number counts to two figures, so 1.5k, 1,500 and $1,540 all match.</li>
          <li>
            It&apos;s a game for the person you send it to, not a lock: anyone who has the link can keep guessing. Send it
            only to the person it&apos;s for.
          </li>
        </List>
      </Section>

      <Section slug="claim-links" id="safe">
        <Callout tone="warning">
          <p>
            Anyone with the link can claim it. Send it only to the person it&apos;s for, in a private message, and never
            post it in public.
          </p>
        </Callout>
        <List>
          <li>
            The links you make are kept in the browser you made them in, so you can copy one again or take it back from
            Portfolio while nobody has claimed it. Taking it back is the same claim, into your wallet.
          </li>
          <li>
            Clearing that browser&apos;s data deletes its list. A link nobody has then can never be claimed, so copy each
            one somewhere safe or take it back first.
          </li>
        </List>
      </Section>

      <Section slug="claim-links" id="good-to-know">
        <List>
          <li>
            The link holds no wallet address, yours or anyone&apos;s: only the code after the <C>#</C>, and its preview
            names no amount and no sender.
          </li>
          <li>While in beta, one link holds at most $250.</li>
          <li>
            You can gift SOL, USDC, JupUSD, staking tokens and Jupiter Lend positions: tokens a wallet holds. A Kamino,
            Project 0 or vault position sits in your own protocol account and can&apos;t move.
          </li>
          <li>Hermes charges no fee. You pay the gift&apos;s network fee, and whoever claims pays the claim&apos;s, unless you sponsor it.</li>
          <li>
            Both transactions are public on Solana, like any other: the gift shows your wallet sending to the link wallet,
            and the claim shows the link wallet sending to theirs. Hermes records them like every transaction it builds.
          </li>
        </List>
      </Section>
    </>
  )
}
