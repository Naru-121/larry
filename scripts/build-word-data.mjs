// Builds offline word data:
//  - src/words/data/frequency.json  (top-50k English words, rank order, OpenSubtitles 2018)
//  - public/wordnet/<letter>.json   (WordNet 3.1 definitions, sharded by first letter)
// Run: node scripts/build-word-data.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dictDir = path.join(root, 'node_modules', 'wordnet-db', 'dict');
const outFreq = path.join(root, 'src', 'words', 'data', 'frequency.json');
const outWordnet = path.join(root, 'public', 'wordnet');

async function ensureFrequency() {
  if (fs.existsSync(outFreq) && JSON.parse(fs.readFileSync(outFreq, 'utf8')).length >= 50000) {
    console.log('frequency.json already present');
    return;
  }
  const url = 'https://cdn.jsdelivr.net/gh/hermitdave/FrequencyWords@master/content/2018/en/en_50k.txt';
  console.log('downloading', url);
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`frequency download failed: ${resp.status}`);
  const text = await resp.text();
  const words = [];
  const seen = new Set();
  for (const line of text.split('\n')) {
    const w = line.trim().split(/\s+/)[0];
    if (!w || !/^[a-z][a-z'-]*$/.test(w)) continue;
    if (seen.has(w)) continue;
    seen.add(w);
    words.push(w);
    if (words.length >= 50000) break;
  }
  fs.mkdirSync(path.dirname(outFreq), { recursive: true });
  fs.writeFileSync(outFreq, JSON.stringify(words));
  console.log('wrote frequency.json', words.length, 'words');
}

function parseData(file, pos) {
  const map = new Map(); // offset -> { pos, def, ex }
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  for (const line of lines) {
    if (!line || line.startsWith(' ')) continue;
    const bar = line.indexOf('|');
    if (bar < 0) continue;
    const head = line.slice(0, bar).trim();
    const gloss = line.slice(bar + 1).trim();
    const offset = head.slice(0, 8);
    let definition = gloss;
    let example = '';
    const quote = gloss.indexOf('"');
    if (quote >= 0) {
      definition = gloss.slice(0, quote).replace(/[;,]\s*$/, '').trim();
      const end = gloss.indexOf('"', quote + 1);
      example = gloss.slice(quote + 1, end > quote ? end : undefined).trim();
    }
    definition = definition.replace(/\s+/g, ' ').replace(/\s*;\s*$/, '').trim();
    if (!definition) continue;
    map.set(offset, { pos, def: definition, ex: example });
  }
  return map;
}

function parseIndex(file, pos, dataMap, out) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  for (const line of lines) {
    if (!line || line.startsWith(' ') || line.startsWith('#')) continue;
    const parts = line.trim().split(/\s+/);
    if (parts.length < 6) continue;
    const lemma = parts[0];
    if (!/^[a-z][a-z-]*$/.test(lemma)) continue;
    const offsets = parts.slice(6).filter((p) => /^\d{8}$/.test(p));
    if (!offsets.length) continue;
    const senses = [];
    for (const off of offsets.slice(0, 2)) {
      const d = dataMap.get(off);
      if (d) senses.push([d.pos, d.def, d.ex]);
    }
    if (!senses.length) continue;
    if (!out.has(lemma)) out.set(lemma, senses);
    else out.get(lemma).push(...senses.slice(0, 1));
  }
}

async function buildWordnet() {
  if (fs.existsSync(outWordnet) && fs.readdirSync(outWordnet).length >= 26) {
    const total = fs.readdirSync(outWordnet).reduce((n, f) => n + fs.statSync(path.join(outWordnet, f)).size, 0);
    if (total > 5_000_000) { console.log('wordnet shards already present'); return; }
  }
  const all = new Map();
  const sets = [
    ['data.noun', 'index.noun', 'n'],
    ['data.verb', 'index.verb', 'v'],
    ['data.adj', 'index.adj', 'a'],
    ['data.adv', 'index.adv', 'r'],
  ];
  for (const [dataFile, indexFile, pos] of sets) {
    console.log('parsing', indexFile);
    const dataMap = parseData(path.join(dictDir, dataFile), pos);
    parseIndex(path.join(dictDir, indexFile), pos, dataMap, all);
  }
  fs.mkdirSync(outWordnet, { recursive: true });
  const shards = new Map();
  for (const [word, senses] of all) {
    const letter = word[0];
    if (!shards.has(letter)) shards.set(letter, {});
    shards.get(letter)[word] = senses.slice(0, 2);
  }
  let total = 0;
  for (const [letter, obj] of shards) {
    const json = JSON.stringify(obj);
    fs.writeFileSync(path.join(outWordnet, `${letter}.json`), json);
    total += json.length;
  }
  console.log('wordnet lemmas:', all.size, 'bytes:', total);
}

await ensureFrequency();
await buildWordnet();
console.log('done');
