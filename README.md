# Church Music Sign-Up

A mobile-first progressive web app for the church music team. People open a link on their phone, pick their name, and tap to serve as **Piano**, **Guitar**, **Bass**, **Drums**, or **Singing**. The main screen is a scrollable **Sundays** list covering a rolling 4-month window from today. No app store, no personal login, and no build step.

This app is a sibling of [Church Music Planner](https://github.com/koebelsundries/church-music-planner): same parchment theme, dark mode, icons, and GitHub Pages hosting. Live sign-ups are stored in a free Google Sheet through a Google Apps Script web app.

## What the team sees

- Pick a name from the roster, or type a new name. The phone remembers it.
- Tap **Aa** in the header (or on the lock and name screens) to choose **Normal**, **Large**, or **Extra Large** text. The phone remembers that choice.
- The **Sundays** tab shows a vertical list of upcoming Sundays, plus any admin-added special dates and practices, from today through 4 calendar months ahead. Month pills (**All** plus each month in that window) filter the list. Saved dates outside the window stay in Google Sheets and simply stay hidden until they enter the window.
- Above the list, a notice says: Practices are Friday evenings at 5:00 PM at the church (if practice time changes, Donny will reach out). Sunday morning practice at 8:30 AM.
- Each Sunday card has a date box on the left and one-tap role chips on the right for Piano, Guitar, Bass, Drums, and Singing. Tap an open chip to sign up, or tap your own chip to cancel. Multi-slot roles show who is signed up and the slot count, such as `Singing: Sarah (1/2) +`.
- Admin sees an **Edit sign-ups** switch under the name bar. It starts **off**, so the Sundays list stays as clean as a regular member’s view. Turn it **on** to show a **Remove [Name]** button on each signed-up person. Tapping Remove asks for confirmation, then removes that sign-up. The phone remembers the switch. Regular team members never see the switch or the Remove buttons. Admin can still sign themselves up or cancel their own chips while the switch is off.
- Optional special services and practice dates appear only when an admin adds them. Practices show the weekday in the date box and the time and label on the card.
- Admin can set, edit, or clear a custom title on any regular Sunday, such as **Communion Sunday**. That title is stored on the existing `Dates` tab through the current `addDate` / `removeDate` actions, so `Code.gs` does not need to be re-pasted.
- Right below the calendar, **Song of the Month** shows the current title, an optional note, and a clickable link when a full `http://` or `https://` URL is set. The link opens in a new tab.
- Each Sunday / service date can include a **Setlist**. If Donny has pasted setlist text, **♪ View Setlist** opens it with the original line breaks, and any `http://` or `https://` song links are clickable and open in a new tab. If a setlist PDF is attached, the detail view shows a **View Setlist PDF** button and the filename.
- **Suggest a Song** sits on the same main screen. Anyone can send a title plus an optional note (artist, hymnal number, or Sunday) and an optional `http://` or `https://` link (YouTube, Spotify, or sheet music). The suggestion is tagged with the selected name. Team members get a confirmation after they submit. Only admin sees the submitted suggestions list, including clickable links.
- **My Dates** and **Team Roster** stay one tap away so the music director can scan upcoming Sunday coverage.
- One person can take more than one role on the same day.

The app is connected to the live Google Apps Script backend. Opening it asks for the team or admin passcode, then loads the shared roster from Google Sheets. Leave `APPS_SCRIPT_URL` blank in `index.html` only if you want **Preview / Demo Mode** with sample Sundays, one sample practice, a sample Song of the Month, a sample setlist, song suggestions, and names stored only on that device. Demo Mode includes a **Member view** / **Admin view** toggle. In Admin view, **Edit sign-ups** starts off and can be turned on to show Remove buttons. Admin can paste setlist text and upload a PDF in Demo Mode without Google Sheets.

## Role capacity per Sunday

These limits are enforced in the app and again in Apps Script while the script lock is held:

| Role | People per Sunday |
|------|-------------------|
| Piano | 1 |
| Guitar | 1 |
| Bass | 1 |
| Drums | 1 |
| Singing | 2 |

If Piano, Guitar, Bass, or Drums is already taken, the panel shows **Filled by [Name]** and another team member cannot claim that slot. The person who signed up can cancel to reopen it. Admin can remove any sign-up after a confirmation prompt, once **Edit sign-ups** is turned on.

Soundboard is no longer an active role. If the `Signups` tab still has leftover `Soundboard` rows, the app and Apps Script ignore them so the Sundays list stays usable.

If two phones try to take the last open slot at the same time, Apps Script returns `{ "ok": false, "error": "slot_taken", "takenBy": "..." }` and the app refreshes the roster with a short notice.

## Setup (about 10 minutes)

### 1. Create the Google Sheet and paste the script

1. Go to [Google Sheets](https://sheets.google.com) and create a blank spreadsheet. Name it something like `Church Music Sign-Up`.
2. Open **Extensions → Apps Script**.
3. Delete the starter `Code.gs` contents.
4. Paste the full contents of [`google-apps-script/Code.gs`](google-apps-script/Code.gs) from this repository.
5. Near the top of `Code.gs`, change both passcodes:

   ```javascript
   const TEAM_PASSCODE = "CHANGE_ME";
   const ADMIN_PASSCODE = "CHANGE_ADMIN";
   ```

   Replace `CHANGE_ME` with the passcode the music team will share. Replace `CHANGE_ADMIN` with a different passcode for Donny. Save the project (disk icon).

   Optional: instead of editing the constants, open **Project Settings → Script Properties** and add `TEAM_PASSCODE` and `ADMIN_PASSCODE`. A Script Property overrides the matching constant.

6. In the Apps Script toolbar, choose the `setup` function and click **Run**. Approve the permissions Google asks for, including Google Drive access. This creates the `Signups`, `Dates`, `Roster`, `SongSuggestions`, `Settings`, and `Setlists` tabs, and it creates a Drive folder named `Church Music Setlists` for uploaded setlist PDFs.

### 2. Deploy as a Web App

1. Click **Deploy → New deployment**.
2. Click the gear next to **Select type** and choose **Web app**.
3. Set:
   - **Execute as:** Me
   - **Who has access:** Anyone
4. Click **Deploy**, authorize again if asked, and copy the **Web app URL**. When you run `setup` or deploy the Web App, Google asks once for Google Drive permission so Apps Script can store uploaded setlist PDFs in the `Church Music Setlists` folder. The Web App URL looks like:

   `https://script.google.com/macros/s/XXXXXXXX/exec`

Use the `/exec` URL, not the `/dev` test URL.

### 3. Paste the Web App URL into the app

Open `index.html` and find this clearly marked line near the top:

```javascript
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbykEwIUkoAI-kI6QHCeGUnGc-SDOtyyEuAOVl0JP8kQfo9UIlFykZlM67zUShZhIVbPrw/exec";
```

That is the live Web App URL. If you deploy a new Apps Script project, paste the new `/exec` URL between the quotes and bump `CACHE_NAME` in `sw.js`. Every phone that opens the GitHub Pages link talks to the same sheet.

The in-app setup screen can also store a URL on **one** device for testing. That does not configure anyone else's phone. Production should use the constant in `index.html`.

### 4. Enable GitHub Pages

1. Push this repository to GitHub.
2. Open **Settings → Pages**.
3. Set **Source** to **Deploy from a branch**, branch `main`, folder `/` (root).
4. After a minute the app is live at `https://yourusername.github.io/your-repo-name/`.

Share that link with the team. On iPhone or Android, use **Add to Home Screen** to install it like an app.

## Team and admin passcodes

Both passcodes live only in Apps Script. They are never stored in `index.html` or in the GitHub repository.

The unlock screen is the same for everyone:

- The team passcode unlocks the roster. Team members can sign up for open roles, cancel their own sign-ups, and suggest songs.
- The admin passcode unlocks the same roster and also shows an **Admin** badge. Admin can edit Song of the Month, add or remove special dates, edit each Sunday's setlist, and view submitted song suggestions. To remove someone else’s sign-up, turn on **Edit sign-ups**, then tap **Remove [Name]** and confirm.
- After a correct passcode, the phone remembers it.
- **Lock** in the header forgets the passcode on that phone.
- If you change a passcode, the next refresh returns `unauthorized`, the saved passcode is cleared, and the phone asks again.

To rotate a passcode later:

1. In Apps Script, change `TEAM_PASSCODE` or `ADMIN_PASSCODE`, **or** update the matching Script Property.
2. If you edited `Code.gs`, click **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. Script Property changes take effect without a new deployment.
3. Tell the team or admin the new passcode.

## Adding a practice or special date

Sundays are generated automatically for the rolling 4-month signup window. Extra dates stay optional, so the list stays focused on Sundays. The app does not create a weekly rehearsal series. Only admin can add or remove these dates in the app. Dates saved beyond the 4-month window stay in the sheet and appear once they fall inside the window.

Any of these work:

- In the app, unlock with the admin passcode and tap **Add Practice / Special Date**.
- Or add a row on the `Dates` tab:

| date | label | note | type | time |
|------|-------|------|------|------|
| 2026-12-24 | Christmas Eve | Candlelight service | service | 7:00 PM |
| 2026-12-26 | Christmas rehearsal | Meet in the sanctuary | practice | 6:00 PM |

`type` is `service` or `practice`. Older rows with only `date`, `label`, and `note` are treated as special services.

## Song of the Month

Donny can update the Song of the Month in either place:

- In the app, unlock with the admin passcode, tap **Edit** on the Song of the Month box, then save the title, link, and optional note.
- Or edit the `songOfTheMonth` row on the `Settings` tab:

| key | title | url | note | updatedAt |
|-----|-------|-----|------|-----------|
| songOfTheMonth | How Great Thou Art | https://www.youtube.com/watch?v=XXXXXXXXXXX | Hymn for this month | … |

The app shows a clickable link only when `url` starts with `http://` or `https://`. Leave `url` blank if there is no link yet.

## Sunday setlist (paste text + PDF)

Each Sunday / service date can have a setlist. Team members see it read-only. Only the admin passcode can change it, both in the app and in Apps Script.

- Unlock with the admin passcode, tap **Add setlist** or **Edit setlist** on a Sunday card, or open **Details** and tap **Edit Setlist**.
- Admin can also tap **Edit title** on a Sunday to add, change, or clear a custom title such as Communion Sunday.
- **Paste setlist text** into the textarea. A handy source is Church Music Planner → **Copy Text**. Save the text, or clear it.
- **Upload a PDF** with the file picker (`application/pdf`, up to 10 MB). Save the PDF, or remove it later.
- Pasted `http://` and `https://` links become clickable after the text is HTML-escaped, so copied song URLs open safely in a new tab.
- If a Sunday has neither pasted text nor a PDF, members see a quiet **Setlist not posted yet** note.

In live mode, Apps Script stores the setlist on the `Setlists` tab and saves uploaded PDFs in the owner's Google Drive folder `Church Music Setlists`. Each PDF is shared as anyone with the link can view, so the **View Setlist PDF** button can open it.

| date | text | pdfUrl | pdfFileId | pdfName | updatedAt |
|------|------|--------|-----------|---------|-----------|
| 2026-12-27 | 1. How Great Thou Art | https://drive.google.com/file/d/FILE_ID/view | FILE_ID | sunday-setlist.pdf | … |

`getRoster` returns `setlists` keyed by `date`, so every Sunday loads its setlist in the same request as the roster. The admin-only POST actions are `saveSetlistText`, `uploadSetlistPdf`, and `removeSetlistPdf`.

## Song suggestions

Team members submit suggestions from the **Suggest a Song** box. The form includes an optional link field. Only a full `http://` or `https://` URL is stored; other schemes such as `javascript:` are rejected. After a successful submit, the member sees a confirmation. The submitted list stays hidden from team members.

Admin sees the submitted suggestions, including clickable links that open in a new tab. Apps Script returns `songSuggestions` only when the caller is authenticated as admin. A team passcode still allows `suggestSong` writes, but `state` / `getRoster` responses include an empty `songSuggestions` array.

Each suggestion is stored on the `SongSuggestions` tab:

| id | song | note | suggestedBy | createdAt | url |
|----|------|------|-------------|-----------|-----|
| … | Great Is Thy Faithfulness | Hymnal 44 | Sarah | … | https://www.youtube.com/watch?v=XXXXXXXXXXX |

Older `SongSuggestions` sheets without a `url` column are migrated automatically. Existing rows keep a blank link.

The team or admin passcode is required to submit a suggestion. Reading the submitted list requires the admin passcode. Updating Song of the Month still requires the admin passcode.

## How Google Sheets sync works

The browser sends every read and write as a `POST` to the Web App URL with `Content-Type: text/plain;charset=utf-8` and `redirect: "follow"`. That avoids the CORS preflight that Google Apps Script does not answer. The passcode travels in the POST body, not in the URL.

The script checks the passcode on every `doGet` and `doPost`. A missing or wrong passcode returns `{ "ok": false, "error": "unauthorized" }` and does not return roster data or save changes. A matching admin passcode returns `isAdmin: true`. A matching team passcode returns `isAdmin: false`. Writes take a script lock so two people tapping at once do not overwrite each other or exceed a role's capacity.

`Signups` columns:

| date | role | name | updatedAt |
|------|------|------|-----------|
| 2026-12-27 | Piano | Donny | … |
| 2026-12-27 | Singing | Sarah | … |
| 2026-12-27 | Singing | Ruth | … |

`role` is `Piano`, `Guitar`, `Bass`, `Drums`, or `Singing`. After this change, paste the updated `Code.gs` into Apps Script and deploy a new version so the server drops Soundboard, keeps the Singing cap of 2, and continues to allow admin `removeSignup`. Leftover `Soundboard` rows on `Signups` are ignored.

`SongSuggestions` columns: `id`, `song`, `note`, `suggestedBy`, `createdAt`, `url`. `url` is optional. Team passcode responses omit `songSuggestions`; admin passcode responses include them.

`Settings` columns: `key`, `title`, `url`, `note`, `updatedAt`. The current Song of the Month lives on the `songOfTheMonth` row.

`Setlists` columns: `date`, `text`, `pdfUrl`, `pdfFileId`, `pdfName`, `updatedAt`.

## Files

| File | Description |
|------|-------------|
| `index.html` | The entire app: HTML, CSS, and JavaScript |
| `manifest.json` | PWA manifest |
| `sw.js` | Service worker for offline shell caching |
| `icon-192.png` | App icon (192×192) |
| `icon-512.png` | App icon (512×512) |
| `google-apps-script/Code.gs` | Google Sheets backend |

## Local preview

No build step. From this folder:

```bash
python3 -m http.server 8080
```

Open `http://localhost:8080`. With the live `APPS_SCRIPT_URL` set, the app asks for the team or admin passcode and talks to Google Sheets. Leave `APPS_SCRIPT_URL` blank only when you want Demo Mode: the Sundays list with month filters, one-tap role chips and capacity limits, optional practice dates, custom Sunday titles, Song of the Month, Sunday setlists (paste text and upload PDF), song suggestions, roster filters, Member vs Admin view, and a preview of the lock screen.

## License

For personal/church use.
