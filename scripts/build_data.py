"""Build public/places/*.json from GTADB (CC BY 4.0) landmarks + labels and Open GTA 6 Map (CC BY 4.0) collectibles,
and public/icons.js from Lucide (ISC).
Usage: build_data.py GTADB_DIR APP_DIR [LUCIDE_ICONS_DIR] [--ogm OPEN_GTA6_MAP_DIR]
LUCIDE_ICONS_DIR is node_modules/lucide-static/icons (npm i lucide-static); only needed to rebuild icons.js."""
import json, re, sys, os, collections

args = sys.argv[1:]
OGM = None
if "--ogm" in args:
    i = args.index("--ogm"); OGM = args[i + 1]; del args[i:i + 2]
SRC = args[0]              # gtadb.org checkout
APP = args[1]              # app dir
ICON_DIR = args[2] if len(args) > 2 else None  # lucide-static icons dir (only needed to rebuild icons.js)

# Lucide symbol for every category, drawn on the map pins.
LUCIDE = {
    "safehouse": "house", "characters": "user-round", "custom": "map-pin",
    "o-package": "package", "o-meteorite": "orbit", "o-flamingo": "bird", "o-card": "spade", "o-magazine": "book-open",
    "o-streetart": "palette", "o-mural": "paintbrush", "o-bookswap": "library", "o-playlist": "music", "o-waink": "camera",
    "o-doubloon": "coins", "o-treasure": "gem", "o-underwater": "anchor", "o-bottle": "scroll-text", "o-watch": "watch",
    "o-clothing": "backpack", "o-vehicle": "car", "o-scoop": "container", "o-loot": "package-open", "o-weapon": "swords",
    "o-stunt": "trending-up", "o-bridge": "construction", "o-basejump": "wind", "o-knife": "sword",
    "o-race": "flag-triangle-right", "o-drone": "drone", "o-hoop": "circle-dot", "o-range": "target", "o-bret": "goal",
    "o-arcade": "gamepad-2", "o-meditation": "flower-2", "o-fishing": "fish", "o-hunting": "rabbit",
    "o-event": "circle-alert", "o-safe": "vault", "o-towatm": "credit-card", "o-store": "shopping-cart",
    "o-smash": "hammer", "o-gang": "skull", "o-kittylab": "flask-conical", "o-fence": "handshake",
    "o-easteregg": "egg", "o-other": "circle-help",
    "ammunation": "crosshair", "gunrange": "target", "bank": "landmark", "loans": "badge-dollar-sign",
    "pawn": "badge-percent", "jewels": "gem", "gas": "fuel", "modshop": "wrench", "paynspray": "spray-can",
    "carwash": "droplets", "garage": "warehouse", "racetrack": "flag", "clothing": "shirt", "hair": "scissors",
    "tattoos": "pen-tool", "gym": "dumbbell", "electronics": "smartphone", "convenience": "shopping-basket",
    "liquor": "wine", "pharmacy": "pill", "bar": "martini", "food": "utensils", "fastfood": "sandwich",
    "streetfood": "ice-cream-cone", "nightlife": "disc-3", "airport": "plane", "train": "train-front",
    "metro": "tram-front", "police": "shield", "hospital": "cross", "sports": "trophy", "landmark": "star",
    "sculpture": "person-standing", "curiosity": "binoculars", "enterable": "door-open", "hotel": "bed",
    "building": "building-2",
}

