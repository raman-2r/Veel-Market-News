import {load} from 'cheerio';
import {download} from './website.js';
import {saveStory} from './feed.js';

export async function collectPolicies(db,html,index,source,robots) {
  const $=load(html);
  const links=new Map();
  for(const element of $('a[href]')) {
    let url;
    try { url=new URL($(element).attr('href'),index); } catch { continue; }
    if(url.origin!==new URL(index).origin || !/shipping-policy|return-refund-policy|shipping-and-return-policy|warranty-policy/.test(url.pathname)) continue;
    if(robots.isAllowed(url.href,'VeelMarketWatch')!==false) links.set(url.pathname,url.origin+url.pathname);
  }
  for(const link of [...links.values()].slice(0,3)) {
    const prior=await db.query('SELECT published_at,summary FROM market_news_stories WHERE niche=$1 AND country=$2 AND url=$3 AND discovered',[source.nicheId,source.country,link]);
    const previous=prior.rows[0]?.published_at;
    if(previous && !prior.rows[0].summary?.includes('@') && Date.now()-previous.getTime()<86400000) continue;
    const doc=load(await download(link));
    doc('nav,footer,header,aside,form,script,style').remove();
    const lines=doc('main p,main li,article p,article li,.entry-content p,.entry-content li,.elementor-widget-text-editor p,.elementor-widget-text-editor li')
      .map((_,el)=>doc(el).text().replace(/\s+/g,' ').trim()).get();
    const specific=lines.filter(line=>!/@|please contact|for more details/i.test(line) && line.length>=25 && line.length<=450 && /deliver|shipping|return|refund|exchange|warranty|working days/i.test(line) && /\d|free|eligible|original packaging|non.refundable|nationwide|unused/i.test(line));
    if(!specific.length) continue;
    await saveStory(db,source,{link,title:source.brand+' · '+(doc('h1').first().text().trim() || 'Customer service policy'),contentSnippet:specific[0],isoDate:new Date().toISOString()});
  }
}
