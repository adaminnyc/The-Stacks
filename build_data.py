#!/usr/bin/env python3
"""Build the web app's data file from raw collection + master enrichment.

Key corrections applied:
  - Labels deduped per release (Discogs repeats a label per catalog number)
  - Original master year separated from pressing year (871 items are reissues)
  - Audiophile pressing traits parsed from free-text format fields
"""
import json, os, re, collections
from pathlib import Path
from spotify import spotify_search_url

BASE = Path(__file__).resolve().parent
USER = os.environ.get("DISCOGS_USERNAME", "").strip()
if not USER:
    raise SystemExit("Set DISCOGS_USERNAME in .stacks.env or the environment.")
rel = json.load(open(BASE / "raw_collection.json"))
masters = json.load(open(BASE / "masters.json")) if (BASE / "masters.json").exists() else {}
rels = json.load(open(BASE / "releases.json")) if (BASE / "releases.json").exists() else {}
spotify = json.load(open(BASE / "spotify.json")) if (BASE / "spotify.json").exists() else {}

# Label noise: distribution/parent entities that aren't the "real" imprint
DISTRIBUTORS = {"UMe", "Universal Music Group", "Rhino Records (2)", "WM Japan",
                "Sony Music", "Universal Music Special Markets", "Concord",
                "Warner Music Group", "Universal Music Enterprises"}


def clean_label(name):
    return re.sub(r"\s*\(\d+\)$", "", name).strip()


def pressing_traits(formats):
    blob = " ".join((f.get("text") or "") + " " + " ".join(f.get("descriptions") or [])
                    for f in formats)
    low = blob.lower()
    t = []
    if re.search(r"\b(180|180g|180 g|180gr|180-gram)", low): t.append("180g")
    if re.search(r"\b(200|200g|200 g)", low): t.append("200g")
    if "45 rpm" in low: t.append("45 RPM")
    if "gatefold" in low: t.append("Gatefold")
    if "mono" in low: t.append("Mono")
    if "stereo" in low: t.append("Stereo")
    if "numbered" in low: t.append("Numbered")
    if "limited" in low: t.append("Limited Edition")
    if "half-speed" in low or "half speed" in low: t.append("Half-Speed Master")
    if "quiex" in low: t.append("Quiex")
    if "clarity" in low or "clear" in low: t.append("Coloured/Clear")
    if "remaster" in low: t.append("Remastered")
    if "box set" in low or any(f.get("name") == "Box Set" for f in formats): t.append("Box Set")
    return t


def press_year(r):
    y = r.get("year")
    return y if y else None


records, seen = [], set()
dup_ids = collections.Counter(r["basic_information"]["id"] for r in rel)
for row in rel:
    bi = row["basic_information"]
    mid = bi.get("master_id") or 0
    m = masters.get(str(mid), {}) if mid else {}
    rr = rels.get(str(bi["id"]), {})
    sp = spotify.get(str(bi["id"]), {})

    labels, catnos = [], []
    for l in bi.get("labels", []):
        n = clean_label(l["name"])
        if n not in labels:
            labels.append(n)
        if l.get("catno") and l["catno"] not in catnos:
            catnos.append(l["catno"])
    imprints = [l for l in labels if l not in DISTRIBUTORS] or labels

    fmts = bi.get("formats", [])
    py = press_year(bi)
    oy = m.get("year") or None
    # An original-year of 0 or absurd values -> treat as unknown
    if oy and (oy < 1900 or oy > 2030):
        oy = None

    tl = rr.get("tracklist") or m.get("tracklist") or []
    secs = 0
    for t in tl:
        d = (t.get("duration") or "").strip()
        if re.fullmatch(r"\d+:\d{2}", d):
            mm, ss = d.split(":")
            secs += int(mm) * 60 + int(ss)

    artist_display = " / ".join(a["name"] for a in bi.get("artists", [])) or "Unknown"
    spotify_direct = sp.get("url")
    records.append({
        "id": bi["id"],
        "uid": row["instance_id"],
        "dup": dup_ids[bi["id"]] > 1,
        "master_id": mid,
        "title": bi["title"],
        "artists": [a["name"] for a in bi.get("artists", [])],
        "artist": artist_display,
        "year_pressed": py,
        "year_original": oy,
        "year": oy or py,                     # best-known music year
        "is_reissue": bool(oy and py and py - oy > 2),
        "labels": labels,
        "imprint": imprints[0] if imprints else "Unknown",
        "imprints": imprints,
        "catnos": catnos,
        "genres": bi.get("genres", []),
        "styles": bi.get("styles", []) or m.get("styles", []),
        "formats": [f.get("name") for f in fmts],
        "traits": pressing_traits(fmts),
        "thumb": bi.get("thumb", ""),
        "cover": bi.get("cover_image", ""),
        "added": row["date_added"][:10],
        "rating": row.get("rating", 0),
        "tracklist": tl,
        "runtime_sec": secs or None,
        "num_for_sale": rr.get("num_for_sale") if rr.get("num_for_sale") is not None else m.get("num_for_sale"),
        "lowest_price": rr.get("lowest_price") if rr.get("lowest_price") is not None else None,
        "master_price": m.get("lowest_price"),
        "price_basis": "release" if rr.get("lowest_price") is not None else ("master" if m.get("lowest_price") is not None else None),
        "have": rr.get("have"),
        "want": rr.get("want"),
        "wh_ratio": round(rr["want"] / rr["have"], 2) if rr.get("have") and rr.get("want") else None,
        "rating_avg": rr.get("rating_avg"),
        "rating_count": rr.get("rating_count"),
        "country": rr.get("country"),
        "url": f"https://www.discogs.com/release/{bi['id']}",
        "spotify_url": spotify_direct or spotify_search_url(bi["title"], artist_display),
        "spotify_match": bool(spotify_direct),
    })

records.sort(key=lambda r: (r["artist"].lower(), r["year"] or 9999))

enriched = sum(1 for r in records if r["year_original"])
priced = [r for r in records if r["lowest_price"] is not None]
meta = {
    "user": USER,
    "total": len(records),
    "enriched": enriched,
    "priced": len(priced),
    "value_floor": round(sum(r["lowest_price"] for r in priced), 2),
    "generated": __import__("datetime").datetime.now().isoformat(timespec="seconds"),
}

os.makedirs(f"{BASE}/app", exist_ok=True)
with open(f"{BASE}/app/data.js", "w") as f:
    f.write("window.META=" + json.dumps(meta) + ";\n")
    f.write("window.RECORDS=" + json.dumps(records, separators=(",", ":")) + ";\n")

print(f"records={len(records)} enriched_with_original_year={enriched}")
print(f"reissues={sum(1 for r in records if r['is_reissue'])}")
print(f"with_tracklist={sum(1 for r in records if r['tracklist'])}")
print(f"priced={len(priced)} (release-level={sum(1 for r in records if r['price_basis']=='release')})")
print(f"value_floor=${meta['value_floor']:,.0f}")
print(f"with_have_want={sum(1 for r in records if r['wh_ratio'] is not None)}")
print(f"spotify_direct={sum(1 for r in records if r['spotify_match'])} fallback={sum(1 for r in records if not r['spotify_match'])}")
print("size:", round(os.path.getsize(f'{BASE}/app/data.js')/1e6, 2), "MB")
