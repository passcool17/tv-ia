import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(fs.readFileSync(path.join(root, 'data/videos.json'), 'utf8'));
const bad = data.videos.filter(v => typeof v.title_fr !== 'string' || !v.title_fr.trim() || [...v.title_fr].length > 50);
for (const v of bad) console.error(v.id, [...String(v.title_fr || '')].length, v.title_fr);
assert.equal(bad.length, 0, bad.length + ' titre(s) absent(s) ou de plus de 50 caractères');
const { frenchTitle } = await import(path.join(root, 'tools/review.mjs'));
const samples = [
  'Un chat qui prépare un énorme gâteau au chocolat dans une cuisine beaucoup trop petite pour lui',
  'Les chiens et les chats jouent ensemble dans la neige et construisent un bonhomme de neige géant',
  'Une famille de chats se déplace en scooter, cuisine et prend soin d’elle',
  'ExtraordinarilySupercalifragilisticexpialidociouschat de la maison',
  'éééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééé',
  '',
  '猫'
];
for (const s of samples) {
  const title = frenchTitle(s, 'chats');
  assert.ok(title && [...title].length <= 50, 'Generated title too long: ' + title);
}
console.log('PASS titres : ' + data.videos.length + ' titres, 50 caractères maximum');

if (!process.argv[2]) {
  const { checkQARejections } = await import('../tools/review.mjs');
  const guard = checkQARejections(root);
  assert.deepEqual(guard.problems, [], 'QA-rejected videos in public files');
}
