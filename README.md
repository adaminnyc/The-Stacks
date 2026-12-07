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
# Edit .stacks.env and set DISCOGS_USERNAME and DISCOGS_TOKEN.
# Discogs requires an API token: Settings -> Developers -> Generate token.

# Optional: direct Spotify album URLs instead of search fallbacks.
cp .spotify.env.example .spotify.env
# Edit .spotify.env and set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.

# Fetch, enrich, price, resolve Spotify links, build the app, and serve it.
./refresh.sh --serve
```

Open `http://YOUR-HOST:8412` in a browser. `refresh.sh --serve` binds to `0.0.0.0` by default; set `BIND=127.0.0.1` in `.stacks.env` to restrict it to the local machine.

> Python's built-in HTTP server has no authentication or TLS. Use it only on a trusted LAN, behind a reverse proxy, or through a private network such as Tailscale. Do not port-forward it directly to the internet.

## Configure Discogs

Discogs **requires authentication on every API request**. Since 2026-12-02 it
rejects unauthenticated calls with `401 You must authenticate to access this
resource` — including public lookups such as `/releases/{id}`. Being logged in
on discogs.com does not help, and making a collection public is not sufficient.

Set both values in `.stacks.env`:

```bash
DISCOGS_USERNAME=your-discogs-username
DISCOGS_TOKEN=your-discogs-personal-access-token
BIND=0.0.0.0
```

Generate the token at **Discogs → Settings → Developers → Generate token**. Use
a *personal access token* rather than a consumer key/secret: key/secret does not
identify you as a particular user, so it cannot read collection endpoints.

All three API stages (`fetch.py`, `enrich.py`, `price.py`) obtain their headers
from `discogs_auth.py`, which sends the token as an `Authorization` header:

```text
Authorization: Discogs token=<your-token>
```

A header is used rather than a `?token=` query parameter so the credential never
lands in server logs, shell history, or command traces. Each stage fails fast
with setup instructions if the token is absent, instead of retrying into 401s.

`.stacks.env` is gitignored. Never commit the token.

The collection fetch uses:

```text
https://api.discogs.com/users/<username>/collection/folders/0/releases
```

Authenticated clients get **60 requests/minute** (versus 25 unauthenticated);
the pipeline paces itself at 50/min for headroom.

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

## Scheduled refreshes

The repository includes portable, versioned templates in `scripts/`:

- `scripts/nightly_stacks_refresh.sh` refreshes data and runs the test suite. It intentionally does **not** use `--serve`, so a scheduler can exit cleanly after the work is done.
- `scripts/check_stacks_cron.sh` reports data freshness, server health, and—when Hermes is installed—recent cron history. It accepts optional `STACKS_SPOTIFY_JOB_ID` and `STACKS_REFRESH_JOB_ID` environment variables rather than hard-coding a host's private scheduler IDs.

Make the templates executable and schedule the refresh with your preferred scheduler:

```bash
chmod +x scripts/*.sh

# Traditional cron: refresh data at 03:00 every day.
0 3 * * * cd /path/to/the-stacks && ./scripts/nightly_stacks_refresh.sh >> /var/log/the-stacks-refresh.log 2>&1
```

For a Hermes no-agent cron job, copy the template into Hermes's script directory, then create the job:

```bash
HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
mkdir -p "$HERMES_HOME/scripts"
cp scripts/nightly_stacks_refresh.sh "$HERMES_HOME/scripts/nightly_stacks_refresh.sh"
hermes cron create '0 3 * * *' \
  --name 'Nightly The Stacks refresh' \
  --script nightly_stacks_refresh.sh \
  --no-agent \
  --deliver local \
  --workdir /path/to/the-stacks
```

Run the app server separately (for example, `./refresh.sh --serve` during host setup or a system service). This keeps serving and scheduled data refreshes independently restartable. If Spotify reaches a long rate limit, its resolver preserves the local cache and a later refresh resumes it.

## Project layout

```text
app/                 Static HTML, CSS, JavaScript, and generated data.js
fetch.py             Discogs collection fetcher
enrich.py            Master-data enrichment
price.py             Release-level pricing and community stats
spotify.py           Optional Spotify album resolver
build_data.py        Normalization and static data builder
refresh.sh           Full refresh and optional local server restart
scripts/             Versioned scheduler and status-check templates
smoke*.js            Browser-style smoke tests
test_*.py            Python unit and data-contract tests
.stacks.env.example  Discogs username, token, and server-bind template
.spotify.env.example Spotify credential template
```

## License

[MIT](LICENSE)
