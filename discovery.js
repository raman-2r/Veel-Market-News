import {watches,registerMarkets} from './markets.js';
import Parser from 'rss-parser';
import {load} from 'cheerio';
import {feed, saveStory} from './feed.js';

const parser = new Parser({customFields:{item:['News:Source','News:Image']}});
const regions = new Intl.DisplayNames('en',{type:'region'});
const cache = new Map();
const words = text => (text || '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
function matches(text, term) {
  const tokens = new Set(words(text));
  return words(term).some(word => tokens.has(word));
}

export function extractPost(item, topic, competitor) {
  const title = item.title?.trim();
  const $ = load(item.content || item.contentSnippet || '');
  const summary = $.text().replace(/\s+/g,' ').trim();
  if (!title || summary.length < 35 || title.toLowerCase().includes(summary.toLowerCase())) return;
  const evidence = (title+' '+summary).toLowerCase().replaceAll('’',"'");
  const subject = competitor?.toLowerCase().replaceAll('’',"'");
  if (!subject || !evidence.includes(subject)) return;
  const action = /\b(launch(?:es|ed)?|introduc(?:es|ed)|unveil(?:s|ed)?|discount(?:s|ed)?|recall(?:s|ed)?|opens?|expand(?:s|ed)?|new collection|price cut|promotion|partner(?:s|ed|ship)?|collaborat(?:es|ion)|distribution agreement|certification|warranty|delivery service|repair service|loyalty program)\b/i;
  if (![title,...summary.split(/[.!?]/)].some(sentence => sentence.toLowerCase().replaceAll('’',"'").includes(subject) && action.test(sentence))) return;
  let url;
  try {
    url = new URL(item.link);
    if (url.hostname.endsWith('.bing.com')) url = new URL(url.searchParams.get('url'));
    if (url.protocol !== 'https:') return;
  } catch { return; }
  const publisher = item['News:Source'];
  return {title,contentSnippet:summary,link:url.href,isoDate:item.isoDate,
    imageUrl:item['News:Image']?.['$']?.url || item['News:Image']?._ || (typeof item['News:Image']==='string' ? item['News:Image'] : $('img').attr('src')),
    publisher:typeof publisher==='string' ? publisher : url.hostname};
}

export async function refresh(db, scope, country, topic, competitor) {
  const key = JSON.stringify([scope,country,topic]);
  const hit = cache.get(key);
  if (hit && hit.until>Date.now()) return hit.promise;
  const promise = (async()=>{
    const region = /^[a-z]{2}$/i.test(country)?regions.of(country.toUpperCase()):country;
    const url = new URL('https://www.bing.com/news/search');
    url.searchParams.set('format','rss');
    // National US brands return far more stories searched by exact name; local Nepal names need topic and region
    url.searchParams.set('q',country==='US'?'"'+competitor+'"':[competitor,topic,region].filter(Boolean).join(' '));
    const response = await fetch(url,{signal:AbortSignal.timeout(8000)});
    if (!response.ok) throw Error('Market news source unavailable');
    const rss = await parser.parseString(await response.text());
    for (const entry of rss.items.slice(0,15)) {
      const item = extractPost(entry,topic,competitor);
      if (item) await saveStory(db,{nicheId:scope,country,brand:item.publisher,discovered:true},item);
    }
  })().catch(error=>{cache.delete(key);throw error;});
  if (cache.size>=500) cache.delete(cache.keys().next().value);
  cache.set(key,{promise,until:Date.now()+60000});
  return promise;
}

export async function businessNews(db,business,after=null) {
  const niches=(business.niches || []).filter(n=>n?.nicheDetail?.name && !n.nicheDetail.isDeleted);
  await registerMarkets(db,niches.map(n=>n.nicheDetail.name),business.country);
  const scopes=new Map(watches(business).map(r=>[r.scope,r.competitor]));
  const ids=niches.map(n=>n.nicheId || n.nicheDetail.id);
  let timestamp=null, lastId=null;
  if(after) {
    const cursor=JSON.parse(Buffer.from(after,'base64url').toString());
    if(!Array.isArray(cursor) || !Number.isFinite(Date.parse(cursor[0])) || !/^[a-f0-9]{64}$/.test(cursor[1])) throw Error('Invalid market news cursor');
    [timestamp,lastId]=cursor;
  }
  const {rows}=await db.query(`WITH matched AS (
    SELECT DISTINCT ON(id) * FROM market_news_stories
    WHERE country=$1 AND ((discovered AND niche=ANY($2::text[])) OR (NOT discovered AND niche=ANY($3::text[])))
    AND (relevance IS NULL OR relevance>=60) AND summary IS NOT NULL
    AND (discovered OR lower(publisher)<>lower($4))
    ORDER BY id,relevance DESC NULLS LAST,niche
  ), counted AS (
    SELECT *,count(*) FILTER (WHERE published_at>=now()-interval '7 days') OVER (PARTITION BY publisher) AS total FROM matched
  ) SELECT * FROM counted WHERE $5::timestamptz IS NULL OR (published_at,id)<($5::timestamptz,$6::text)
    ORDER BY published_at DESC,id DESC LIMIT 6`,[business.country?.trim().toUpperCase() || '',[...scopes.keys()],ids,business.name || '',timestamp,lastId]);
  const items=rows.slice(0,5).map(r=>({id:r.id,title:r.title,summary:r.summary,imageUrl:r.image_url,brandName:scopes.get(r.niche)||r.publisher,sourceName:r.publisher,sourceUrl:r.url,publishedAt:r.published_at.toISOString(),metrics:r.discovered?[]:[{label:'Competitor stories in your market · 7 days',value:String(r.total)},...(r.relevance===null?[]:[{label:'AI relevance',value:r.relevance+'/100'}])]}));
  const last=items.at(-1);
  return {items,nextCursor:rows.length>5?Buffer.from(JSON.stringify([last.publishedAt,last.id])).toString('base64url'):null};
}
