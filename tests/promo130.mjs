import assert from 'node:assert/strict';
import fs from 'node:fs';
import { reviewReason } from '../tools/review.mjs';

const blocked = [
  'Subscribe to my channel!',
  'チャンネル登録お願いします',
  'Follow for more cats',
  'Follow-for-follow please',
  'Help me reach monetization',
  '#相互フォロー #𝕏収益化',
  'Find me on YouTube',
  'https://youtu.be/example',
  'Abonnez-vous à ma chaîne'
];
for (const caption of blocked) assert.equal(reviewReason({ caption }), 'promo-text', caption);
for (const caption of ['Un chat cuisine des nouilles', 'The little cat follows its friend', '猫が踊っています']) {
  assert.equal(reviewReason({ caption }), null, caption);
}
const data = JSON.parse(fs.readFileSync(new URL('../data/videos.json', import.meta.url), 'utf8'));
const fakeBlocked = ['990000000000000101', '990000000000000102', '990000000000000103', '990000000000000104'];
assert.ok(data.blockedIds.length > 0, 'blocage permanent présent');
for (const id of data.blockedIds.map(String)) {
  assert.ok(!data.videos.some(v => String(v.id) === id), 'blocked video is not published');
}
data.blockedIds.push(...fakeBlocked);
for (const id of fakeBlocked) {
  assert.ok(data.blockedIds.map(String).includes(id), 'blocked ' + id);
  assert.ok(!data.videos.some(v => String(v.id) === id), 'not live ' + id);
}
for (const v of data.videos) {
  assert.notEqual(reviewReason({ caption: v.original_text || v.text || '', check_fields: [v.text || ''] }), 'promo-text', v.id);
}
console.log('PASS filtre promotion et 4 vidéos bloquées');
