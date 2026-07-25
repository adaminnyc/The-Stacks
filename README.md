# The Stacks

A dependency-light, self-hosted browser for a Discogs record collection. It builds a static web app from public Discogs collection data and can optionally resolve records to direct Spotify album links.

The repository contains source code only: your collection export, prices, Spotify matches, credentials, and generated `app/data.js` remain local and are ignored by Git.

## Screenshots

### Browse the collection

![The Stacks Browse view showing a filterable grid of record sleeves, artist names, release years, pressing years, and labels.](docs/images/browse-grid.png)

### Explore collection insights

![The Stacks Insights view with collection summary cards and genre, style, and pressing-characteristic bar charts.](docs/images/insights.png)

### Inspect a record

![The Stacks record-detail modal for Funkadelic's Free Your Mind And Your Ass Will Follow, with pressing metadata, market information, tracklist, and Spotify and Discogs links.](docs/images/record-detail.png)

## Features

- Browse a cover grid with full-text search, filters, and sorting.
- Analyze artists, labels, genres, recording eras, collecting pace, and market-price floors.
- Distinguish original release year from the year of the owned pressing.
- Parse pressing traits such as 180g, 45 RPM, mono, gatefold, and limited edition.
- Open Discogs and Spotify links from each record.
- Keyboard navigation in Browse: arrow keys move card focus; Enter/Space opens details; Escape closes; Home/End jump to the first/last card.
- Static output: no application server, database, npm build step, or framework required.

## Requirements

- Python 3.10+ (standard library only for the data pipeline)
- Node.js 18+ and `jsdom` only to run the optional UI smoke tests
- A public Discogs username with a collection you can access
- Optional: Spotify Client ID and Client Secret for direct album links

## Quick start

```bash
git clone https://github.com/YOUR-ACCOUNT/the-stacks.git
cd the-stacks

# Create private local configuration.
cp .stacks.env.example .stacks.env
# Edit .stacks.env and set DISCOGS_USERNAME.

# Optional: direct Spotify album URLs instead of search fallbacks.
cp .spotify.env.example .spotify.env
# Edit .spotify.env and set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.

# Fetch, enrich, price, resolve Spotify links, build the app, and serve it.
./refresh.sh --serve
```

Open `http://YOUR-HOST:8412` in a browser. `refresh.sh --serve` binds to `0.0.0.0` by default; set `BIND=127.0.0.1` in `.stacks.env` to restrict it to the local machine.

> Python's built-in HTTP server has no authentication or TLS. Use it only on a trusted LAN, behind a reverse proxy, or through a private network such as Tailscale. Do not port-forward it directly to the internet.

## Configure Discogs

Set your public Discogs username in `.stacks.env`:

```bash
DISCOGS_USERNAME=your-discogs-username
BIND=0.0.0.0
```

The collection fetch uses Discogs's public collection endpoint:

```text
https://api.discogs.com/users/<username>/collection/folders/0/releases
```

If Discogs does not permit public access to the collection you want to use, make the collection public or adapt `fetch.py` to authenticate with your own Discogs token. Never commit that token.

## Configure Spotify (optional but recommended)

Without Spotify credentials, every record gets a safe Spotify search link. With credentials, `spotify.py` performs build-time matching and writes direct `open.spotify.com/album/...` links when it finds a confident match; uncertain records still use search links.

1. Create an application at <https://developer.spotify.com/dashboard>.
2. Copy its Client ID and Client Secret into your private `.spotify.env`:

```bash
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...
```

3. Run `./refresh.sh` or `python3 spotify.py && python3 build_data.py`.

Spotify uses the Client Credentials flow. The resolver is resumable, caches work in `spotify.json`, handles transient API failures, and stops cleanly when Spotify returns a long rate limit. Keep `.spotify.env` private; it is ignored by Git.

## Pipeline

`./refresh.sh` runs the following stages in order:

| Script | Purpose | Local output |
|---|---|---|
| `fetch.py` | Fetch the Discogs collection | `raw_collection.json` |
| `enrich.py` | Fetch Discogs master records for original year and tracklist | `masters.json` |
| `price.py` | Fetch release-level market and community statistics | `releases.json` |
| `spotify.py` | Resolve direct Spotify albums, if configured | `spotify.json` |
| `build_data.py` | Normalize data and generate the static app payload | `app/data.js` |

All outputs in the right column are generated locally and excluded from Git. The Discogs enrichment, pricing, and Spotify stages are resumable: a subsequent run only fetches entries missing from their cache.

### Spotify matching strategy

1. Strict release title + credited artist.
2. Canonical Discogs master title + credited artist if the strict pass fails.
3. Edition-cleaned title + credited artist if needed.
4. Search-link fallback for every unresolved item.

Spotify does not offer a lookup API keyed by Discogs master ID; the canonical master title is used as the cross-service fallback.

## Run tests

Install jsdom once for browser-like smoke tests:

```bash
npm install --no-audit --no-fund jsdom
```

Then, after generating `app/data.js`:

```bash
python3 -m unittest -v test_spotify.py test_data_spotify.py
node smoke.js
node smoke_toggle.js
node smoke_spotify.js
node smoke_keyboard.js
```

The tests cover data integrity, filtering and sorting, every app view, the privacy toggle, Spotify controls, and keyboard navigation.

## Nightly refresh

The repository does not install cron automatically. On a host where you run The Stacks, schedule:

```cron
0 3 * * * cd /path/to/the-stacks && ./refresh.sh --serve >> /var/log/the-stacks-refresh.log 2>&1
```

If Spotify returns a long rate limit, `spotify.py` exits after saving its cache. The next successful refresh resumes it. For unattended use, you may prefer a wrapper script that records the error but continues to rebuild and serve the Discogs-only data.

## Project layout

```text
app/                 Static HTML, CSS, JavaScript, and generated data.js
fetch.py             Discogs collection fetcher
enrich.py            Master-data enrichment
price.py             Release-level pricing and community stats
spotify.py           Optional Spotify album resolver
build_data.py        Normalization and static data builder
refresh.sh           Full refresh and optional local server restart
smoke*.js            Browser-style smoke tests
test_*.py            Python unit and data-contract tests
.stacks.env.example  Discogs username and server-bind template
.spotify.env.example Spotify credential template
```

## License

[MIT](LICENSE)
