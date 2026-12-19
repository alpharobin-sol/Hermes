import { C, Callout, DocTitle, List, Section, docMetadata } from "@/components/docs/docs-ui"

export const metadata = docMetadata("claim-links")

export default function ClaimLinksDocs() {
  return (
    <>
      <DocTitle slug="claim-links">
        <p>
          Send a position to anyone with a link. They open it, connect a wallet and claim it, with no SOL needed, and it
          keeps earning in its route.
        </p>
      </DocTitle>

      <Section slug="claim-links" id="how">
        <p>
          In Portfolio, Gift sits beside Withdraw on each staking token and Jupiter Lend position. Pick how much, sign once,
          and Hermes gives you a link to send.
        </p>
        <p>
          Your browser makes a new wallet just for that link. Your one transaction moves the tokens into it, with a little
          SOL (about 0.001) to pay for the claim. The link carries that wallet&apos;s key after the <C>#</C>. Browsers
          never send that part of an address to any server, so Hermes never sees the key: only the link wallet&apos;s
          public address.
        </p>
      </Section>

      <Section slug="claim-links" id="claiming">
        <p>
          The person you send it to opens the link, sees what it holds and what it earns today, connects their wallet and
          taps Claim. The claim is signed by the link itself and pays its own fee, so their wallet signs nothing and needs
          no SOL. The tokens land in their wallet, and any SOL left in the link goes with them.
        </p>
        <p>A link can be claimed once. After that it shows that it was claimed.</p>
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
          <li>Only staking tokens and Jupiter Lend positions can be gifted: they are tokens a wallet holds.</li>
          <li>Hermes charges no fee. The sender pays the network fee and the SOL the claim needs.</li>
          <li>
            Both transactions are public on Solana, like any other: the gift shows your wallet sending to the link wallet,
            and the claim shows the link wallet sending to theirs. Hermes records them like every transaction it builds.
          </li>
        </List>
      </Section>
    </>
  )
}
