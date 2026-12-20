"""Build public/places/*.json from GTADB (CC BY 4.0) landmarks + labels and Open GTA 6 Map (CC BY 4.0) collectibles,
and public/icons.js from Game-icons.net (CC BY 3.0).
Usage: build_data.py GTADB_DIR APP_DIR [ICONS_JSON] [--ogm OPEN_GTA6_MAP_DIR]
ICONS_JSON is node_modules/@iconify-json/game-icons/icons.json (npm i @iconify-json/game-icons); only needed to rebuild icons.js."""
import json, re, sys, os, collections

args = sys.argv[1:]
OGM = None
if "--ogm" in args:
    i = args.index("--ogm"); OGM = args[i + 1]; del args[i:i + 2]
SRC = args[0]              # gtadb.org checkout
APP = args[1]              # app dir
ICON_DIR = args[2] if len(args) > 2 else None  # @iconify-json/game-icons/icons.json (only needed to rebuild icons.js)

# Game-icons.net symbol (CC BY 3.0) for every category.
ICONS = {
    "safehouse": "house", "characters": "person", "custom": "position-marker",
    "o-package": "cardboard-box-closed", "o-meteorite": "fragmented-meteor", "o-flamingo": "flamingo",
    "o-card": "poker-hand", "o-magazine": "open-book", "o-streetart": "large-paint-brush", "o-mural": "paint-roller",
    "o-bookswap": "book-pile", "o-playlist": "musical-notes", "o-waink": "photo-camera", "o-doubloon": "crown-coin",
    "o-treasure": "open-treasure-chest", "o-underwater": "diving-helmet", "o-bottle": "tied-scroll", "o-watch": "watch",
    "o-clothing": "polo-shirt", "o-vehicle": "race-car", "o-scoop": "cargo-crate", "o-loot": "wooden-crate",
    "o-weapon": "pistol-gun", "o-stunt": "jump-across", "o-bridge": "arch-bridge", "o-basejump": "parachute",
    "o-knife": "flying-dagger", "o-race": "checkered-flag", "o-drone": "delivery-drone", "o-hoop": "basketball-ball",
    "o-range": "on-target", "o-bret": "deer-head", "o-arcade": "joystick", "o-meditation": "meditation",
    "o-fishing": "fishing-hook", "o-hunting": "deer", "o-event": "rolling-dices", "o-safe": "strongbox",
    "o-towatm": "tow-truck", "o-store": "robber-mask", "o-smash": "shattered-glass", "o-gang": "death-skull",
    "o-kittylab": "bubbling-flask", "o-fence": "swap-bag", "o-easteregg": "easter-egg", "o-other": "help",
    "ammunation": "ammo-box", "gunrange": "on-target", "bank": "bank", "loans": "money-stack", "pawn": "cash",
    "jewels": "big-diamond-ring", "gas": "gas-pump", "modshop": "wrench", "paynspray": "spray", "carwash": "droplet-splash",
    "garage": "home-garage", "racetrack": "race-car", "clothing": "t-shirt", "hair": "scissors", "tattoos": "quill-ink",
    "gym": "weight-lifting-up", "electronics": "smartphone", "convenience": "shopping-cart", "liquor": "wine-bottle",
    "pharmacy": "medicine-pills", "bar": "martini", "food": "knife-fork", "fastfood": "hamburger",
    "streetfood": "ice-cream-cone", "nightlife": "musical-notes", "airport": "airplane", "train": "steam-locomotive",
    "metro": "subway-train", "police": "police-badge", "hospital": "hospital-cross", "sports": "tennis-racket",
    "landmark": "pisa-tower", "sculpture": "colombian-statue", "curiosity": "binoculars", "enterable": "door",
    "hotel": "bed", "building": "white-tower",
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
    COLOUR_OVERRIDES = {"weapon": "#ffc83d"}  # game-style yellow pistol
    extra = [("o-" + k, v[0], v[1], COLOUR_OVERRIDES.get(k) or ogm_colours.get(k, "#ffffff"), v[2], [], v[3]) for k, v in OGM_KINDS.items()]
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
        cat = "enterable" if "enterable" in tags else "hotel" if "hotel" in tags else None
    if not cat:
        continue  # plain real-world building matches aren't useful in game; leave them off the map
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
# Game map icons supplied by the owner (public/blips/<category>.png); categories without one use ICONS.
BLIPS = set(json.load(open(os.path.join(APP, "blips/index.json")))) if os.path.exists(os.path.join(APP, "blips/index.json")) else set()
cats = [{"id": c[0], "name": c[1], "group": c[2], "color": c[3], "icon": ICONS[c[0]], **({"blip": "blips/" + c[0] + ".png"} if c[0] in BLIPS else {}), "on": c[6], "count": counts.get(c[0], 0)} for c in CATS
        if counts.get(c[0], 0) or c[0] == "custom"]
json.dump(cats, open(os.path.join(APP, "places/categories.json"), "w"), indent=1, ensure_ascii=False)

# icon paths: inner SVG of each Game-icons.net symbol (512x512, filled)
if ICON_DIR:
    gi = json.load(open(ICON_DIR))["icons"]
    icons = {}
    for name in sorted(set(ICONS.values())):
        body = gi[name]["body"]
        icons[name] = re.sub(r'\s*fill="currentColor"', "", body)
    open(os.path.join(APP, "icons.js"), "w").write(
        "// Icons from Game-icons.net (https://game-icons.net) by Lorc, Delapouite and contributors, CC BY 3.0\n"
        "window.ICONS=" + json.dumps(icons) + ";\n")
print(len(markers), "markers;", len(labels), "labels")
print(counts.most_common())
