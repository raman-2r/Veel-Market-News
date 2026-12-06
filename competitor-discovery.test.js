import test from 'node:test';
import assert from 'node:assert/strict';
import {supportedPeers} from './competitor-discovery.js';
test('only keeps grounded peers in a business topic',()=>{
  const supports=['Own | Fashion | products','Peer | Fashion | sells comparable apparel locally','Other | Auto | cars'].map(text=>({segment:{text},groundingChunkIndices:[0]}));
  supports.push({segment:{text:'Unverified | Fashion | claim'},groundingChunkIndices:[]});
  const peers=supportedPeers({groundingMetadata:{groundingSupports:supports,groundingChunks:[{web:{uri:'https://example.com/evidence'}}]}},{name:'Own',topics:['Fashion']});
  assert.deepEqual(peers.map(p=>p.competitor),['Peer']);
});
