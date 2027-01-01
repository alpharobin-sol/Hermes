// The review flow on the fixtures page (app/(app)/app/review-fixtures), in Chromium and WebKit at 390 and 1440 wide.
// Each fixture is checked for its wallet approval count, the list's states in words, the note when a build changes the
// count with its rent and tip, the steps that confirmed with their Solscan links, and the token now in the wallet. Then
// for the page as a whole: nothing wider than the screen, nothing poking out of a frame, and no console errors. A
// screenshot of every fixture at each width goes to the review folder. Made-up data only: no wallet, no API, no chain.
//
//   node scripts/review-flow.test.mjs [--url http://localhost:3011] [--out ../review/review-flow]
//
// Needs the app running (npx next dev -p 3011). Uses playwright-core (or the absolute path in PLAYWRIGHT_CORE) with its
// browsers already installed; Hermes doesn't depend on it. The fixtures need no API: the app shell's own calls (the
// status banner, alert channels) are answered with a refusal, so an API that isn't running logs nothing.
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const require = createRequire(import.meta.url)
const FRONTEND = join(dirname(fileURLToPath(import.meta.url)), "..")
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}
const PLAYWRIGHT = process.env.PLAYWRIGHT_CORE ?? "playwright-core"
const BASE = arg("url", process.env.REVIEW_URL ?? "http://localhost:3011")
const OUT = resolve(arg("out", process.env.REVIEW_OUT ?? join(FRONTEND, "..", "review", "review-flow")))
const WIDTHS = [390, 1440]

const { chromium, webkit } = require(PLAYWRIGHT)
const BROWSERS = { chromium, webkit }

// What each fixture must show. `approvals`: the list's count, the build's once there is one. `terms`: the count in the
// route's terms, for the deposit dialog that doesn't list its one signature. `words`: each signature's state in words.
const FIXTURES = {
  "one-approval-deposit": { terms: "1" },
  "one-approval": { approvals: 1, labels: ["Withdraw and swap"], words: ["Waiting"] },
  "two-approvals": { approvals: 2, labels: ["Swap", "Deposit"], words: ["Waiting", "Waiting"] },
  "three-approvals": { approvals: 3, labels: ["Withdraw", "Swap", "Deposit"], words: ["Waiting", "Waiting", "Waiting"] },
  "changed-3-to-2": {
    approvals: 2,
    labels: ["Withdraw and swap", "Deposit"],
    words: ["Waiting", "Waiting"],
    change: {
      title: "Changed since the quote",
      count: "From 3 signatures to 2.",
      reason: "The withdrawal and the swap fit one transaction.",
      rent: "About 0.03 SOL at step 2, on a first Kamino deposit",
      tip: "0.0001 SOL",
    },
  },
  "changed-1-to-2": {
    approvals: 2,
    labels: ["Swap", "Deposit"],
    words: ["Waiting", "Waiting"],
    change: {
      title: "Changed since the quote",
      count: "From 1 signature to 2.",
      reason: "The swap and the deposit didn't fit one transaction, so each takes its own signature.",
      rent: "If any, shown before step 2",
      tip: "0.0001 SOL",
    },
  },
  "changed-2-to-1": {
    approvals: 1,
    labels: ["Swap and deposit"],
    words: ["Waiting"],
    change: {
      title: "Changed since the quote",
      count: "From 2 signatures to 1.",
      reason: "The swap and the deposit fit one transaction.",
      rent: "0.0124 SOL",
      tip: "0.0002 SOL",
    },
  },
  "declined-1-of-3": {
    approvals: 3,
    words: ["Declined", "Not started", "Not started"],
    notice: "You declined in your wallet. Nothing was sent.",
  },
  "declined-2-of-2": {
    approvals: 2,
    words: ["Confirmed", "Declined"],
    links: 1,
    stopped: {
      headline: "You declined step 2 of 2 in your wallet. Nothing from step 2 was sent.",
      done: ["Step 1, withdraw: confirmed."],
      wallet: "2.5 SOL",
      next: ["Try step 2 again.", "Or keep the SOL in your wallet."],
      buttons: ["Try step 2 again", "Keep it in my wallet"],
    },
  },
  "declined-2-of-3": {
    approvals: 3,
    words: ["Confirmed", "Declined", "Not started"],
    links: 1,
    stopped: {
      headline: "You declined step 2 of 3 in your wallet. Nothing from step 2 was sent.",
      done: ["Step 1, withdraw: confirmed."],
      wallet: "2.5 SOL",
      next: ["Try step 2 again.", "Or leave the SOL in your wallet and deposit it later from the app."],
      buttons: ["Try step 2 again", "Leave it in my wallet"],
    },
  },
  "declined-3-of-3": {
    approvals: 3,
    words: ["Confirmed", "Confirmed", "Declined"],
    links: 2,
    stopped: {
      headline: "You declined step 3 of 3 in your wallet. Nothing from step 3 was sent.",
      done: ["Step 1, withdraw: confirmed.", "Step 2, swap: confirmed."],
      wallet: "412.3711 USDC",
      next: ["Try step 3 again.", "Or leave the USDC in your wallet and deposit it later from the app."],
      buttons: ["Try step 3 again", "Leave it in my wallet"],
    },
  },
  "failed-2-of-2": {
    approvals: 2,
    words: ["Confirmed", "Failed"],
    links: 1,
    stopped: {
      headline: "Step 2 of 2 didn't go through.",
      reason: "Step 2 failed on-chain. Nothing was deposited.",
      done: ["Step 1, swap: confirmed."],
      wallet: "About 1,000.42 USDC",
      next: ["Try step 2 again.", "Or leave the USDC in your wallet and deposit it later from the app."],
      buttons: ["Try step 2 again", "Leave it in my wallet"],
    },
  },
  "stale-quote": { terms: "1", text: "Stale quote." },
  "failed-quote": { terms: "1", text: "Quote failed." },
}

