# YouTube Comment Search, Filter & Export

Search, filter & export YouTube comments, right under the video.

## Features

- 🔍 Search comments by text or author name
- ⚡️ Real-time filtering as you type
- 🎯 Highlights matching text
- 💬 Search within both top-level comments and replies
- 📊 Shows match count and hidden replies info
- 💾 Export comments to CSV (all loaded comments, or only your search results)
- 🌍 Ignores case, accents and Arabic diacritics; finds emoji

## Where it works

- ✅ Regular videos on `www.youtube.com/watch`, including when you open them from the home page, search or a channel without reloading
- ❌ Shorts, `m.youtube.com`, and live chat (not supported)

## Installation

1. Install from the [Chrome Web Store](https://chrome.google.com/webstore/detail/bmmgpdofikmglfgcgnhpmpbekankhfim)
2. Navigate to any YouTube video
3. Look for the search bar above the comments section
4. Start searching!

## Usage

1. Go to any YouTube video page
2. Scroll down to the comments section
3. Use the search bar to filter comments
4. Results will update in real-time as you type
5. Matching text will be highlighted
6. The counter will show how many comments matched your search

## Technical Details

- Built with vanilla JavaScript
- Uses Chrome Extension Manifest V3
- Dynamically injects UI into YouTube's comment section
- Preserves YouTube's native styling and functionality
- Handles dynamic comment loading and YouTube's in-app navigation
- Highlights with the CSS Custom Highlight API (Chrome 105+), so YouTube's page is never rewritten

## Privacy

This extension:
- Does not collect any user data
- Only asks for `activeTab` (so the popup can tell whether you're on a video) plus access to www.youtube.com for the search box
- Works entirely client-side
- Does not make any external network requests

## Support

If you encounter any issues or have suggestions:
- Rate the extension on the Chrome Web Store
- Check if comments are fully loaded before searching
- Try refreshing the page if search bar doesn't appear

## Development

- `content/content.js`: search box, filtering and navigation handling. Every YouTube selector is in `SELECTORS` at the top of the file. Set `DEBUG = true` there to log to the page console.
- `content/text-match.js`: text folding, matching and highlight ranges.
- `content/export.js`: CSV building (quoting, UTF-8 BOM, formula-injection guard) and file names.
- `store/`: Web Store listing text and screenshots. Regenerate screenshots with `SCREENSHOTS=1 npx playwright test tests/store-screenshots.spec.js`.
- `npm install`, then `npm run test:unit`, `npm run test:e2e`, `npm run lint`, and `npm run build` (writes the store zip to `dist/`).
- Manual checks are in [TESTING.md](TESTING.md). Known issues and history are in [AUDIT.md](AUDIT.md).

## License

MIT License - feel free to modify and reuse this code as you see fit.
