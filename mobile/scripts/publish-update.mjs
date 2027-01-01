#!/usr/bin/env node
// Publishes an over-the-air update of Hermes for Android: the app's JavaScript and assets as they are in this checkout,
// for the APK whose version matches app.json's. Run from mobile/, on a checkout of main:
//
//   node scripts/publish-update.mjs --dry-run   # build it and show what would go out, change nothing
//   node scripts/publish-update.mjs             # upload the files, then write the manifest
//   node scripts/publish-update.mjs --rollback  # phones on an update go back to their APK's own code
//   node scripts/publish-update.mjs --stage <dir> # the files and manifest.json in <dir>, for a test server
//                                                 # (HERMES_UPDATE_FILES_URL sets where the manifest says they are)
//
// The files go to a GitHub release of their own in alpharobin-sol/hermes-android (hermes-android-updates-<version>, a pre-release), named by their
// SHA-256. The manifest that says what runs goes in frontend/lib/android-updates.json, and reaches phones only once
// that change is merged through a PR and the site deploys: https://www.hermesagg.xyz/android/updates.
//
// An update must not need native code the APK lacks, or the app would fail to start. So the script compares this
// checkout's native fingerprint (expo-updates fingerprint:generate: app.json, plugins and native packages, not the
// JavaScript) with the one recorded when the APK was built (store/runtimes.json), and refuses when they differ: that
// change needs a new APK with a higher version. Needs Node 20+, the GitHub CLI (gh) signed in with write access, curl.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const MOBILE = join(dirname(fileURLToPath(import.meta.url)), '..')
const UPDATES_JSON = join(MOBILE, '..', 'frontend', 'lib', 'android-updates.json')
const RUNTIMES_JSON = join(MOBILE, 'store', 'runtimes.json')
// The APKs and update files live in their own repository (moved 30 Dec 2026 to 1 Jan 2027), so this one holds code only
const REPO = process.env.HERMES_REPO || 'alpharobin-sol/hermes-android'
const CLI = join(MOBILE, 'node_modules', 'expo-updates', 'bin', 'cli')

const args = new Set(process.argv.slice(2))
const dryRun = args.has('--dry-run')
const stageAt = process.argv.indexOf('--stage')
const stage = stageAt > 0 ? process.argv[stageAt + 1] : null
if (stageAt > 0 && !stage) {
  console.error('--stage needs a folder')
  process.exit(1)
}
const rollback = args.has('--rollback')

const CONTENT_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  otf: 'font/otf',
  json: 'application/json',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
}

const run = (cmd, list, opts = {}) =>
  execFileSync(cmd, list, { cwd: MOBILE, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts })
const json = (cmd, list) => JSON.parse(run(cmd, list, { stdio: ['ignore', 'pipe', 'ignore'] }))
const fail = (message) => {
  console.error(`\n${message}\n`)
  process.exit(1)
}
const sha256 = (bytes) => createHash('sha256').update(bytes).digest()
const base64url = (buffer) => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const uuidFrom = (hex) =>
  `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`

function readUpdates() {
  return JSON.parse(readFileSync(UPDATES_JSON, 'utf8'))
}

function writeUpdates(next) {
  const sorted = Object.fromEntries(
    Object.keys(next)
      .sort()
      .map((key) => [key, next[key]]),
  )
  writeFileSync(UPDATES_JSON, `${JSON.stringify(sorted, null, 2)}\n`)
}

// 1. Which APK this update is for, and whether its native code matches this checkout
const runtime = json('node', [CLI, 'runtimeversion:resolve', '--platform', 'android']).runtimeVersion
if (!runtime) fail('Could not resolve the runtime version from app.json.')
const runtimes = JSON.parse(readFileSync(RUNTIMES_JSON, 'utf8'))
const built = runtimes[runtime]
if (!built) {
  fail(
    `No APK is recorded for version ${runtime} in store/runtimes.json. Build the APK first, then record its fingerprint.`,
  )
}

if (rollback) {
  const updates = readUpdates()
  updates[runtime] = { rollBackToEmbedded: new Date().toISOString() }
  if (dryRun) console.log(JSON.stringify(updates[runtime], null, 2))
  else {
    writeUpdates(updates)
    console.log(`Rollback written for ${runtime} in frontend/lib/android-updates.json. Merge it through a PR.`)
  }
  process.exit(0)
}

const fingerprint = json('node', [CLI, 'fingerprint:generate', '--platform', 'android']).hash
if (fingerprint !== built.fingerprint) {
  fail(
    `This checkout's native code differs from the ${runtime} APK (fingerprint ${fingerprint}, the APK's ${built.fingerprint}).\n` +
      'An update would need native code that phones lack. Raise the version and build a new APK instead.',
  )
}

// 2. Build the JavaScript and assets the way the APK embeds them
const out = mkdtempSync(join(tmpdir(), 'hermes-update-'))
console.log(`Exporting the Android bundle for ${runtime}...`)
run('npx', ['expo', 'export', '--platform', 'android', '--output-dir', out], { stdio: 'inherit' })
const metadata = JSON.parse(readFileSync(join(out, 'metadata.json'), 'utf8'))
const files = metadata.fileMetadata?.android
if (!files?.bundle) fail('The export has no Android bundle.')

