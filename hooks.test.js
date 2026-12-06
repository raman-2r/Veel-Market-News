import test from 'node:test';
import assert from 'node:assert/strict';
import {firstSentence} from './hooks.js';
test('retains only the first complete sentence across caption cues',()=>{
  const vtt='WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHave you\n\n00:00:01.000 --> 00:00:02.000\ntried this? Here is more.';
  assert.equal(firstSentence(vtt),'Have you tried this?');
});
test('keeps an unpunctuated auto-caption opening and drops sound tags',()=>{
  const vtt='WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n[Music]\n\n00:00:01.000 --> 00:00:02.000\n[Music] &gt;&gt; have you tried this';
  assert.equal(firstSentence(vtt),'have you tried this');
  assert.equal(firstSentence('WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n[Music] do'),null);
  const long='WEBVTT\n\n00:00:00.000 --> 00:00:09.000\n'+Array.from({length:30},(_,i)=>'w'+i).join(' ');
  assert.equal(firstSentence(long),Array.from({length:25},(_,i)=>'w'+i).join(' ')+'…');
});
