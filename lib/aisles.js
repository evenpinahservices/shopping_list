// Supermarket sections, in the order we walk through the shop.
export const AISLES = [
  'Fruit & Vegetables',
  'Drinks',
  'Bread & Bakery',
  'Meat, Chicken & Fish',
  'Frozen Vegetables & Fruit',
  'Dairy & Eggs',
  'Cereals',
  'Cleaning & Household',
  'Farm & Baby', // toiletries, baby, pharmacy
  'Kitchen Disposables',
  'Snacks & Sweets',
  'Biscuits & Wafers',
  'Pantry',
  'Canned Goods',
  'Other',
];

// Exact phrases that beat every keyword rule below.
const PHRASES = {
  'peanut butter': 'Pantry',
  'chocolate sprea': 'Pantry',
  'corn flakes': 'Cereals',
  'corn schnitzel': 'Meat, Chicken & Fish',
  'olive oil': 'Pantry',
  'cream cheese': 'Dairy & Eggs',
  'bin bag': 'Cleaning & Household',
  'baking paper': 'Kitchen Disposables',
  'water bottle': 'Drinks',
};

// Keyword rules, checked in order: first match wins. Add words (English or Hebrew) to improve guesses.
const RULES = [
  ['Kitchen Disposables', ['foil', 'אלומיניום', 'sandwich bag', 'cling', 'ניילון נצמד', 'plastic', 'חד פעמי', 'חד-פעמי', 'cups', 'כוסות', 'plates', 'צלחות', 'cutlery', 'forks', 'מזלגות', 'knives', 'napkin', 'מפיות', 'containers', 'disposable', 'disposables']],
  ['Cleaning & Household', ['detergent', 'washing', 'liquid', 'fairy', 'softener', 'spray', 'stain', 'soap', 'סבון', 'bleach', 'אקונומיקה', 'cleaner', 'cleaning', 'ניקוי', 'toilet', 'נייר טואלט', 'tissue', 'טישו', 'sopalin', 'kitchen roll', 'sponge', 'ספוג', 'כביסה', 'lighting', 'wicks', 'wiks', 'matches', 'candle', 'נרות']],
  ['Farm & Baby', ['nappy', 'nappies', 'diaper', 'חיתולים', 'wipes', 'מגבונים', 'shampoo', 'שמפו', 'shower gel', 'conditioner', 'מרכך', 'toothpaste', 'toothbrush', 'משחת שיניים', 'floss', 'flosets', 'deodorant', 'סבון גוף', 'baby', 'תינוק', 'pharm', 'farm', 'pharmacy', 'plasters', 'paracetamol', 'vitamins']],
  ['Canned Goods', ['can', 'canned', 'tin', 'tinned', 'שימורים', 'tuna', 'טונה', 'corn', 'תירס', 'chickpea', 'חומוס', 'beans', 'שעועית', 'tomato paste', 'רסק', 'crushed tomatoes', 'shakshuka', 'שקשוקה', 'pickle', 'חמוצים', 'olives', 'זיתים']],
  ['Frozen Vegetables & Fruit', ['frozen', 'קפוא', 'קפואה', 'קפואים', 'onion rings']],
  ['Biscuits & Wafers', ['biscuit', 'ביסקוויט', 'cookie', 'עוגיות', 'wafer', 'ופל', 'ופלים']],
  ['Snacks & Sweets', ['crisps', 'chips', 'bamba', 'במבה', 'bisli', 'ביסלי', 'chocolate', 'שוקולד', 'sweet', 'sweets', 'candy', 'ממתקים', 'popcorn', 'pretzel', 'בייגלה', 'snack', 'snacks', 'חטיף', 'hatif']],
  ['Cereals', ['cereal', 'דגני', 'cornflakes', 'קורנפלקס', 'granola', 'גרנולה', 'muesli', 'oats', 'שיבולת שועל', 'cheerios']],
  ['Dairy & Eggs', ['milk', 'חלב', 'cheese', 'גבינה', 'cottage', 'קוטג', 'bulgarit', 'בולגרית', 'yogurt', 'yoghurt', 'יוגורט', 'egg', 'ביצים', 'butter', 'חמאה', 'cream', 'שמנת', 'labneh', 'לבנה', 'leben', 'מעדן', 'pudding']],
  ['Meat, Chicken & Fish', ['chicken', 'עוף', 'חזה', 'פרגית', 'meat', 'בשר', 'beef', 'mince', 'minced', 'טחון', 'steak', 'schnitzel', 'שניצל', 'tivol', 'tival', 'טבעול', 'fish', 'דג', 'salmon', 'סלמון', 'turkey', 'הודו', 'sausage', 'נקניק', 'hot dog', 'burger', 'המבורגר']],
  ['Bread & Bakery', ['bread', 'לחם', 'roll', 'לחמני', 'pitta', 'pita', 'פיתה', 'challah', 'חלה', 'crackers', 'קרקר', 'tortilla', 'טורטיה', 'wraps', 'bagel', 'baguette', 'באגט', 'cake', 'עוגה', 'פריכיות', 'rice cakes']],
  ['Drinks', ['juice', 'מיץ', 'water', 'מים', 'cola', 'קולה', 'soda', 'סודה', 'drink', 'drinks', 'משקה', 'wine', 'יין', 'beer', 'בירה', 'coffee', 'קפה', 'tea', 'תה', 'פטל']],
  ['Pantry', ['rice', 'אורז', 'pasta', 'פסטה', 'spaghetti', 'noodles', 'אטריות', 'flour', 'קמח', 'sugar', 'סוכר', 'salt', 'מלח', 'black pepper', 'spice', 'תבלין', 'paprika', 'cumin', 'lentils', 'עדשים', 'couscous', 'קוסקוס', 'quinoa', 'bulgur', 'burghul', 'בורגול', 'grains', 'oil', 'שמן', 'vinegar', 'חומץ', 'ketchup', 'mayonnaise', 'mayo', 'מיונז', 'tahini', 'thina', 'tahina', 'טחינה', 'honey', 'דבש', 'jam', 'ריבה', 'spread', 'ממרח', 'soy', 'soya', 'sauce', 'soup', 'מרק', 'breadcrumbs', 'פתיתים']],
  ['Fruit & Vegetables', ['tomato', 'עגבני', 'cucumber', 'מלפפון', 'onion', 'בצל', 'garlic', 'שום', 'potato', 'תפוחי אדמה', 'carrot', 'גזר', 'pepper', 'פלפל', 'fennel', 'שומר', 'lettuce', 'חסה', 'cabbage', 'כרוב', 'broccoli', 'cauliflower', 'apple', 'תפוח', 'banana', 'בננה', 'orange', 'תפוז', 'lemon', 'לימון', 'avocado', 'אבוקדו', 'grapes', 'ענבים', 'melon', 'watermelon', 'אבטיח', 'strawberry', 'strawberries', 'תות', 'nectarine', 'נקטרינה', 'peas', 'אפונה', 'zucchini', 'courgette', 'קישוא', 'aubergine', 'eggplant', 'חציל', 'mushroom', 'פטריות', 'parsley', 'coriander', 'dill', 'herbs', 'fruit', 'fruits', 'פירות', 'vegetables', 'veg', 'ירקות', 'sweet potato', 'בטטה', 'pear', 'peach', 'plum']],
];