const tag = `hermes-android-updates-${runtime}`
const base = (process.env.HERMES_UPDATE_FILES_URL || `https://github.com/${REPO}/releases/download/${tag}`).replace(
  /\/$/,
  '',
)

function describe(path, ext, launch) {
  const bytes = readFileSync(join(out, path))
  const digest = sha256(bytes)
  const name = `${digest.toString('hex')}.${ext}`
  return {
    path: join(out, path),
    name,
    asset: {
      hash: base64url(digest),
      key: createHash('md5').update(bytes).digest('hex'),
      contentType: launch ? 'application/javascript' : CONTENT_TYPES[ext] || 'application/octet-stream',
      fileExtension: launch ? '.bundle' : `.${ext}`,
      url: `${base}/${name}`,
    },
  }
}

const launch = describe(files.bundle, 'hbc', true)
const assets = files.assets.map((entry) => describe(entry.path, entry.ext, false))
const all = [launch, ...assets]

// The same files for the same version give the same id, so publishing twice changes nothing on a phone
const idHex = sha256(Buffer.from(JSON.stringify([runtime, ...all.map((file) => file.asset.hash)]))).toString('hex')
const commit = run('git', ['rev-parse', 'HEAD']).trim()
const expoClient = json('npx', ['expo', 'config', '--json', '--type', 'public'])
const manifest = {
  id: uuidFrom(idHex),
  createdAt: new Date().toISOString(),
  runtimeVersion: runtime,
  launchAsset: launch.asset,
  assets: assets.map((file) => file.asset),
  metadata: { commit },
  extra: { expoClient },
}

const size = all.reduce((sum, file) => sum + readFileSync(file.path).length, 0)
console.log(
  `\nUpdate ${manifest.id} for ${runtime}: the bundle and ${assets.length} assets, ${(size / 1e6).toFixed(1)} MB in all.`,
)
if (readUpdates()[runtime]?.manifest?.id === manifest.id)
  console.log('It is the update already published for this version.')

if (stage) {
  mkdirSync(stage, { recursive: true })
  all.forEach((file) => copyFileSync(file.path, join(stage, file.name)))
  writeFileSync(join(stage, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`Staged in ${stage}: ${all.length} files and manifest.json. Nothing uploaded or written.`)
  rmSync(out, { recursive: true, force: true })
  process.exit(0)
}

if (dryRun) {
  console.log(`Dry run: nothing uploaded or written. The bundle would be ${launch.asset.url}`)
  rmSync(out, { recursive: true, force: true })
  process.exit(0)
}

// 3. The files, on the version's own release: only those it doesn't hold yet
function gh(list, opts) {
  return run('gh', list, opts)
}

let release
try {
  release = JSON.parse(gh(['api', `repos/${REPO}/releases/tags/${tag}`], { stdio: ['ignore', 'pipe', 'ignore'] }))
} catch {
  release = JSON.parse(
    gh([
      'api',
      '-X',
      'POST',
      `repos/${REPO}/releases`,
      '-f',
      `tag_name=${tag}`,
      '-f',
      'target_commitish=main',
      '-f',
      `name=Hermes for Android ${runtime}: over-the-air update files`,
      '-f',
      `body=The JavaScript and assets of over-the-air updates for Hermes for Android ${runtime}, named by their SHA-256. Phones fetch them only when https://www.hermesagg.xyz/android/updates names them, and check each file's hash before using it. Nothing here to install by hand.`,
      '-F',
      'prerelease=true',
    ]),
  )
}

const held = new Set()
for (let page = 1; ; page++) {
  const list = JSON.parse(gh(['api', `repos/${REPO}/releases/${release.id}/assets?per_page=100&page=${page}`]))
  list.forEach((asset) => held.add(asset.name))
  if (list.length < 100) break
}

for (const file of all) {
  if (held.has(file.name)) continue
  console.log(`Uploading ${file.name}`)
  gh(
    [
      'api',
      '-X',
      'POST',
      '-H',
      'Content-Type: application/octet-stream',
      `https://uploads.github.com/repos/${REPO}/releases/${release.id}/assets?name=${file.name}`,
      '--input',
      file.path,
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  )
}

// 4. Every file, read back from where phones will fetch it, matches its hash
for (const file of all) {
  const copy = join(out, 'check')
  run('curl', ['-sSfL', '--retry', '3', '-o', copy, file.asset.url])
  if (base64url(sha256(readFileSync(copy))) !== file.asset.hash) fail(`${file.asset.url} doesn't match its hash.`)
}
console.log(`All ${all.length} files read back and match their hashes.`)

// 5. The manifest, for the PR
const updates = readUpdates()
updates[runtime] = { manifest }
writeUpdates(updates)
rmSync(out, { recursive: true, force: true })
console.log(
  `\nWritten to frontend/lib/android-updates.json. Commit it on a branch and merge it through a PR: phones on ${runtime}\n` +
    'download the update at their next launch and run it at the one after.',
)
