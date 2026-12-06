import { load } from 'cheerio';
import robotsParser from 'robots-parser';

const agent = 'VeelMarketWatch';
export async function download(url,maxBytes=2_000_000) {
  const response = await fetch(url, { redirect: 'error', headers: { 'User-Agent': agent }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw Object.assign(Error('HTTP ' + response.status), { status: response.status });
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) throw Error('Page too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString();
}

export function extractArticle(html, link) {
  const $ = load(html);
  const title = $('meta[property="og:title"]').attr('content') || $('h1').first().text();
  const isoDate = $('meta[property="article:published_time"]').attr('content') || $('article time[datetime]').first().attr('datetime');
  const contentSnippet = $('meta[name="description"]').attr('content') || $('article p, main p').slice(0, 4).text();
  const image = $('meta[property="og:image"], meta[name="twitter:image"]').first().attr('content') || $('article img').first().attr('src');
  let imageUrl;
  try { if (image) imageUrl = new URL(image, link).href; } catch {}
  return { imageUrl, title: title.trim(), isoDate, link, contentSnippet: contentSnippet.trim().slice(0, 2000) };
}

export async function scrape(source) {
  const index = new URL(source.url);
  const robotsUrl = new URL('/robots.txt', index).href;
  let rules;
  try { rules = await download(robotsUrl); } catch (e) { if (e.status !== 404) throw e; }
  const robots = robotsParser(robotsUrl, rules || '');
  const allowed = url => robots.isAllowed(url, agent) !== false;
  if (!allowed(index.href)) return [];
  const $ = load(await download(index.href));
  const links = new Set();
  for (const el of $(source.linkSelector || 'article a[href], main h2 a[href], main h3 a[href]')) {
    const href = $(el).attr('href');
    if (!href) continue;
    let url;
    try { url = new URL(href, index); } catch { continue; }
    url.hash = '';
    if (url.origin === index.origin && !url.username && !url.password && url.href !== index.href && allowed(url.href)) links.add(url.href);
    if (links.size === 10) break;
  }
  const items = [];
  for (const link of links) {
    await new Promise(resolve => setTimeout(resolve, Math.max(1, robots.getCrawlDelay(agent) || 0) * 1000));
    try { items.push(extractArticle(await download(link), link)); }
    catch (error) { console.error(link, error.message); }
  }
  return items;
}
