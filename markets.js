import {demoPeers} from './demo-peers.js';
export const marketScope = (name,brand) => JSON.stringify(['competitive-events-v1',name.trim().toLowerCase(),brand.trim().toLowerCase()]);
export function watches(business) {
  const peers=business.peers?.length ? business.peers : demoPeers({ ...business,topics:(business.niches || []).filter(n=>!n?.nicheDetail?.isDeleted).map(n=>n?.nicheDetail?.name).filter(Boolean) });
  return peers.map(peer=>({...peer,scope:marketScope(peer.topic,peer.competitor)}));
}
export async function registerMarkets(db,names,country) {
  if (!country || !names.length) return;
  await db.query('INSERT INTO market_news_topics (name,country) SELECT unnest($1::text[]),$2 ON CONFLICT DO NOTHING',[names,country.trim().toUpperCase()]);
}

