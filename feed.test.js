import { PGlite } from '@electric-sql/pglite';
import test from 'node:test';
import assert from 'node:assert/strict';
import { initialize, feed, saveStory } from './feed.js';

test('ranks recent events, deduplicates stories and isolates markets', async () => {
  const db = await initialize(new PGlite());
  const source = { brand: 'Example', country: 'NP', nicheId: 'skin' };
  const item = { title: 'Routine update', link: 'https://example.org/a', isoDate: new Date().toISOString() };
  await saveStory(db, source, item);
  await saveStory(db, source, item);
  await saveStory(db, source, { ...item, title: 'Brand launches sunscreen', link: 'https://example.org/b' });
  assert.deepEqual((await feed(db, ['skin'], 'np')).items.map(x => x.title), ['Brand launches sunscreen', 'Routine update']);
  assert.equal((await feed(db, ['other'], 'NP')).items.length, 0);
  assert.equal((await feed(db, ['skin'], 'US')).items.length, 0);
  await db.close();
});
