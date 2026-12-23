# 🛒 Household Shopping List

A simple, mobile-first shopping list for two phones. Plain HTML/JS frontend, one Vercel API function, and Neon Postgres.

- **Items**: Simcha's list in her exact order. A yellow box adds an item to the next shop and a red box marks it urgent.
- **Shopping**: yellow items grouped by supermarket section, in the order we walk through the shop. Tap an item to strike it through, then **Finish shop** clears the struck-through items.
- **Urgent**: red items, oldest first. Tap **Bought** when done. You can also send the list by SMS using the phone's own messaging app.

## Files

| Path | What it is |
|---|---|
| `items.txt` | The master list. Used **once** to fill an empty database. After that, edit items in the app (Items → Edit). |
| `lib/aisles.js` | Supermarket sections (walking order) and the keyword rules for guessing an item's section. |
| `lib/parse.js` | Reads `items.txt`. A line starting with `•` is a heading; every other line is an item. |
| `lib/store.js` | Database queries (create the table, seed, list, update, add, delete). |
| `api/items.js` | The only API endpoint, protected by the household passcode. |
| `api/feedback.js`, `lib/feedback.js` | Voice/typed feedback notes, transcribed with OpenAI. |
| `api/voice-list.js`, `lib/voicelist.js` | Texts a spoken shopping list to Natanel with Twilio. |
| `feedback/REPORT.md` | Feedback report, written by Claude when the bugs are pulled. |
| `public/` | The app: `index.html`, `app.js`, `style.css`, PWA manifest, service worker and icons. |

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000, passcode 1234, data stored in ./.local-db
npm test           # unit tests (in-memory Postgres)
npm run test:e2e   # browser test with two "phones" (needs Playwright)
npm run aisles     # print every item in items.txt with its guessed section
```

Locally the app uses PGlite (Postgres running in-process), so no database setup is needed.
To start over from `items.txt`, delete the `.local-db` folder.

## Deploy (Vercel + Neon, free tiers)

1. **Neon**: create a project at neon.tech and copy its connection string (`postgresql://…`).
2. **Vercel**: at vercel.com → Add New → Project, import this GitHub repo, and keep the defaults (Framework: *Other*, no build command).
3. In the Vercel project → Settings → Environment Variables, add:
   - `DATABASE_URL`: the Neon connection string
   - `HOUSEHOLD_PASSCODE`: the passcode you'll both type once on your phones
4. Redeploy. The first time the app is opened, it creates the table and loads `items.txt`.
5. On each phone, open the site and add it to the home screen. On iPhone: Safari → Share → *Add to Home Screen*. On Android: Chrome → ⋮ → *Install app*.

## Feedback (voice notes)

- The yellow 🎙 button (bottom right) records a voice note with a live overlay; the words appear as you speak (phone speech recognition). Tap ■ to stop, fix the words (OpenAI's transcript replaces the live words unless you've started editing), then send. If the phone can't record, it opens as a text box.
- Pressing send saves the note straight into the `feedback` table: time, device (e.g. "iPhone · Safari"), the audio, OpenAI's transcript and the edited text. Status goes `new` → `reported` → `done`.
- Transcription uses `OPENAI_API_KEY` and `TRANSCRIBE_MODEL` (set in Vercel). Without a key the audio is still saved.
- To fix things, ask Claude to "pull the bugs": it reads new notes from the database (Neon connector), writes them into `feedback/REPORT.md`, and works through them.

## Voice list (texted to Natanel)

**🎙 Send list** (top of Items and Shopping) records a shopping list. Tapping send turns it into words and texts it, one item per line. If the text fails, the words stay on screen to try again. It doesn't tick anything in the app.

Set these in Vercel (Production), then redeploy:

- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`: from the Twilio console
- `TWILIO_FROM`: the Twilio number, e.g. `+12295550100`
- `SMS_TO`: the phone that gets the lists, e.g. `+972541234567`

In the Twilio console, the recipient's country must be ticked under Messaging → Settings → Geo permissions (otherwise error 21408).

## Changing things

- **Supermarket sections**: edit `AISLES` in `lib/aisles.js` (the order there is the walking order).
- **Moving an item to a different section or category**: in the app, Items → Edit → tap the item.
- **Categories** (Simcha's headings): Items → Edit → tap a heading to rename, move up/down or delete it; **+ New category** at the bottom.
- **Reloading `items.txt` into a live database**: run `DELETE FROM items; DELETE FROM meta;` in the Neon SQL editor, then open the app. ⚠️ This clears all ticks.
