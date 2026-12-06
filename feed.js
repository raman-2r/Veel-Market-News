import pg from 'pg';
import { createHash } from 'node:crypto';
import { load } from 'cheerio';

export async function initialize(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS market_news_stories (
    id text NOT NULL, niche text NOT NULL, country text NOT NULL, discovered boolean NOT NULL,
    title text NOT NULL, summary text, publisher text NOT NULL, url text NOT NULL,
    published_at timestamptz NOT NULL, priority integer NOT NULL, relevance integer,
    PRIMARY KEY (niche,country,id,discovered)
  )`);
  await db.query('CREATE TABLE IF NOT EXISTS market_news_analysis (key text PRIMARY KEY, score integer NOT NULL)');
  await db.query('ALTER TABLE market_news_stories ADD COLUMN IF NOT EXISTS image_url text');
  await db.query('CREATE TABLE IF NOT EXISTS market_news_topics (name text NOT NULL,country text NOT NULL,PRIMARY KEY(name,country))');
  await db.query(`CREATE TABLE IF NOT EXISTS market_news_brands(id text PRIMARY KEY, version text NOT NULL,
    profile jsonb NOT NULL, peers jsonb NOT NULL DEFAULT '[]', due timestamptz NOT NULL DEFAULT now())`);
  await db.query('ALTER TABLE market_news_topics ADD COLUMN IF NOT EXISTS hook_checked timestamptz');
  await db.query('CREATE TABLE IF NOT EXISTS market_video_seen(url text PRIMARY KEY,checked timestamptz NOT NULL)');
  await db.query('CREATE TABLE IF NOT EXISTS market_video_hooks(topic text,country text,url text,platform text NOT NULL,sentence text NOT NULL,views bigint NOT NULL,checked timestamptz NOT NULL, PRIMARY KEY(topic,country,url))');
  return db;
}

export async function openStore() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString || connectionString.includes('****')) throw Error('Set DATABASE_URL to the complete Neon connection string in the backend .env');
  const db = new pg.Pool({connectionString, enableChannelBinding:true, connectionTimeoutMillis:10000});
  try { return await initialize(db); }
  catch (error) { await db.end(); throw error; }
}

// Reads the article's share image when the feed item carries none
async function pageImage(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; MarketNewsBot/1.0)' } });
    if (!res.ok || !res.headers.get('content-type')?.includes('text/html')) return null;
    const image = load(await res.text())('meta[property="og:image"], meta[name="twitter:image"]').first().attr('content');
    const href = image && new URL(image, url);
    return href?.protocol === 'https:' ? href.href : null;
  } catch { return null; }
}

export async function saveStory(db, source, item, now = Date.now(), relevance = null) {
  let url;
  try { url = new URL(item.link); } catch { return; }
  const date = Date.parse(item.isoDate || item.pubDate);
  const title = item.title?.trim();
  if (!title || !['http:', 'https:'].includes(url.protocol) || !Number.isFinite(date) || date > now || date < now - 7 * 86400000) return;
  url.hash = '';
  const id = createHash('sha256').update(url.href).digest('hex');
  let image = /^https:\/\//i.test(item.imageUrl || item.enclosure?.url || '') ? (item.imageUrl || (item.enclosure?.type?.startsWith('image/') ? item.enclosure.url : null)) : null;
  // Only a story not stored yet costs an article fetch
  if (!image && !(await db.query('SELECT 1 FROM market_news_stories WHERE id=$1 LIMIT 1', [id])).rows.length) image = await pageImage(url.href);
  const priority = /\b(launch(?:es|ed)?|introduc(?:es|ing|ed)|unveils?|recalls?)\b/i.test(title) ? 2
    : /\b(sale|promotion|discount|expansion)\b/i.test(title) ? 1 : 0;
  await db.query(`INSERT INTO market_news_stories
    (id,niche,country,discovered,title,summary,publisher,url,published_at,priority,relevance,image_url)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT (niche,country,id,discovered) DO UPDATE SET title=excluded.title,
    summary=excluded.summary,publisher=excluded.publisher,published_at=excluded.published_at,
    image_url=COALESCE(excluded.image_url,market_news_stories.image_url),priority=excluded.priority,relevance=excluded.relevance`,
    [id,source.nicheId,source.country.trim().toUpperCase(),Boolean(source.discovered),title,
     item.contentSnippet?.slice(0,500) || null,source.brand,url.href,new Date(date).toISOString(),priority,relevance,image]);
}

export async function feed(db, niches, country, discovered=false) {
  const {rows} = await db.query(`WITH matched AS (
    SELECT DISTINCT ON (id) * FROM market_news_stories
    WHERE niche=ANY($1::text[]) AND country=$2 AND discovered=$3
    AND published_at >= now()-interval '7 days' AND (relevance IS NULL OR relevance>=60)
    ORDER BY id,relevance DESC NULLS LAST
  ) SELECT *,count(*) OVER (PARTITION BY publisher) AS total FROM matched
    ORDER BY relevance DESC NULLS LAST, CASE WHEN discovered THEN 0 ELSE priority END DESC,
    published_at DESC,id LIMIT 5`,[niches,country?.trim().toUpperCase() || '',discovered]);
  return {items:rows.map(row => ({
    id:row.id,title:row.title,imageUrl:row.image_url,summary:row.summary,sourceName:row.publisher,
    brandName:discovered?'':row.publisher,sourceUrl:row.url,publishedAt:new Date(row.published_at).toISOString(),
    metrics:discovered?[]:[
      {label:'Competitor stories in your market · 7 days',value:String(row.total)},
      ...(row.relevance===null?[]:[{label:'AI relevance',value:row.relevance+'/100'}])
    ]
  })),nextCursor:null};
}
