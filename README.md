# Seanic View

A self-hosted, invite-only personal comic book, comic strip, and magazine reader built with Node.js, TypeScript, Express, Drizzle ORM, SQLite (`@libsql/client`), React, Vite, and Tailwind CSS — designed to run 24/7 on Windows and be read seamlessly on desktop and mobile browsers.

## Screenshots

### Home & Library
![Seanic View Library](docs/screenshots/library.png)

### 12 Tactile Themes & Reader
![Seanic View Themes](docs/screenshots/themes.png)
![Seanic View Reader](docs/screenshots/reader.png)

## Features

- **100% Non-Destructive Library Scanner:** Indexes `.cbz` (ZIP), `.cbr` (RAR4/RAR5 via native `7z.exe`/`UnRAR.exe` fast-path with a recyclable WASM `node-unrar-js` worker fallback), and `.pdf` (official WASM `mupdf`) with magic-byte detection, natural page sorting, `ComicInfo.xml` parsing, and hybrid Series / Franchise grouping. Original files on disk are never modified, renamed, or deleted.
- **Flagship Comic, Strip & Magazine Reader:** Fast on-demand WebP streaming with LRU disk caching, lazy page-dimension probing, Smart Double-Page Spreads (with cover-offset toggle), 3-way reading modes (**Fit / Manual Zoom**, **Vertical Continuous Scroll**, and pure-`sharp` **Smart Panel Guided View**), server-side **Auto Margin-Trim**, 4 dark-room backdrops (`Dark`, `OLED`, `Sepia`, `Night Comfort`), instant CSS old-scan restoration filters (`Vintage Crisp / De-Yellow`, `High Contrast`), thumbnail filmstrip scrubber, bookmarks, and synced reading progress.
- **Discovery, Private Shelves & Metadata:** Home dashboard (*On Deck*, *Recently Added*, *Surprise Me*), strictly private Favorites, Want to Read, 1–5 Star Ratings, Manual & Smart Shelves, and an optional rate-limited metadata waterfall scraper (`ComicInfo.xml` → Metron API Token → Comic Vine API Key, automatically skipping Magazines).
- **Crossover Reading Lists & Credit-Page Auto-Skipper:** ComicRack/ComicBookLover `.cbl` XML importer with missing-issue tracking, manual linking, drag-and-drop reordering, Admin-shared read-only lists (with private per-user progress), and seamless cross-series reader continuity. On-demand perceptual `dHash` detector identifies recurring scan-group front/back credit pages so Admins can hide them non-destructively across the library.
- **Invite-Only Auth, 6-Theme Engine & Privacy-First Admin Dashboard:** First-time Admin setup, single-use invite links, Admin user CRUD with `token_version` session revocation on password reset/change, high-level aggregate friend activity stats (never exposing titles, bookmarks, ratings, or private shelves), and 6 per-user themes (`Modern Dark`, `Sewer Ooze`, `Fortress Navy`, `Web-Slinger`, `90s Mutant Gold`, and light `Sunday Funnies`).
- **Installable Mobile PWA & Offline Downloads:** Service worker app-shell precaching (zero caching of `/api/*` in Workbox CacheStorage), user-scoped IndexedDB offline downloads with throttled queues, storage meter, auto-remove after completion, offline reading across all 3 reader modes, and automatic reading-progress sync on reconnect.

---

## Quick Start

**Requirements:** Node.js 20+ (tested on Node 26 on Windows x64). Optional: [7-Zip](https://www.7-zip.org/) or WinRAR for faster `.cbr` extraction.

```powershell
npm install
npm run build
npm start
```

Open `http://localhost:3456` to create your first Administrator account, add your library folders in **Admin**, and click **Scan Now**.

For local development (hot-reloading API + Vite web server):

```powershell
npm run dev
```

---

## Running 24/7 on Windows

Use the included startup helper scripts (safe for spaces in folder paths):

- **Foreground / double-click:** Run `scripts\start-seanic-view.bat` (or `.\scripts\start-seanic-view.ps1`).
- **Auto-restarting background mode (with logging to `data\server.log`):**
  ```powershell
  powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\Projects\Seanic View\scripts\start-seanic-view.ps1" -KeepAlive
  ```
- **Start automatically with Windows (Task Scheduler):**
  1. Open **Task Scheduler** → **Create Task**.
  2. Set **Run whether user is logged on or not** (and check **Hidden** if desired).
  3. **Trigger:** *At startup*.
  4. **Action:** *Start a program* → Program: `powershell.exe`, Arguments:
     `-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\Projects\Seanic View\scripts\start-seanic-view.ps1" -KeepAlive`
  5. **Settings:** Uncheck *Stop the task if it runs longer than 3 days*.

---

## Remote Access via Tailscale Funnel (HTTPS)

Seanic View sets `trust proxy: 'loopback'` so `Secure` cookies and client IPs work cleanly behind Tailscale Funnel:

1. Install and sign in to [Tailscale](https://tailscale.com/) on your Windows PC and enable **HTTPS** + **Funnel** in your Tailscale admin console.
2. Start Seanic View on port `3456`, then run:
   ```powershell
   tailscale funnel --bg 3456
   ```
3. Copy your generated HTTPS URL (e.g., `https://my-pc.tail1234.ts.net`), open **Admin → Remote Sharing & Server Info** inside Seanic View, and save it as your **Public Base URL**. All invite links will now automatically copy with that public HTTPS origin so you can text them straight to friends.

To check or stop Funnel later:

```powershell
tailscale funnel status
tailscale funnel --https=443 off
```

---

## Installing as a Mobile App (PWA)

PWA installation and Service Worker offline support require **HTTPS** (such as your Tailscale Funnel URL; `localhost` also works for desktop testing).

- **iPhone / iPad (Safari):** Open your Seanic View URL in **Safari**, tap the **Share** button (square with arrow), choose **Add to Home Screen**, and tap **Add**.
- **Android / Desktop (Chrome / Edge):** Open **Account & Themes → Install App** and click **Install Seanic View** (or use the browser's **Install App** menu option).

Once installed, download issues from any Series or Reading List — or visit **Downloads** to manage storage and toggle **Auto-remove after I finish reading**.

---

## Configuration (Environment Variables)

See [.env.example](.env.example). All variables are optional:

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Network interface to bind |
| `PORT` | `3456` | HTTP port for API + built web UI |
| `DATA_DIR` | `./data` | Directory for SQLite DB, `.jwt-secret`, and WebP caches |
| `JWT_SECRET` | *(auto-generated)* | Override JWT signing & settings encryption secret |
| `COOKIE_SECURE` | *(auto via proxy)* | Set `true` or `false` to override `Secure` cookie detection |
| `PAGE_CACHE_MAX_MB` | `2048` | Max LRU disk cache size (MB) for rendered WebP pages |
