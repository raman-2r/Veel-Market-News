import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {load} from 'cheerio';
import {catalogPeers} from './demo-peers.js';
const run=promisify(execFile);
const WORDS=25;
const MIN_VIEWS=100000;
const MIN_SUBSCRIBERS=10000;
// Markers of AI-generated Shorts in a title, description, tags or channel name
const AI=/\b(ai|a\.i|artificial intelligence|sora|veo\s?\d?|midjourney|kling|pika|hailuo|text[- ]to[- ]video|synthetic|deepfake)\b|#ai\w*/i;
const AD=/\b(official|ad|commercial|tvc)\b/i;

const ytdlp=(args,timeout)=>run(process.env.YT_DLP_PATH || './.hooks-venv/bin/yt-dlp',['--ignore-config','--js-runtimes','node:'+process.execPath,'--socket-timeout','8','--retries','0',...args],{timeout,maxBuffer:16*1024*1024});

// Auto-captions often carry no punctuation, so an opening without a sentence end is cut at WORDS
export function firstSentence(vtt) {
  const lines=[];let last='';
  for(const cue of vtt.replaceAll('\r','').split(/\n\s*\n/)) {
    const group=cue.split('\n'),i=group.findIndex(line=>line.includes('-->'));
    if(i<0) continue;
    const clean=load(group.slice(i+1).join(' ').replace(/<[^>]*>/g,''),{},false).text().replace(/\[[^\]]*\]|>>/g,' ').replace(/\s+/g,' ').trim();
    if(!clean || clean===last) continue;
    lines.push(last && clean.startsWith(last+' ')?clean.slice(last.length).trim():clean);
    last=clean;
    const words=lines.join(' ').split(' ');
    const opening=lines.join(' ').match(/^(.+?[.!?。！？।]+)(?:\s|$)/u)?.[1];
    if(opening && opening.split(' ').length<=WORDS) return opening.split(' ').length>=3?opening:null;
    if(words.length>WORDS) return words.slice(0,WORDS).join(' ')+'…';
  }
  const text=lines.join(' ');
  return text.split(' ').length>=3?text:null;
}

// YouTube answers with 429 or a bot check once this IP has sent too many requests
const limited=error=>/\b429\b|not a bot/i.test(String(error.stderr||'')+error.message);

async function captionOpening(url) {
  const res=await fetch(url,{signal:AbortSignal.timeout(8000)});
  if(res.status===429) throw Error('Caption HTTP 429');
  return res.ok?firstSentence(await res.text()):null;
}

// Each pass searches one term, rotating through the niche and its competitors, to keep one search per niche a minute
async function discover(topic,country) {
  const region=/^[a-z]{2}$/i.test(country)?new Intl.DisplayNames('en',{type:'region'}).of(country.toUpperCase()):country;
  const terms=[topic,...catalogPeers(topic,country)];
  const term=terms[Math.floor(Date.now()/60000)%terms.length];
  const query=country==='US' && term!==topic?term:term+' '+region;
  const {stdout}=await ytdlp(['--flat-playlist','--dump-json','ytsearch40:'+query+' shorts'],30000);
  return stdout.split('\n').filter(Boolean).map(line=>JSON.parse(line))
    .filter(v=>/^[\w-]{11}$/.test(v.id) && v.duration<=180 && v.view_count>=MIN_VIEWS)
    .sort((a,b)=>b.view_count-a.view_count).slice(0,8)
    .map(v=>'https://www.youtube.com/shorts/'+v.id);
}

async function collectVideo(db,name,country,url) {
  const {stdout}=await ytdlp(['--skip-download','--no-playlist','--dump-json','--',url],30000);
  const data=JSON.parse(stdout);
  const language=data.language || 'en';
  const track=[data.subtitles?.[language],data.automatic_captions?.[language+'-orig'],data.automatic_captions?.[language],data.subtitles?.en,data.automatic_captions?.en]
    .flat().find(f=>f?.ext==='vtt' && f.url?.startsWith('https://'));
  const brands=catalogPeers(name,country).map(brand=>brand.toLowerCase());
  // Keeps viral Shorts from established creators: no AI-generated videos, brand channels or ads
  const creator=data.view_count>=MIN_VIEWS && data.channel_follower_count>=MIN_SUBSCRIBERS
    && !AI.test([data.title,data.description,data.channel,...(data.tags||[])].join(' ')) && !AD.test(data.title||'')
    && !brands.some(brand=>data.channel?.toLowerCase().includes(brand));
  const sentence=creator && track?await captionOpening(track.url):null;
  if(sentence) await db.query(`INSERT INTO market_video_hooks(topic,country,url,platform,sentence,views,checked)
    VALUES($1,$2,$3,$4,$5,$6,now()) ON CONFLICT(topic,country,url) DO UPDATE SET sentence=excluded.sentence,views=excluded.views,checked=now()`,[name,country,url,'YouTube Shorts',sentence,data.view_count]);
  await db.query('INSERT INTO market_video_seen(url,checked) VALUES($1,now()) ON CONFLICT(url) DO UPDATE SET checked=now()',[url]);
}

export async function collectHooks(db) {
  const {rows}=await db.query(`UPDATE market_news_topics SET hook_checked=now() WHERE (name,country) IN
    (SELECT name,country FROM market_news_topics WHERE hook_checked IS NULL OR hook_checked<now()-interval '1 minute'
    FOR UPDATE SKIP LOCKED) RETURNING name,country`);
  let blocked=false;
  // Topics run in parallel; videos checked in the last 12 hours are skipped so each pass fetches only new Shorts
  await Promise.all(rows.map(async ({name,country})=>{
    try {
      const urls=await discover(name,country);
      const {rows:seen}=await db.query("SELECT url FROM market_video_seen WHERE url=ANY($1) AND checked>now()-interval '12 hours'",[urls]);
      for(const url of urls.filter(url=>!seen.some(row=>row.url===url))) {
        if(blocked) return;
        try { await collectVideo(db,name,country,url); }
        catch(error) {
          if(limited(error)) blocked=true;
          else console.warn('Video captions or metrics unavailable:',url);
        }
      }
    } catch(error) {
      if(limited(error)) blocked=true;
      else console.warn('Hook search:',name,country,error.message);
    }
  }));
  if(blocked) {
    console.warn('YouTube rate limit reached; pausing hook collection for 15 minutes');
    await db.query("UPDATE market_news_topics SET hook_checked=now()+interval '15 minutes'");
  }
}

export async function viralHooks(db,business) {
  const topics=(business.niches||[]).filter(n=>!n?.nicheDetail?.isDeleted).map(n=>n?.nicheDetail?.name).filter(Boolean);
  const {rows}=await db.query(`SELECT DISTINCT ON (url) url,platform,sentence,views FROM market_video_hooks
    WHERE country=$1 AND topic=ANY($2::text[]) AND views>=$3 AND checked>now()-interval '7 days' ORDER BY url,checked DESC`,[business.country?.trim().toUpperCase(),topics,MIN_VIEWS]);
  return rows.sort((a,b)=>Number(b.views)-Number(a.views)).slice(0,30);
}
