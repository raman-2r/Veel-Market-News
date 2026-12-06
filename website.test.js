import { PGlite } from '@electric-sql/pglite';
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractArticle } from './website.js';
import { initialize, saveStory, feed } from './feed.js';
test('website evidence and market-specific relevance determine displayed metrics', async () => {
  const db = await initialize(new PGlite());
  const date = new Date().toISOString();
  const item = extractArticle('<meta property="article:published_time" content="'+date+'"><h1>New serum</h1><main><p>Brand announcement</p></main>', 'https://example.org/news/serum');
  assert.equal(item.contentSnippet, 'Brand announcement');
  const source = { brand:'Example', nicheId:'skin', country:'NP' };
  await saveStory(db, source, item, Date.now(), 85);
  await saveStory(db, { ...source, nicheId:'travel' }, item, Date.now(), 12);
  assert.equal((await feed(db,['travel'],'NP')).items.length, 0);
  assert.deepEqual((await feed(db,['skin'],'NP')).items[0].metrics.map(m=>m.value), ['1','85/100']);
  await db.close();
});
