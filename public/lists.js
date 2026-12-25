// Pure list logic shared by the app and the tests.

// Item List: Simcha's groups in file order. Never re-sorted by ticks.
// Items typed on the Urgent tab (urgentOnly) aren't part of it.
export function homeGroups(items) {
  const sorted = items.filter((i) => !i.urgentOnly).sort((a, b) => a.homeOrder - b.homeOrder || a.id - b.id);
  const groups = [];
  for (const it of sorted) {
    let g = groups[groups.length - 1];
    if (!g || g.name !== it.homeGroup) {
      // A group can only appear once even if orders interleave oddly.
      g = groups.find((x) => x.name === it.homeGroup);
      if (!g) groups.push((g = { name: it.homeGroup, items: [] }));
    }
    g.items.push(it);
  }
  return groups;
}

// Shopping List: yellow items, by aisle in walking order; empty aisles hidden.
// Within an aisle, items keep Simcha's order.
export function shoppingSections(items, aisles) {
  const yellow = items.filter((i) => i.yellow).sort((a, b) => a.homeOrder - b.homeOrder);
  return aisles
    .map((aisle) => ({
      aisle,
      items: yellow.filter((i) => (aisles.includes(i.aisle) ? i.aisle : 'Other') === aisle),
    }))
    .filter((s) => s.items.length);
}

// Urgent List: red items, oldest first.
export function urgentItems(items) {
  return items
    .filter((i) => i.red)
    .sort((a, b) => new Date(a.redAddedAt) - new Date(b.redAddedAt) || a.id - b.id);
}
