import test from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { requestSource, sourceOf, trackSource } from './request-source';

test('the app, a browser and anything else are told apart', () => {
  assert.equal(sourceOf('okhttp/4.12.0'), 'android');
  assert.equal(sourceOf('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36'), 'web');
  assert.equal(sourceOf('curl/8.5.0'), null);
  assert.equal(sourceOf(undefined), null);
});

test('the source holds through awaits, apart for requests at once, and is null outside one', async () => {
  const run = (agent: string) =>
    new Promise<unknown>((resolve) =>
      trackSource({ headers: { 'user-agent': agent } } as unknown as Request, {} as Response, async () => {
        await new Promise((done) => setTimeout(done, 5));
        resolve(requestSource());
      })
    );
  assert.deepEqual(await Promise.all([run('okhttp/4.12.0'), run('Mozilla/5.0'), run('curl/8')]), ['android', 'web', null]);
  assert.equal(requestSource(), null);
});
