# Feedback report

Bugs and ideas sent from the app's 🎙 button. They're saved in the `feedback` table the moment they're sent.
When asked to "pull the bugs", Claude copies new notes here (status `new` → `reported`).
When one is fixed, it moves to **Done** and its status is set to `done`.

## Open

### #7 · 2026-12-25 · iPhone · Safari · built on `claude/practical-fermat-atebps`, not live yet
**Asked:** items added by hand on Urgent should be for Urgent only: no category, and not added to the main shopping list or the saved items.
**Done:** **+ Add item** on Urgent now asks only for a name. The item shows only on Urgent (on both phones, and in the SMS) and is deleted for good when it's ticked as bought. Adding from the Shopping tab still asks for a category and keeps the item on Items.

### #6 · 2026-12-18 · iPhone · Safari · built on `claude/practical-fermat-atebps`, not live yet
**Asked:** keep the search box frozen at the top of Items while scrolling.
**Done:** the title and search box stay at the top. Typing jumps to the first match.

### iPhone 6s screen · asked by Natanel 2026-12-25 · built on `claude/practical-fermat-atebps`, not live yet
**Asked:** everything should fit her iPhone 6s, without swiping sideways or up and down to reach buttons.
**Done:** boxes in the Add/Edit windows had 15px text, which makes an iPhone zoom in and stay zoomed; they're 17px now. Buttons no longer run off the side on narrow screens (Display Zoom). Pop-ups and the recording screen fit above the keyboard with their buttons in view. Checked in Chrome at iPhone 6s sizes, not on a real 6s.

### #2 · 2026-11-28 · Windows · Chrome · needs Natanel's decision
**Asked:** "Can we get any other more exciting emojis for the cheese, or not?"
**Status:** not built. 🧀 is the only cheese emoji there is. The emojis are part of the item names, so she can already change any of them in the app (Items → Edit → tap the item). Possible swaps: 🫕 (fondue), 🥪, 🍕, 🐄, or a different one per cheese (e.g. 🐐 for goat cheese). Decide whether you want me to suggest a set, or leave it to her to edit.

## Done

### #5 · 2026-11-29 · iPhone · Safari · live 2026-12-24
**Asked:** add things that aren't on the standard list (e.g. Doritos) straight onto the shopping list, yellow or red, by hand.
**Done:** the Shopping and Urgent tabs now have a **+ Add item** button at the bottom. It opens the usual Add dialog (name, category, section) and the new item goes straight onto that list (yellow or red; Urgent changed since, see #7). It's also saved on Items under the chosen category, so it can be ticked again next time. Test added in `test/features.test.js`. **+ Add** at the top of Items does the same without ticking anything. The category starts on “One off” if there is one.
**For Natanel:** if she wants one-off items that vanish after **Finish shop** and never appear on Items, that needs a new database column. Say if you want it.
