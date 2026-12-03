// Ghost's data source registry (data/sources.json): one place for every source's link, credit and snapshot.
// Build tools read their links from here (source(id)) and record what they read (stamp(id, snap)), so the Data
// Lineage tool can show each source's version / date / counts, and a fresh link is a one-line edit.
import fs from 'node:fs';
import path from 'node:path';

const FILE = path.join(import.meta.dirname, '..', '..', 'data', 'sources.json');
const load = () => JSON.parse(fs.readFileSync(FILE, 'utf8'));

export function source(id) {
  const s = load().sources[id];
  if (!s) throw new Error(`unknown source "${id}" in data/sources.json`);
  return s;
}

// Merge a snapshot into a source's `snap` (version, fetched date, counts...). Values are short facts only.
export function stamp(id, snap) {
  const reg = load();
  const s = reg.sources[id];
  if (!s) throw new Error(`unknown source "${id}" in data/sources.json`);
  s.snap = { ...(s.snap || {}), ...snap };
  fs.writeFileSync(FILE, JSON.stringify(reg, null, 2) + '\n');
}

export const today = () => new Date().toISOString().slice(0, 10);