// Everything a fixture shows that the checks read, in one pass in the page
function readFixture(section) {
  const text = (el) => (el?.innerText ?? "").replace(/\s+/g, " ").trim()
  const list = section.querySelector("[data-approvals]")
  const change = section.querySelector("[data-change-note]")
  const stopped = section.querySelector("[data-part-way]")
  const box = section.getBoundingClientRect()
  // Anything drawn outside the fixture's own column: a word or a row that pokes out
  const outside = [...section.querySelectorAll("*")]
    .filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1)
    })
    .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 3).join(".")}`)
  const terms = [...section.querySelectorAll("dt")].find((dt) => text(dt) === "Wallet approvals")
  return {
    text: text(section),
    // The label is set in capitals by CSS: its words as written
    madeUp: (section.querySelector("[data-made-up]")?.textContent ?? "").trim(),
    approvals: list ? Number(list.getAttribute("data-approvals")) : null,
    approvalsLine: text(list?.querySelector("p")),
    items: list
      ? [...list.querySelectorAll("li[data-step]")].map((li) => ({
          state: li.getAttribute("data-state"),
          label: text(li.querySelector("[data-label]")),
          word: text(li.querySelector("[data-word]")),
          text: text(li),
        }))
      : [],
    terms: terms ? text(terms.nextElementSibling) : null,
    change: change
      ? {
          text: text(change),
          rent: text(change.querySelector("[data-rent] dd")),
          tip: text(change.querySelector("[data-tip] dd")),
        }
      : null,
    stopped: stopped
      ? {
          text: text(stopped),
          done: [...stopped.querySelectorAll("[data-done] li")].map((li) => ({
            text: text(li),
            href: li.querySelector("a")?.getAttribute("href") ?? null,
          })),
          wallet: text(stopped.querySelector("[data-wallet]")),
        }
      : null,
    solscan: [...section.querySelectorAll("li[data-step] a")].map((a) => a.getAttribute("href")),
    buttons: [...section.querySelectorAll("button")].map(text),
    outside,
  }
}

function check(id, want, got) {
  const problems = []
  const expect = (ok, what) => ok || problems.push(what)
  expect(got.madeUp === "Made-up data", `no "Made-up data" label (got "${got.madeUp}")`)
  if (want.approvals !== undefined) {
    expect(got.approvals === want.approvals, `approvals ${got.approvals}, want ${want.approvals}`)
    expect(got.approvalsLine === `Wallet approvals ${want.approvals}`, `count line "${got.approvalsLine}"`)
    expect(got.items.length === want.approvals, `${got.items.length} signatures listed, want ${want.approvals}`)
  } else {
    expect(got.approvals === null, "a list of signatures where none was expected")
  }
  if (want.terms !== undefined) expect(got.terms === want.terms, `terms' wallet approvals "${got.terms}", want "${want.terms}"`)
  want.labels?.forEach((label, i) => expect(got.items[i]?.label === label, `signature ${i + 1} reads "${got.items[i]?.label}", want "${label}"`))
  want.words?.forEach((word, i) => expect(got.items[i]?.word === word, `signature ${i + 1} is "${got.items[i]?.word}", want "${word}"`))
  if (want.change) {
    expect(got.change !== null, "no change note")
    if (got.change) {
      for (const part of [want.change.title, want.change.count, want.change.reason]) expect(got.change.text.includes(part), `change note lacks "${part}"`)
      expect(got.change.rent === want.change.rent, `rent "${got.change.rent}", want "${want.change.rent}"`)
      expect(got.change.tip === want.change.tip, `tip "${got.change.tip}", want "${want.change.tip}"`)
      expect(got.change.text.includes("Nothing is signed yet."), "change note doesn't say nothing is signed yet")
    }
  } else {
    expect(got.change === null, "a change note where none was expected")
  }
  if (want.stopped) {
    const s = want.stopped
    expect(got.stopped !== null, "no part-way panel")
    if (got.stopped) {
      expect(got.stopped.text.includes(s.headline), `headline missing: "${s.headline}"`)
      if (s.reason) expect(got.stopped.text.includes(s.reason), `reason missing: "${s.reason}"`)
      expect(got.stopped.done.length === s.done.length, `${got.stopped.done.length} completed steps, want ${s.done.length}`)
      s.done.forEach((line, i) => {
        expect(got.stopped.done[i]?.text.startsWith(line), `completed step ${i + 1} "${got.stopped.done[i]?.text}", want "${line}"`)
        expect(/^https:\/\/solscan\.io\/tx\//.test(got.stopped.done[i]?.href ?? ""), `completed step ${i + 1} has no Solscan link`)
      })
      expect(got.stopped.wallet === s.wallet, `wallet line "${got.stopped.wallet}", want "${s.wallet}"`)
      for (const part of s.next) expect(got.stopped.text.includes(part), `next step missing: "${part}"`)
      expect(got.stopped.text.includes("Nothing happens until you choose."), "doesn't say nothing happens until they choose")
      expect(!/\blost\b|automatic/i.test(got.stopped.text), "says funds are lost or that a retry is automatic")
      for (const button of s.buttons) expect(got.buttons.includes(button), `no "${button}" button`)
    }
  } else {
    expect(got.stopped === null, "a part-way panel where none was expected")
  }
  if (want.links !== undefined) {
    expect(got.solscan.length === want.links, `${got.solscan.length} Solscan links in the list, want ${want.links}`)
    expect(got.solscan.every((href) => /^https:\/\/solscan\.io\/tx\//.test(href)), "a list link that isn't Solscan")
  }
  if (want.notice) expect(got.text.includes(want.notice), `notice missing: "${want.notice}"`)
  if (want.text) expect(got.text.includes(want.text), `text missing: "${want.text}"`)
  expect(!/—/.test(got.text), "an em dash in the copy")
  expect(got.outside.length === 0, `pokes out of its frame: ${got.outside.slice(0, 4).join(", ")}`)
  return problems
}

async function run() {
  mkdirSync(OUT, { recursive: true })
  const results = [] // { fixture, browser, width, problems }
  const pageProblems = [] // { browser, width, problem }
  const apiCalls = [] // the app shell's API calls, answered with a refusal
  for (const [name, type] of Object.entries(BROWSERS)) {
    const browser = await type.launch()
    for (const width of WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, locale: "en-US", colorScheme: "light" })
      const page = await context.newPage()
      const stubbed = new Set()
      await page.route(/\/api-proxy\/|\/\/localhost:3000\//, (route) => {
        stubbed.add(new URL(route.request().url()).pathname)
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: false, error: "No API in the fixtures test" }) })
      })
      const errors = []
      page.on("console", (msg) => {
        // WebKit doesn't know the viewport's interactive-widget key and says so; it ignores it, and nothing breaks
        if (msg.type() === "error" && !msg.text().includes('"interactive-widget" not recognized')) errors.push(msg.text())
      })
      page.on("pageerror", (err) => errors.push(err.message))
      const response = await page.goto(`${BASE}/app/review-fixtures`, { waitUntil: "networkidle", timeout: 120_000 })
      if (!response?.ok()) pageProblems.push({ browser: name, width, problem: `page answered ${response?.status()}` })
      await page.waitForSelector("[data-fixture]")
      // Let fonts and images settle before measuring
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(500)

      const overflow = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }))
      if (overflow.scroll > overflow.view) pageProblems.push({ browser: name, width, problem: `page scrolls sideways: ${overflow.scroll} > ${overflow.view}` })

      // The screenshots show the fixtures alone: the app's sticky header, the cookie notice and Next's dev badge sit
      // over them as the page scrolls, so they are hidden once the page itself has been measured
      await page.evaluate(() => {
        for (const el of document.querySelectorAll("body *")) {
          if (el.closest("[data-fixture]")) continue
          const position = getComputedStyle(el).position
          if (position === "fixed" || position === "sticky") el.style.visibility = "hidden"
        }
        document.querySelectorAll("nextjs-portal").forEach((el) => (el.style.display = "none"))
      })

      const present = await page.$$eval("[data-fixture]", (els) => els.map((el) => el.getAttribute("data-fixture")))
      for (const id of Object.keys(FIXTURES)) {
        if (!present.includes(id)) results.push({ fixture: id, browser: name, width, problems: ["not on the page"] })
      }
      for (const id of present) {
        const want = FIXTURES[id]
        const section = page.locator(`[data-fixture="${id}"]`)
        const got = await section.evaluate(readFixture)
        const problems = want ? check(id, want, got) : ["a fixture the test doesn't know"]
        await section.screenshot({ path: join(OUT, `${id}-${name}-${width}.png`) })
        results.push({ fixture: id, browser: name, width, problems })
      }
      if (errors.length) pageProblems.push({ browser: name, width, problem: `console errors: ${errors.slice(0, 3).join(" | ")}` })
      if (stubbed.size) apiCalls.push(...stubbed)
      await context.close()
    }
    await browser.close()
  }

  const ids = [...new Set(results.map((r) => r.fixture))]
  const cell = (id, browser, width) => {
    const r = results.find((x) => x.fixture === id && x.browser === browser && x.width === width)
    return !r ? "-" : r.problems.length ? "FAIL" : "pass"
  }
  const columns = Object.keys(BROWSERS).flatMap((b) => WIDTHS.map((w) => [b, w]))
  console.log(["fixture".padEnd(22), ...columns.map(([b, w]) => `${b} ${w}`.padEnd(15))].join(""))
  for (const id of ids) console.log([id.padEnd(22), ...columns.map(([b, w]) => cell(id, b, w).padEnd(15))].join(""))
  const failed = results.filter((r) => r.problems.length)
  for (const r of failed) console.error(`\n${r.fixture} (${r.browser} ${r.width}):\n  ${r.problems.join("\n  ")}`)
  for (const p of pageProblems) console.error(`\nPage (${p.browser} ${p.width}): ${p.problem}`)
  console.log(`\nScreenshots: ${OUT}`)
  if (apiCalls.length) console.log(`App shell API calls answered with a refusal: ${[...new Set(apiCalls)].join(", ")}`)
  if (failed.length || pageProblems.length) {
    console.error(`\n${failed.length} fixture run(s) and ${pageProblems.length} page check(s) failed.`)
    process.exit(1)
  }
  console.log(`Review flow: ${results.length} fixture runs passed in ${Object.keys(BROWSERS).join(" and ")} at ${WIDTHS.join(" and ")} wide, no overflow, no console errors.`)
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
