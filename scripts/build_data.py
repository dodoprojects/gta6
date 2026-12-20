"""Build app/data/*.json from GTADB (CC BY 4.0) landmark + label data, and app/icons.js from Phosphor (MIT)."""
import json, re, sys, os, collections

SRC = sys.argv[1]          # gtadb.org checkout
APP = sys.argv[2]          # app dir
PHOS = sys.argv[3] if len(sys.argv) > 3 else None  # phosphor fill dir (only needed to rebuild icons.js)

# id, name, group, colour, phosphor icon, matching '#' tags, default visible
CATS = [
    ("safehouse",  "Safehouses",        "Story",            "#3ddc84", "house-line",  ["safehouse"], True),
    ("characters", "Character spots",   "Story",            "#ff4fa3", "user",        [], True),
    ("ammunation", "Ammu-Nation",       "Weapons",          "#ff3b3b", "crosshair",   ["guns"], True),
    ("gunrange",   "Shooting ranges",   "Weapons",          "#ff3b3b", "target",      ["gunrange"], True),
    ("bank",       "Banks",             "Money",            "#36c26b", "bank",        ["bank"], True),
    ("loans",      "Payday loans",      "Money",            "#36c26b", "money",       ["loans"], True),
    ("pawn",       "Pawn shops",        "Money",            "#36c26b", "coins",       ["pawn"], True),
    ("jewels",     "Jewellery stores",  "Money",            "#36c26b", "diamond",     ["jewels"], True),
    ("gas",        "Gas stations",      "Vehicles",         "#ffb000", "gas-pump",    ["gas"], True),
    ("modshop",    "Mod shops",         "Vehicles",         "#ffb000", "wrench",      ["modshop"], True),
    ("paynspray",  "Pay 'n' Spray",     "Vehicles",         "#ffb000", "spray-bottle",["paynspray", "pay'n'spray"], True),
    ("carwash",    "Car washes",        "Vehicles",         "#ffb000", "drop",        ["carwash"], True),
    ("garage",     "Garages",           "Vehicles",         "#ffb000", "garage",      ["garage"], True),
    ("racetrack",  "Race tracks",       "Vehicles",         "#ffb000", "flag-checkered", ["racetrack"], True),
    ("clothing",   "Clothing",          "Shops",            "#29c7ff", "t-shirt",     ["casual", "formal", "shoes", "sportswear", "souvenirs", "thrift", "streetwear", "clothing"], True),
    ("hair",       "Hair & beauty",     "Shops",            "#29c7ff", "scissors",    ["hair"], True),
    ("tattoos",    "Tattoos",           "Shops",            "#29c7ff", "pen-nib",     ["tattoos"], True),
    ("gym",        "Gyms",              "Shops",            "#29c7ff", "barbell",     ["gym"], True),
    ("electronics","Electronics",       "Shops",            "#29c7ff", "device-mobile", ["electronics"], True),
    ("convenience","Convenience stores","Shops",            "#29c7ff", "storefront",  ["convenience", "bargain"], True),
    ("liquor",     "Liquor stores",     "Shops",            "#29c7ff", "wine",        ["liquor", "beer"], True),
    ("pharmacy",   "Pharmacy",          "Shops",            "#29c7ff", "pill",        ["pharmacy"], True),
    ("bar",        "Bars",              "Food & drink",     "#ff8a3d", "beer-stein",  ["bar", "drinks"], True),
    ("food",       "Restaurants & cafes","Food & drink",    "#ff8a3d", "fork-knife",  ["food", "deli", "delit", "juice"], True),
    ("fastfood",   "Fast food",         "Food & drink",     "#ff8a3d", "hamburger",   ["fastfood", "drivethru"], True),
    ("streetfood", "Street food & ice cream","Food & drink","#ff8a3d", "ice-cream",   ["streetfood", "ice"], True),
    ("nightlife",  "Clubs",             "Food & drink",     "#b46bff", "music-notes", ["nightclub", "stripclub"], True),
    ("airport",    "Airports & airfields","Travel",         "#8fa8ff", "airplane",    ["airport", "airbase", "blimp"], True),
    ("train",      "Train stations",    "Travel",           "#8fa8ff", "train",       ["train"], True),
    ("metro",      "Metro & Metromover","Travel",           "#8fa8ff", "subway",      ["metro", "metromover"], True),
    ("police",     "Police & jail",     "Services",         "#4d7cff", "police-car",  ["police", "jail"], True),
    ("hospital",   "Hospitals",         "Services",         "#ff5c7a", "first-aid",   ["hospital"], True),
    ("sports",     "Golf, tennis & more","Activities",      "#7ee0c3", "tennis-ball", ["golf", "tennis", "volleyball"], True),
    ("landmark",   "WAiNK landmarks",   "Exploration",      "#ffe14d", "star",        ["landmark"], True),
    ("sculpture",  "WAiNK sculptures",  "Exploration",      "#ffe14d", "person-simple-tai-chi", ["sculpture"], True),
    ("curiosity",  "WAiNK curiosities", "Exploration",      "#ffe14d", "binoculars",  ["curiosity", "curiosities"], True),
    ("enterable",  "Enterable buildings","Buildings",       "#d9d9d9", "door-open",   [], False),
    ("hotel",      "Hotels",            "Buildings",        "#d9d9d9", "bed",         [], False),
    ("building",   "Other mapped buildings","Buildings",    "#9a9a9a", "buildings",   [], False),
    ("custom",     "My markers",        "Mine",             "#ff2e88", "map-pin",     [], True),
]
tag2cat = {}
for c in CATS:
    for t in c[5]:
        tag2cat["#" + t] = c[0]

