import test from 'node:test';
import assert from 'node:assert/strict';
import { apkDownloads, noteInstall } from './android-installs';

test('only an install id with an app version counts as an open', () => {
  const id = '3F2504E0-4F89-41D3-9A0C-0305E82C3301';
  assert.equal(noteInstall(id, '1.0.3'), true);
  for (const [a, b] of [['', '1.0.3'], ['nope', '1.0.3'], [`${id}0`, '1.0.3'], [id, ''], [id, '1.0.3-beta'], [id, null], [undefined, '1.0.3'], [[id], '1.0.3']])
    assert.equal(noteInstall(a, b), false);
});

test("GitHub's count takes each release's APK and nothing else", () => {
  const releases = [
    { tag_name: 'hermes-android-v1.0.2', published_at: 'x', assets: [{ name: 'hermes-android-1.0.2.apk', download_count: 6 }, { name: 'notes.txt', download_count: 9 }] },
    { tag_name: 'hermes-android-updates-1.0.3', published_at: 'x', assets: [{ name: 'a.apk', download_count: 50 }] },
    { tag_name: 'hermes-android-v1.0.4', published_at: 'x', assets: [] },
  ];
  assert.deepEqual(apkDownloads(releases), [{ version: '1.0.2', downloads: 6, publishedAt: 'x' }]);
  assert.deepEqual(apkDownloads({ message: 'rate limited' }), []);
});