# Open GTA 6 Map kinds we import: id -> (name, group, icon, default on). Their "Places" kinds are skipped
# (GTADB's shops and places already cover those, with real-life details); banks and payday loans likewise.
OGM_KINDS = {
    "package":   ("Hidden packages", "Collectibles", "package", True),
    "meteorite": ("Meteorites", "Collectibles", "shooting-star", True),
    "flamingo":  ("Cocaine flamingos", "Collectibles", "bird", False),
    "card":      ("Collectible cards", "Collectibles", "cards", False),
    "magazine":  ("Magazines, books & comics", "Collectibles", "book-open", False),
    "streetart": ("Ahol street art", "Collectibles", "palette", False),
    "mural":     ("1010 murals", "Collectibles", "paint-brush", False),
    "bookswap":  ("Book swaps", "Collectibles", "books", False),
    "playlist":  ("Unique playlists", "Collectibles", "music-note", False),
    "waink":     ("WAiNK scans", "Collectibles", "camera", False),
    "doubloon":  ("Doubloons", "Collectibles", "coin", False),
    "treasure":  ("Treasures", "Collectibles", "treasure-chest", False),
    "underwater":("Underwater discoveries", "Collectibles", "anchor", False),
    "bottle":    ("Messages in a bottle", "Collectibles", "scroll", False),
    "watch":     ("Luxury watches", "Collectibles", "watch", False),
    "clothing":  ("Clothing pickups", "Collectibles", "coat-hanger", False),
    "vehicle":   ("Standout vehicles", "Collectibles", "car", False),
    "scoop":     ("SCOOP containers", "Loot", "archive", False),
    "loot":      ("Yellow loot boxes", "Loot", "cube", False),
    "weapon":    ("Weapon pickups", "Loot", "crosshair-simple", False),
    "stunt":     ("Stunt jumps", "Activities", "arrow-fat-line-up", False),
    "bridge":    ("Under the bridge", "Activities", "bridge", False),
    "basejump":  ("BASE jumps", "Activities", "parachute", False),
    "knife":     ("Knife flights", "Activities", "knife", False),
    "race":      ("Races", "Activities", "flag-checkered", False),
    "drone":     ("Drone time trials", "Activities", "drone", False),
    "hoop":      ("Basketball hoops", "Activities", "basketball", False),
    "range":     ("Shooting ranges", "Activities", "target", False),
    "bret":      ("Bret's target decks", "Activities", "paw-print", False),
    "arcade":    ("Arcade, pool & mini golf", "Activities", "game-controller", False),
    "meditation":("Meditation spots", "Activities", "flower-lotus", False),
    "fishing":   ("Fishing spots", "Activities", "fish", False),
    "hunting":   ("Hunting", "Activities", "paw-print", False),
    "event":     ("Random events", "Activities", "lightning", False),
    "safe":      ("Safes", "Crime", "lock-key", False),
    "towatm":    ("Towable ATMs", "Crime", "credit-card", False),
    "store":     ("Stores to stick up", "Crime", "cash-register", False),
    "smash":     ("Smash 'n' Grabs", "Crime", "hammer", False),
    "gang":      ("Gang operations", "Crime", "skull", False),
    "kittylab":  ("Kitty Litter labs", "Crime", "flask", False),
    "fence":     ("Fences", "Crime", "handshake", False),
    "easteregg": ("Secrets & easter eggs", "Secrets", "egg", False),
    "other":     ("Other finds", "Secrets", "question", False),
}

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
ogm_colours = {}
if OGM:
    for k in json.load(open(os.path.join(OGM, "public/data/categories.json")))["kinds"]:
        ogm_colours[k["key"]] = k.get("colour") or "#ffffff"
    extra = [("o-" + k, v[0], v[1], ogm_colours.get(k, "#ffffff"), v[2], [], v[3]) for k, v in OGM_KINDS.items()]
    cut = next(i for i, c in enumerate(CATS) if c[2] == "Buildings")
    # Story, Weapons... first; then the hidden stuff; then the GTADB places
    CATS = CATS[:2] + extra + CATS[2:]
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

# ---- Open GTA 6 Map collectibles, activities, crime, secrets ----
if OGM:
    for l in json.load(open(os.path.join(OGM, "public/data/locations.json"))):
        k = l.get("kind")
        if k == "safehouse":
            cat = "safehouse"
        elif k in OGM_KINDS:
            cat = "o-" + k
        else:
            continue
        gx, gy = l["x"] * 32 - 16384, 16384 - l["y"] * 32   # their map units -> game metres (same grid as GTADB)
        name = (l.get("name") or l.get("type") or "").strip() or OGM_KINDS.get(k, ("Safehouse",))[0]
        m = {"id": "O:" + l["id"], "t": name, "a": l.get("area") or "", "x": round(gx, 1), "y": round(gy, 1), "c": cat, "o": 1}
        if l.get("type") and l["type"] != name:
            m["ty"] = l["type"]
        if l.get("description"):
            m["d"] = l["description"]
        if l.get("screenshot"):
            m["s"] = l["screenshot"]
        if l.get("edition"):
            m["g"] = [l["edition"] + " edition"]
        markers.append(m)
        counts[cat] += 1

labels = json.load(open(os.path.join(SRC, "leonida/data/place-labels.json")))["labels"]
labels = [{"n": l["name"], "x": round(l["point"][0], 1), "y": round(l["point"][1], 1), "k": l["kind"], "z": l.get("minZoom", 0)} for l in labels]

os.makedirs(os.path.join(APP, "places"), exist_ok=True)
json.dump(markers, open(os.path.join(APP, "places/markers.json"), "w"), separators=(",", ":"), ensure_ascii=False)
json.dump(labels, open(os.path.join(APP, "places/labels.json"), "w"), separators=(",", ":"), ensure_ascii=False)
cats = [{"id": c[0], "name": c[1], "group": c[2], "color": c[3], "icon": LUCIDE[c[0]], "on": c[6], "count": counts.get(c[0], 0)} for c in CATS
        if counts.get(c[0], 0) or c[0] == "custom"]
json.dump(cats, open(os.path.join(APP, "places/categories.json"), "w"), indent=1, ensure_ascii=False)

# icon paths: the inside of each Lucide SVG (stroke-drawn, 24x24)
if ICON_DIR:
    icons = {}
    for name in sorted(set(LUCIDE.values())):
        svg = open(os.path.join(ICON_DIR, name + ".svg")).read()
        inner = re.search(r"<svg[^>]*>(.*)</svg>", svg, re.S).group(1)
        icons[name] = re.sub(r"\s+", " ", re.sub(r"<!--.*?-->", "", inner)).strip()
    open(os.path.join(APP, "icons.js"), "w").write("// Lucide icons (ISC) — https://lucide.dev\nwindow.ICONS=" + json.dumps(icons) + ";\n")
print(len(markers), "markers;", len(labels), "labels")
print(counts.most_common())
