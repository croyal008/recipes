# Recipes

A clean, personal recipe box for your iPhone. Save recipes from websites, from photos of cookbook
pages or handwritten cards, from pasted text, or type them in. Everything is stored on your phone.

## What it does

- **Library:** recipes grouped by category, with search across titles, tags and ingredients,
  favorites, and sorting (recently added, A to Z, most cooked, quickest).
- **Recipe page:** photo, times, an ingredients checklist that scales with the servings, numbered
  steps you can tick off, notes and the original link.
- **Cook mode:** one step at a time in large type, swipe between steps, ingredients one tap away,
  and the screen stays on.
- **Photos:** take or choose a photo for any recipe, from the recipe page (••• → Change photo) or
  the edit screen.
- **Your categories:** rename, add or reorder them in Settings.
- **Backup:** Settings → Save a backup makes one file with all recipes and photos. Save it to Files
  or your NAS. Restore from a backup brings it back on any device.

## Importing

| From | How it works |
| --- | --- |
| Website | Most recipe sites include the recipe in a standard format (schema.org), so it comes in clean, without the ads or the life story. |
| Photos | Free text recognition runs on your phone (Tesseract). Pick several photos for a recipe that spans pages. |
| Text | Paste from a note, message or email; it's sorted into ingredients and steps. |
| Manual | One ingredient per line; a blank line between steps. A line ending in `:` is a group heading, like `For the sauce:`. |

Every import opens on a review screen first, so you can fix anything before saving.

### Smart import with Claude (optional)

Add an Anthropic API key in **Settings → Smart import** and Claude reads photos, handwriting, pasted
text and websites without the standard format. It's much better with messy cookbook pages and
handwriting. Each import costs a few cents (Claude Opus 5.5). Create a key at
[console.anthropic.com](https://console.anthropic.com). The key is stored only on your phone.

### Sites that block imports: the Copy Recipe shortcut

Some big sites (Martha Stewart, Allrecipes and other Dotdash Meredith sites) block every outside
service from reading their pages. Safari can still read them, so a small Shortcut copies the
recipe from the page you're looking at:

1. iPhone **Settings → Apps → Shortcuts → Advanced** → turn on **Allow Running Scripts**.
2. In the **Shortcuts** app, tap **+**, name it **Copy Recipe**.
3. Add **Run JavaScript on Web Page**, and replace its script with:

   ```js
   var ld = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(function (s) { return s.textContent; });
   var hasRecipe = ld.some(function (t) { return /"Recipe"/.test(t); });
   completion('SCRAPS:' + JSON.stringify({ url: location.href, title: document.title, ld: ld, text: hasRecipe ? '' : document.body.innerText.slice(0, 50000) }));
   ```
4. Add **Copy to Clipboard** below it.
5. Tap the **ⓘ** (or the shortcut's settings) and turn on **Show in Share Sheet**.
   Set it to receive **Safari web pages**.

To use it: in Safari, tap **Share → Copy Recipe**, then in Recipes tap **+ → Paste text → Paste
from clipboard**.

### If website imports stop working

Browsers block one website from reading another, so pages are fetched through a free public relay.
If those relays go down, deploy your own in a couple of minutes with
[relay/worker.js](relay/worker.js) on Cloudflare's free plan, and paste its address in
**Settings → Advanced**.

## Sync (keeps your recipes safe)

Recipes live on the phone, inside the Home Screen app. Deleting the icon deletes them, so turn on
sync: every change is saved to a **private** GitHub repository of yours, and a fresh install pulls
everything back. Nothing personal is stored in this public app repository.

1. Create a **private** repository, e.g. `scraps-data` (tick **Add a README**).
2. Create a token at **GitHub → Settings → Developer settings → Fine-grained tokens → Generate
   new token**. Repository access: **Only select repositories → scraps-data**. Permissions:
   **Contents → Read and write**. Set the expiration as long as you like.
3. In Recipes: **Settings → Sync**, enter `your-name/scraps-data` and paste the token.

It syncs when the app opens and after every change. Each recipe is a file in `recipes/`, photos are
in `photos/`, and GitHub keeps the full history, so even a deleted recipe can be brought back.

## One-time setup

1. **Turn on the website:** Settings → Pages → Deploy from a branch → **main**, folder **/docs** → Save.
2. **Put it on your iPhone:** open `https://croyal008.github.io/recipes/` in **Safari**, tap
   **Share → Add to Home Screen → Add**.

Use the Home Screen app rather than a Safari tab: iOS keeps an installed app's data, but may clear
a website's data after weeks without a visit. Save a backup now and then either way.

## How it's built

A plain web app in `docs/` (no build step), served by GitHub Pages. Recipes live in the browser's
IndexedDB on the device. `docs/vendor/` holds Tesseract.js (text recognition, loaded only when you
import a photo) and the Anthropic SDK.
