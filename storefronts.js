import {collectPolicies} from './policies.js';
import {load} from 'cheerio';
import robotsParser from 'robots-parser';
import {download} from './website.js';
import {marketScope} from './markets.js';
import {saveStory} from './feed.js';

const stores=[
  ['Caliber Shoes','Fashion','https://calibershoes.com/shop/','.product','a[href*="/product/"]'],
  ['Mheecha','Fashion','https://www.mheecha.com/shop/','.product','a[href*="/product/"]'],
  ['Kids Kart Nepal','Family & Parenting','https://kidskart.com.np/shop/','.etheme-product-grid-item','a[href*="/product/"]'],
  ['Nepal Decor','Home & Garden','https://nepaldecor.com/products','a[href^="/products/"]','a'],
  ['Ashley Furniture Nepal','Home & Garden','https://shop.ashleyfurniturenepal.com/shop/category/ashley-new-arrivals-new-arrivalsliving-room-10010','.tp-product-wrapper','a[href*="/shop/"]']
];
export function readCards(html,index,selector,anchor) {
  const $=load(html);
  const cards=[];
  for (const element of $(selector)) {
    const card=$(element);
    const link=card.is('a')?card:card.find(anchor).first();
    const href=link.attr('href');
    if (!href) continue;
    const url=new URL(href,index);
    if (url.origin!==new URL(index).origin) continue;
    const name=card.find('h2,h3,h4,h5,h6,.product-title,.product-name').first().text().trim() || card.find('img').first().attr('alt')?.trim();
    const text=card.find('ins').first().text() || card.find('.product_price,.price').first().text() || card.text();
    const amount=text.match(/(?:₨|Rs\.?|NPR)\s*([\d,]+(?:\.\d+)?)/i)?.[1];
    if (!name || !amount || !Number(amount.replaceAll(',',''))) continue;
    const src=card.find('img').first().attr('src');
    cards.push({link:url.href,title:name,price:amount.replaceAll(',',''),imageUrl:src?new URL(src,index).href:null});
  }
  return cards;
}

export async function collectStores(db,watches) {
  await db.query('CREATE TABLE IF NOT EXISTS market_news_price_watch (brand text PRIMARY KEY, url text NOT NULL, price text NOT NULL, seen_at timestamptz NOT NULL)');
  for (const {brand,topic,country} of watches) {
    const adapter=stores.find(store=>store[0].toLowerCase()===brand.toLowerCase());
    if (!adapter || !['NP','NEPAL'].includes(country.trim().toUpperCase())) continue;
    const [, ,index,selector,anchor]=adapter;
    try {
      const robots=new URL('/robots.txt',index).href;
      let rules='';
      try { rules=await download(robots); } catch(error){if(error.status!==404) throw error;}
      if(robotsParser(robots,rules).isAllowed(index,'VeelMarketWatch')===false) continue;
      const html=await download(index,3_000_000);
      try { await collectPolicies(db,html,index,{brand,country,nicheId:marketScope(topic,brand),discovered:true},robotsParser(robots,rules)); }
      catch(error) { console.error(brand,'policies:',error.message); }
      const cards=readCards(html,index,selector,anchor);
      if (!cards.length) {console.log(brand,'no usable price cards'); continue;}
      const client=await db.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[brand]);
        const {rows:[last]}=await client.query('SELECT * FROM market_news_price_watch WHERE brand=$1',[brand]);
        const card=cards.find(c=>c.link===last?.url) || cards[0];
        const changed=last?.url===card.link && Number(last.price)!==Number(card.price);
        const due=!last || Date.now()-new Date(last.seen_at).getTime()>=86400000;
        if(changed || due){
          const contentSnippet=changed ? brand+' changed its displayed price for '+card.title+' from NPR '+last.price+' to NPR '+card.price+'.' : brand+' lists '+card.title+' at NPR '+card.price+'. This is the price observed on its storefront.';
          await saveStory(client,{brand,country,nicheId:marketScope(topic,brand),discovered:true},{...card,title:(changed?'Price change · ':'Listed price · ')+card.title,contentSnippet,isoDate:new Date().toISOString()});
          await client.query('INSERT INTO market_news_price_watch VALUES ($1,$2,$3,now()) ON CONFLICT (brand) DO UPDATE SET url=excluded.url,price=excluded.price,seen_at=excluded.seen_at',[brand,card.link,card.price]);
        }
        await client.query('COMMIT');
      }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
    }catch(error){console.error(brand,error.message);}
  }
}