// Matching rules:
//  - English: whole word, allowing a plural "s"/"es" ("tomato" matches "Tomatoes",
//    "water" does NOT match "Watermelon", "can" matches "Chickpeas (can)").
//  - Hebrew: a word starting with the keyword, optionally after a ה/ו prefix.
//  - Keywords with a space are matched as a phrase.
function matches(name, kw) {
  if (kw.includes(' ')) return name.includes(kw);
  if (/[֐-׿]/.test(kw)) {
    return name.split(/[^֐-׿"']+/).some(
      (w) => w.startsWith(kw) || (/^[הו]/.test(w) && w.slice(1).startsWith(kw)),
    );
  }
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z])${escaped}(e?s)?([^a-z]|$)`, 'i').test(name);
}

function guessFrom(text) {
  const n = String(text ?? '').toLowerCase();
  if (!n) return 'Other';
  for (const [phrase, aisle] of Object.entries(PHRASES)) if (n.includes(phrase)) return aisle;
  for (const [aisle, words] of RULES) {
    if (words.some((w) => matches(n, w.toLowerCase()))) return aisle;
  }
  return 'Other';
}

// Best guess from the item name, using its heading as context:
//  - under a "Tin Can" / "Frozen" heading the heading wins ("Crushed tomatoes" -> Canned Goods),
//    except frozen meat like Tival, which lives in the meat/fish section;
//  - otherwise the name decides, and the heading is the fallback ("1%" under "Milk" -> Dairy).
export function guessAisle(name, group = '') {
  const byName = guessFrom(name);
  const byGroup = guessFrom(group);
  if (byGroup === 'Canned Goods') return byGroup;
  if (byGroup === 'Frozen Vegetables & Fruit') return byName === 'Meat, Chicken & Fish' ? byName : byGroup;
  return byName !== 'Other' ? byName : byGroup;
}
