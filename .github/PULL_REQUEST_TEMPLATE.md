## What changed

<!-- One or two lines on what this pull request does. -->

## Why

<!-- The problem it solves, or the owner's call it carries out. -->

## How it was checked

<!-- Builds, the browser at phone and desktop width, simulated transactions, live rates. -->

## Checklist

- [ ] `npm run build` passes in `backend` and `frontend`, and `npm run check:type` in `frontend`
- [ ] Checked on phones, tablets and computers in Night and Aurora (`npm run check:screens`) when a page changed
- [ ] No mock data, no hardcoded APY or TVL, every number names its source
- [ ] No keys or secrets in the code, and nothing new in a `NEXT_PUBLIC_` variable that should stay private
- [ ] A new or changed route passed [the integration gate](../docs/INTEGRATIONS.md)
- [ ] A new setting is in its `.env.example`
- [ ] AGENTS.md, the Docs page and the README match what users now see
