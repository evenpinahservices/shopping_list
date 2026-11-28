import { guessAisle } from './aisles.js';

// items.txt format (Simcha's style):
//   •Vegetables;        <- heading: starts with "•" (trailing ";" or ":" optional)
//   Cucumbers           <- item
//   Also accepted as headings: "## Heading", "**Heading**", or a line ending with ":".
//   A heading with no items under it (e.g. "•Egg") becomes a single item in its own group.
//   "# ..." lines are comments. Blank lines are ignored. "-", "*", "1." bullets are stripped from items.
export function parseItems(text) {
  const items = [];
  let group = 'General';
  let groupIsEmpty = false;
  const push = (name, homeGroup) =>
    items.push({ name, homeGroup, homeOrder: (items.length + 1) * 1000, aisle: guessAisle(name, homeGroup) });

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#(?!#)/.test(line)) continue; // comment
    const heading =
      line.match(/^•\s*(.+?)\s*[;:]?$/) ||
      line.match(/^##+\s*(.+?)\s*[;:]?$/) ||
      line.match(/^\*\*(.+?)\*\*[;:]?$/) ||
      line.match(/^(.+?)\s*[:]$/);
    if (heading) {
      if (groupIsEmpty) push(group, group);
      group = heading[1].trim();
      groupIsEmpty = true;
      continue;
    }
    const name = line.replace(/^([-*]|\d+[.)])\s+/, '').trim();
    if (!name) continue;
    push(name, group);
    groupIsEmpty = false;
  }
  if (groupIsEmpty) push(group, group);
  return items;
}
