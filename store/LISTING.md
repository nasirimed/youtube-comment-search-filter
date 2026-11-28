# Chrome Web Store listing (v1.2.0)

Copy each field into the Developer Dashboard (Store listing tab). The **name** and **summary** come from `manifest.json`, so they update automatically with the upload. The detailed description, category, language and screenshots are entered in the dashboard.

## Name (manifest `name`, max 75)

```
YouTube Comment Search, Filter & Export
```

## Summary (manifest `description`, max 132)

```
Search, filter & export YouTube comments. Find any comment, reply or author instantly, highlight matches and save them as CSV.
```

## Detailed description

```
Search, filter & export YouTube comments, right under the video.

Type a word and see only the comments that mention it, with every match highlighted. Find what a specific person said, dig through thousands of replies, and save the results as a CSV file for a spreadsheet.

WHAT YOU CAN DO
• Search YouTube comments instantly. Results update as you type.
• Filter comments by any word, phrase, emoji or author name (@handle).
• See matches highlighted in the comment text, with links, timestamps and emoji left intact.
• Search inside replies. Expanded replies are filtered too, and the counter shows how many replies are still collapsed.
• Export comments to CSV: author, text, likes, date, reply count and a direct link to each comment. While searching, only the matches are exported.
• Search in any language. Accents and Arabic diacritics are ignored, so "cafe" finds "café" and "محمد" finds "مُحَمَّد".
• Use it in light or dark mode. It follows YouTube's own theme.
• Keep it as you browse. It resets for each new video, including when you click from the home page, search or a channel.

HOW TO USE IT
1. Open any YouTube video.
2. Scroll down to the comments. The search box appears under the comment count.
3. Type to filter. Press Enter to search immediately.
4. Click "Export CSV" to save what you see.

Tip: YouTube loads comments as you scroll. Search and export cover the comments loaded on the page, so scroll further to include more.

PRIVACY
• No data is collected, stored or sent anywhere.
• No accounts, no tracking, no ads.
• The only permission is "activeTab", used by the toolbar popup to tell whether you're on a video page.
• Open source: https://github.com/nasirimed/youtube-comment-search-filter

NOT SUPPORTED (YET)
YouTube Shorts, the mobile site (m.youtube.com) and live chat.

This extension is not affiliated with, endorsed by or sponsored by YouTube or Google.
```

## Other fields

- **Category:** Productivity → Tools (keep the current one if it differs)
- **Language:** English
- **Screenshots:** `store/screenshots/1-search.png` … `5-dark-mode.png` (1280×800, upload in this order)
- **Small promo tile:** `store/promo-tile-440x280.png` (440×280)
- **Marquee promo tile:** `store/marquee-1400x560.png` (1400×560)
- Both are 24-bit PNG with no alpha. Regenerate with `SCREENSHOTS=1 npx playwright test tests/store-promo.spec.js`

## What's new (for 1.2.0)

```
• NEW: Export comments to CSV, either all loaded comments or only your search results
• Works again on current YouTube, including when you open videos from the home page, search or channels
• Matches are highlighted without breaking links, timestamps or emoji
• Faster on videos with thousands of comments; expanded replies are filtered too
• Search ignores accents and Arabic diacritics, and finds emoji
• Readable in YouTube's dark mode
• Fewer permissions: no more "Read your browsing history"
```
