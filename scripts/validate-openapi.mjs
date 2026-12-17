import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const specPath = resolve(process.cwd(), 'docs/openapi.yaml');
const text = readFileSync(specPath, 'utf8');
const lines = text.split(/\r?\n/);

const tabLines = [];
lines.forEach((line, idx) => {
  if (line.includes('\t')) tabLines.push(idx + 1);
});
if (tabLines.length > 0) {
  throw new Error(`Found tab indentation in docs/openapi.yaml at lines: ${tabLines.join(', ')}`);
}

const compIdx = text.indexOf('\ncomponents:');
if (compIdx === -1) throw new Error('Missing components section in docs/openapi.yaml');

const sections = {};
let currentSection = null;
for (const line of text.slice(compIdx).split(/\r?\n/).slice(1)) {
  const secMatch = line.match(/^  ([a-zA-Z0-9_]+):\s*$/);
  if (secMatch) {
    currentSection = secMatch[1];
    sections[currentSection] = new Set();
    continue;
  }
  if (currentSection) {
    const itemMatch = line.match(/^    ([a-zA-Z0-9_]+):\s*/);
    if (itemMatch) sections[currentSection].add(itemMatch[1]);
  }
}

const refMatches = [...text.matchAll(/\$ref:\s*['"]?(#\/components\/([^/]+)\/([^'"\s]+))/g)];
const missingRefs = refMatches
  .filter(([, , sec, name]) => !sections[sec]?.has(name))
  .map(([full]) => full);

if (missingRefs.length > 0) {
  throw new Error(`Unresolved OpenAPI $ref(s): ${missingRefs.join(', ')}`);
}

const opIds = [...text.matchAll(/^\s+operationId:\s*(\S+)/gm)].map((m) => m[1]);
const dupOps = opIds.filter((id, idx) => opIds.indexOf(id) !== idx);
if (dupOps.length > 0) {
  throw new Error(`Duplicate operationId(s): ${[...new Set(dupOps)].join(', ')}`);
}

console.log(
  `OpenAPI spec OK (${opIds.length} operations, ${refMatches.length} $refs verified).`
);
