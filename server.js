import {viralHooks} from './hooks.js';
import {registerBrand} from './competitor-discovery.js';
import {watches} from './markets.js';
import { readFile } from 'node:fs/promises';
import express from 'express';
import cors from 'cors';
import { ApolloServer } from '@apollo/server';
import { expressMiddleware } from '@as-integrations/express5';
import { GraphQLError } from 'graphql';
import { businessNews } from './discovery.js';
import { openStore } from './feed.js';

const { VEEL_GRAPHQL_URL, ATLAS_ORIGIN } = process.env;
if (!VEEL_GRAPHQL_URL || !ATLAS_ORIGIN) throw Error('Set VEEL_GRAPHQL_URL and ATLAS_ORIGIN');
const db = await openStore();
const server = new ApolloServer({
  typeDefs: `
    type Metric { label: String!, value: String! }
    type MarketStory { id: ID!, title: String!, summary: String, imageUrl: String, brandName: String!, sourceName: String!, sourceUrl: String!, publishedAt: String!, metrics: [Metric!]! }
    type MarketNewsPage { items: [MarketStory!]!, nextCursor: String, metrics: [Metric!]! }
    type ViralHook { url: String!, platform: String!, sentence: String!, views: Float! }
    type Query { viralHooks: [ViralHook!]!, marketNews(after: String): MarketNewsPage! }
  `,
  resolvers: { Query: { viralHooks: (_,args,{business})=>viralHooks(db,business), marketNews: (_, args, { business }) => marketPage(business,args.after) } }
});
async function marketPage(business,after) {
  business.peers=await registerBrand(db,business);
  const page = await businessNews(db,business,after);
  const niches = (business.niches || []).filter(n=>n && !n.nicheDetail?.isDeleted);
  const ids = niches.map(n=>n.nicheId || n.nicheDetail?.id).filter(Boolean);
  const country = business.country?.trim().toUpperCase() || '';
  const sources = JSON.parse(await readFile(process.env.SOURCES_FILE || 'sources.json','utf8'));
  const tracked = new Set(sources.filter(s=>ids.includes(s.nicheId) && s.country.trim().toUpperCase()===country).map(s=>s.brand.trim().toLowerCase()));
  const subscriptions=watches(business);
  for (const subscription of subscriptions) tracked.add(subscription.competitor.toLowerCase());
  const scopes=subscriptions.map(subscription=>subscription.scope);
  const {rows:[counts]} = await db.query(`SELECT count(distinct id) AS stories,
    count(distinct publisher) AS publishers FROM market_news_stories WHERE country=$1
    AND ((discovered AND niche=ANY($2::text[])) OR (NOT discovered AND niche=ANY($3::text[])))
    AND published_at BETWEEN now()-interval '7 days' AND now() AND (relevance IS NULL OR relevance>=60)`,
    [country,scopes,ids]);
  return {...page,metrics:[
    {label:'Tracked competitors',value:String(tracked.size)},
    {label:'Market stories · 7 days',value:counts.stories},
    {label:'News sources · 7 days',value:counts.publishers}
  ]};
}
await server.start();
const app = express();
app.use('/graphql', cors({ origin: ATLAS_ORIGIN }), express.json(), expressMiddleware(server, {
  context: async ({ req }) => {
    const authorization = req.headers.authorization;
    const denied = () => new GraphQLError('A current Veel business is required', { extensions: { code: 'UNAUTHENTICATED', http: { status: 401 } } });
    if (!authorization?.startsWith('Bearer ')) throw denied();
    const response = await fetch(VEEL_GRAPHQL_URL, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: '{ currentBusiness { id website name description country niches { nicheId nicheDetail { id name isDeleted } } } }' }) });
    if (response.status === 401 || response.status === 403) throw denied();
    const result = await response.json().catch(() => null);
    // The gateway answers a rejected token with 400 and AUTH_NOT_AUTHENTICATED
    if (result?.errors?.some(e => e.extensions?.code === 'AUTH_NOT_AUTHENTICATED')) throw denied();
    if (!response.ok || !result) throw Error('Business profile service unavailable');
    if (!result.data?.currentBusiness || result.errors?.length) throw denied();
    const business = result.data.currentBusiness;
    return { business };
  }
}));
app.listen(Number(process.env.PORT || 4000), () => console.log('Market News GraphQL ready'));