SHOW_TAGS = {"enterable", "unconfirmed", "demolished", "closed", "reused", "construction", "mirrored", "hotel",
             "residential", "retail", "industrial", "transportation", "leisure", "government", "natural", "utilities",
             "public", "restaurant", "office", "marina", "events", "landmark"}

d = json.load(open(os.path.join(SRC, "map/data/6/landmarks.json")))
markers, counts = [], collections.Counter()
for lid, v in d.items():
    name, xy, _size, real, latlng, _s2, tags, _h, _ts = v
    if not xy:
        continue
    tags = tags or []
    if any(t.startswith("//") and t not in ("//pink",) for t in tags) and "//todo" in tags:
        pass
    parts = name.split(", ", 1)
    title = parts[0].strip()
    area = parts[1].strip() if len(parts) > 1 else ""
    if title in ("?", ""):
        title = "Unnamed building"
    chars = [t[1:].capitalize() for t in tags if t.startswith("@")]
    cat = None
    if "#safehouse" in tags:
        cat = "safehouse"
    if not cat:
        for t in tags:
            if t in tag2cat:
                cat = tag2cat[t]; break
    if not cat and chars:
        cat = "characters"
    if not cat:
        cat = "enterable" if "enterable" in tags else "hotel" if "hotel" in tags else "building"
    m = {"id": lid, "t": title, "a": area, "x": round(xy[0], 1), "y": round(xy[1], 1), "c": cat}
    if real:
        m["r"] = real
    if latlng and len(latlng) == 2:
        m["ll"] = [round(latlng[0], 6), round(latlng[1], 6)]
    shown = sorted(t for t in tags if t in SHOW_TAGS)
    if shown:
        m["g"] = shown
    if chars:
        m["ch"] = chars
    markers.append(m)
    counts[cat] += 1

labels = json.load(open(os.path.join(SRC, "leonida/data/place-labels.json")))["labels"]
labels = [{"n": l["name"], "x": round(l["point"][0], 1), "y": round(l["point"][1], 1), "k": l["kind"], "z": l.get("minZoom", 0)} for l in labels]

os.makedirs(os.path.join(APP, "places"), exist_ok=True)
json.dump(markers, open(os.path.join(APP, "places/markers.json"), "w"), separators=(",", ":"), ensure_ascii=False)
json.dump(labels, open(os.path.join(APP, "places/labels.json"), "w"), separators=(",", ":"), ensure_ascii=False)
cats = [{"id": c[0], "name": c[1], "group": c[2], "color": c[3], "icon": c[4], "on": c[6], "count": counts.get(c[0], 0)} for c in CATS]
json.dump(cats, open(os.path.join(APP, "places/categories.json"), "w"), indent=1, ensure_ascii=False)

# icon paths
icons = {}
if PHOS:
  for c in CATS:
    svg = open(os.path.join(PHOS, c[4] + "-fill.svg")).read()
    icons[c[4]] = re.search(r"<svg[^>]*>(.*)</svg>", svg, re.S).group(1)
  open(os.path.join(APP, "icons.js"), "w").write("// Phosphor Icons (MIT) — https://phosphoricons.com\nwindow.ICONS=" + json.dumps(icons) + ";\n")
print(len(markers), "markers;", len(labels), "labels")
print(counts.most_common())
