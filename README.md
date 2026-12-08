# ZukTrails

A map of off-road trails on US public land that answers three questions:

1. **Where are the trails?**
2. **Are they open on the day I want to go?**
3. **Can my rig legally (and reasonably) drive them?**

Pick your vehicle and a trip date, pan the map, and every route is colored for you:

| Color | Meaning |
| --- | --- |
| Green | Open for your vehicle on that date |
| Orange | Your vehicle is allowed, but it's closed for the season (the popup says when it opens) |
| Blue | Allowed with limits the data can't fully spell out. Read the details |
| Purple | Legal, but surveyed as too rough or too narrow for your vehicle |
| Red | Not allowed for your vehicle |

Two more kinds of route and area show up too:

| Map item | Meaning |
| --- | --- |
| Light green dotted line | Unofficial dirt road, probably legal: it's in a BLM area where any existing route is allowed |
| Gray dotted line | Unofficial dirt road on land whose rules we don't know. Treat it as off-limits until you check |
| Green shaded area | BLM **Open area**: you can drive anywhere inside it, off-trail included |
| Light green dashed area | BLM "limited to existing routes": any existing road or track is OK, but don't make new ones |
| Red dashed area | BLM area closed to motor vehicles |

Unofficial dirt roads on National Forest land show red. In National Forests, only routes on the official Motor Vehicle Use Map are legal.

Dashed lines are trails, solid lines are roads, dotted lines are unofficial tracks. Tap any route for every vehicle class, its season dates, and a directions link.

## Install it on your phone

ZukTrails is an installable web app (PWA). On Android it installs as a real app with its own icon in the app drawer and opens full screen.

- **Samsung / Android (Chrome or Samsung Internet):** open https://jcbjckmn.github.io/Zuktrails/ and tap **Install ZukTrails app** in the panel. You can also use the browser menu: **Install app** in Chrome, or **Add page to → Apps screen** in Samsung Internet.
- **iPhone (Safari):** tap Share, then **Add to Home Screen**.

The app works without signal for areas you've already looked at, since recently viewed map tiles and trails are kept on the phone.

## Dispersed camping

Check **Where dispersed camping is allowed** to shade the land where free camping outside campgrounds is generally OK:

- **BLM and National Forest land** (from BLM's national Surface Management Agency map)
- **Utah trust land:** up to 15 days without a permit, and not within 100 ft of water
- **Idaho endowment land:** up to 14 days in any 28, then move 5+ miles

Tap the tan shading for that land's rules. Tent markers are known Forest Service dispersed camping spots, with season, status and restrictions.

National parks, wildlife refuges, state parks, private and tribal land aren't shaded. Local closure orders and "designated sites only" areas aren't in the data, so check signs and the local office.

## Extra for Utah and Idaho

**Utah**
- **Trail systems:** motorized routes from Utah's statewide trail database (UGRC), such as the Paiute ATV Trail, Kokopelli, White Rim, Rimrocker, Steelbender and the Great Western Trail. Tap one to see its system name.
- **County dirt roads:** Class D (county backcountry) and unpaved Class B roads, at zoom 11 and closer. The data flags roads that are 4WD-only, gated, seasonal or authorized-only.
- **Land ownership** (Utah Trust Lands Administration) for judging unofficial tracks: private and tribal land show red, and state trust land is gray. Trust land is closed to vehicles except roads with public access rights.

**Idaho**
- **Land status** (Idaho Transportation Department) for judging unofficial tracks. On state endowment land, unofficial tracks show as probably legal, because OHVs are allowed there unless posted closed. Gated roads are open only to vehicles 50" or narrower. Fish & Game land, parks and tribal land are handled too.
- **Motorized hunting rule:** if your trip date falls between Aug 30 and Dec 1, Idaho Fish & Game hunt units with the rule get orange outlines. Tapping a route inside one explains the rule: big-game hunters can only use motor vehicles on roads a full-size car can drive.

## Where the data comes from

Both are free public map services, queried live for whatever area is on screen (zoom 10 or closer):

- **US Forest Service Motor Vehicle Use Maps (MVUM)**: the official, legally binding list of which roads and trails in each National Forest are open to which vehicles and on which dates.
  `apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_01/MapServer` (layer 1 roads, layer 2 trails)
- **BLM Ground Transportation Linear Features (GTLF)**: BLM roads and trails with their OHV designation (open / limited / closed) and surveyed route class (2WD, 4WD high clearance, ATV, single track…).
  `gis.blm.gov/arcgis/rest/services/transportation/BLM_Natl_GTLF_Public_Display/MapServer` (layers 0–3)

- **BLM OHV area designations**: published per state (Colorado, Utah, Arizona, California, Oregon/Washington). These areas show where you can drive anywhere, where any existing route is OK, and where everything is closed. Other states don't publish this data yet.
- **Forest Service land ownership** (`EDW_BasicOwnership_01`): used to tell when an unofficial track is on National Forest land.
- **OpenStreetMap** (read from [OpenFreeMap](https://openfreemap.org)'s free vector tiles): crowd-mapped dirt tracks and unpaved roads. They appear at zoom 13 and closer. Not official. Use them for finding routes, and check signs on the ground.

**Important:** "Open" means legally designated open. It does not mean the road is passable. Snow, mud, washouts, fire and emergency closures aren't in either dataset, so call the ranger district or BLM field office before a trip. BLM doesn't publish season dates nationally, so seasonal BLM routes show as blue.

## Vehicle rules

| Vehicle in the app | Forest Service classes that let it on |
| --- | --- |
| Street-legal 4x4 (Samurai, Jeep, truck) | Passenger vehicle, high-clearance vehicle, 4WD wider than 50" |
| AWD / high-clearance 2WD | Passenger vehicle, high-clearance vehicle, 2WD wider than 50" |
| Regular car | Passenger vehicle |
| Side-by-side wider than 50" | Other OHV wider than 50" |
| ATV / UTV 50" or narrower | ATV, OHV 50" or narrower, other wheeled OHV |
| Dirt bike | Motorcycle |

A Samurai is about 60" wide, so "50-inch" ATV trails are off-limits to it. The app gets this right.

The logic lives in `js/rules.js` and is covered by tests in `test/`.

## Run it

No build step. It's plain HTML, CSS and JavaScript modules.

```bash
npm start      # serves the folder at http://localhost:5173
npm test       # runs the rules tests (Node 20+)
```

Live at https://jcbjckmn.github.io/Zuktrails/ (GitHub Pages serves the `main` branch as-is). Every push runs the tests in `.github/workflows/test.yml`.

## Project layout

```
index.html          page shell + controls
css/style.css       styles (side panel on desktop, bottom sheet on phones)
js/app.js           map, loading, drawing, popups
js/sources.js       USFS + BLM service queries
js/rules.js         open/closed + vehicle logic (pure, tested)
test/               node:test unit tests
```

## Ideas for next

- Search trails by name or number
- Save favorite trails and get a heads-up when they open for the season
- Pull in state OHV trail systems (e.g. Colorado CPW, Utah) and state forests
- Difficulty ratings and photos from community sources
- Offline mode for no-signal areas (cache tiles and trail data for a region)
- Layer in current closures from forest alerts pages
