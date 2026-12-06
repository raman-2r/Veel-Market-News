import {collectHooks} from './hooks.js';
import {demoPeers} from './demo-peers.js';
import {updateBrands} from './competitor-discovery.js';
import {collectStores} from './storefronts.js';
import {marketScope} from './markets.js';
import {refresh} from './discovery.js';
import { readFile } from 'node:fs/promises';
import { scrape } from './website.js';
import { score } from './relevance.js';
import Parser from 'rss-parser';
import { openStore, saveStory } from './feed.js';

const sources = JSON.parse(await readFile(process.env.SOURCES_FILE || 'sources.json', 'utf8'));
const markets = new Map();
const feeds = new Map();
for (const source of sources) {
  if (![source.nicheId, source.country, source.brand].every(v => typeof v === 'string' && v.trim()) || new URL(source.url).protocol !== 'https:') throw Error('Invalid source configuration');
  const key = JSON.stringify([source.nicheId, source.country.trim().toUpperCase()]);
  const brands = markets.get(key) || new Set();
  brands.add(source.brand);
  if (brands.size > 10) throw Error('Maximum ten competitors per market');
  markets.set(key, brands);
  if (source.type === 'website' && !source.nicheName?.trim()) throw Error('Website sources require nicheName');
  const feedKey = JSON.stringify([source.url, source.type || 'rss', source.linkSelector]);
  if (!feeds.has(feedKey)) feeds.set(feedKey, []);
  feeds.get(feedKey).push(source);
}
const db = await openStore();
// Hooks run alongside news collection so a slow news pass doesn't delay them
const hooks=collectHooks(db).catch(error=>{ console.error('Hooks:',error.message); process.exitCode=1; });
await updateBrands(db);
const {rows:brands}=await db.query('SELECT profile,peers FROM market_news_brands');
const subscriptions=new Map();
for (const {profile,peers} of brands) {
  for (const {topic,competitor:brand} of peers.length?peers:demoPeers(profile)) {
    const country=profile.country;
    subscriptions.set(JSON.stringify([topic,brand,country]),{topic,brand,country});
  }
}
const watches=[...subscriptions.values()];
await collectStores(db,watches);
const parser = new Parser();
for (const subscriptions of feeds.values()) {
  const first = subscriptions[0];
  try {
    let items;
    if (first.type === 'website') {
      items = await scrape(first);
    } else {
      const response = await fetch(first.url, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw Error('HTTP ' + response.status);
      items = (await parser.parseString(await response.text())).items;
    }
    for (const item of items) {
      const date = Date.parse(item.isoDate || item.pubDate);
      if (!item.title || !Number.isFinite(date) || date > Date.now() || date < Date.now() - 7 * 86400000) continue;
      for (const source of subscriptions) {
        if (source.match && !new RegExp(source.match, 'i').test(item.title + ' ' + (item.contentSnippet || ''))) continue;
        const useAI = source.type === 'website' || Boolean(process.env.RELEVANCE_MODEL);
        const relevance = useAI ? await score(db, source, item) : null;
        await saveStory(db, source, item, Date.now(), relevance);
      }
    }
  } catch (error) {
    console.error(first.url, error.message);
    process.exitCode = 1;
  }
}
console.log('Checked', feeds.size, 'distinct feeds');
for (const {brand,topic,country} of watches) {
  try { await refresh(db,marketScope(topic,brand),country,topic,brand); }
  catch(error) { console.error('Discovery:',country,topic,error.message); process.exitCode=1; }
}
console.log(new Date().toISOString(),'Finished collection for',watches.length,'market peers');
await hooks;
await db.end();
