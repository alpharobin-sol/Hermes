# Medallion

A protocol's round mark, like the medallions on the Hermes banner: two letters of its name in Cinzel bold on `secondary`, ringed in `gilt`.

- 40px by default, `.sm` 36px in a route row.
- The consumer supplies two letters, from `routeMark` in `frontend/lib/route-copy.ts`: the capitals of a name made of parts (JPool JP, Jupiter Lend JL, Project 0 P0), otherwise its first two letters (Jito Ji, Bybit By). One letter made Jito, JPool and Jupiter look alike.
- Never a protocol's own logo: Hermes routes to protocols, it doesn't carry their marks.
- Decorative: mark it `aria-hidden`, since the route's name sits beside it.
