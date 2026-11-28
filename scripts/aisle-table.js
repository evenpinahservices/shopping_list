// Prints every item from items.txt with its guessed aisle:  npm run aisles
import fs from 'node:fs';
import { parseItems } from '../lib/parse.js';

const items = parseItems(fs.readFileSync(process.argv[2] || 'items.txt', 'utf8'));
console.log('| # | Group | Item | Aisle |\n|---|---|---|---|');
items.forEach((it, i) => console.log(`| ${i + 1} | ${it.homeGroup} | ${it.name} | ${it.aisle} |`));
console.log(`\n${items.length} items in ${new Set(items.map((i) => i.homeGroup)).size} groups`);
