# Feedback report

Bugs and ideas sent from the app's 🎙 button. They're saved in the `feedback` table the moment they're sent.
When asked to "pull the bugs", Claude copies new notes here (status `new` → `reported`).
When one is fixed, it moves to **Done** and its status is set to `done`.

## Open

### #5 · 2026-11-29 · iPhone · Safari · small change: built on `claude/wizardly-wozniak-8bp8qw`
**Asked:** add things that aren't on the standard list (e.g. Doritos) straight onto the shopping list, yellow or red, by hand.
**Done:** the Shopping and Urgent tabs now have a **+ Add item** button at the bottom. It opens the usual Add dialog (name, category, section) and the new item goes straight onto that list (yellow or red). It's also saved on Items under the chosen category, so it can be ticked again next time. Test added in `test/features.test.js`. **+ Add** at the top of Items does the same without ticking anything. The category starts on “One off” if there is one.
**For Natanel:** if she wants one-off items that vanish after **Finish shop** and never appear on Items, that needs a new database column. Say if you want it.

### #2 · 2026-11-28 · Windows · Chrome · needs Natanel's decision
**Asked:** "Can we get any other more exciting emojis for the cheese, or not?"
**Status:** not built. 🧀 is the only cheese emoji there is. The emojis are part of the item names, so she can already change any of them in the app (Items → Edit → tap the item). Possible swaps: 🫕 (fondue), 🥪, 🍕, 🐄, or a different one per cheese (e.g. 🐐 for goat cheese). Decide whether you want me to suggest a set, or leave it to her to edit.

## Done

_Nothing yet._
