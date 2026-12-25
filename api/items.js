import {
  listItems, updateItems, addItem, deleteItem,
  renameGroup, moveGroup, deleteGroup, moveItemToGroup,
} from '../lib/store.js';
import { AISLES } from '../lib/aisles.js';
import { endpoint, readBody, send } from '../lib/http.js';

// Single endpoint:
//   GET    /api/items            -> { items, aisles }
//   POST   /api/items            { name, homeGroup, aisle?, yellow?, red? } -> { item }
//   POST   /api/items            { name, urgentOnly: true } -> { item }  (Urgent tab only, deleted once bought)
//   PATCH  /api/items            { id | ids, yellow?, red?, bought?, name?, aisle? } -> { items }
//   DELETE /api/items?id=123     -> { ok }
// Categories (Simcha's headings):
//   PATCH  /api/items  { renameGroup: { from, to } }        -> { items }  (all items)
//   PATCH  /api/items  { moveGroup: { name, direction } }   -> { items }  (direction 'up' | 'down')
//   PATCH  /api/items  { id, homeGroup }                     -> { items }  (move item to end of that category)
//   DELETE /api/items?group=Name                             -> { items }  (deletes the category and its items)
export default endpoint(async (req, res, url) => {
  switch (req.method) {
    case 'GET':
      return send(res, 200, { items: await listItems(), aisles: AISLES });
    case 'POST':
      return send(res, 201, { item: await addItem(await readBody(req)) });
    case 'PATCH': {
      const { id, ids, renameGroup: rename, moveGroup: move, homeGroup, ...patch } = await readBody(req);
      if (rename) return send(res, 200, { items: await renameGroup(rename.from, rename.to) });
      if (move) return send(res, 200, { items: await moveGroup(move.name, move.direction) });
      let items = [];
      if (homeGroup !== undefined) items = await moveItemToGroup(id, homeGroup);
      if (Object.keys(patch).length) items = await updateItems(ids ?? id, patch);
      return send(res, 200, { items });
    }
    case 'DELETE':
      if (url.searchParams.has('group')) {
        return send(res, 200, { items: await deleteGroup(url.searchParams.get('group')) });
      }
      await deleteItem(url.searchParams.get('id'));
      return send(res, 200, { ok: true });
    default:
      return send(res, 405, { error: 'Method not allowed' });
  }
});
