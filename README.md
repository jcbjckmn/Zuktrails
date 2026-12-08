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

Dashed lines are trails, solid lines are roads. Tap any route for every vehicle class, its season dates, and a directions link.

## Install it on your phone

ZukTrails is an installable web app (PWA). On Android it installs as a real app with its own icon in the app drawer and opens full screen.

- **Samsung / Android (Chrome or Samsung Internet):** open https://jcbjckmn.github.io/Zuktrails/ and tap **Install ZukTrails app** in the panel. You can also use the browser menu: **Install app** in Chrome, or **Add page to → Apps screen** in Samsung Internet.
- **iPhone (Safari):** tap Share, then **Add to Home Screen**.

The app works without signal for areas you've already looked at, since recently viewed map tiles and trails are kept on the phone.

## Where the data comes from

Both are free public map services, queried live for whatever area is on screen (zoom 10 or closer):

- **US Forest Service Motor Vehicle Use Maps (MVUM)**: the official, legally binding list of which roads and trails in each National Forest are open to which vehicles and on which dates.
  `apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_01/MapServer` (layer 1 roads, layer 2 trails)
- **BLM Ground Transportation Linear Features (GTLF)**: BLM roads and trails with their OHV designation (open / limited / closed) and surveyed route class (2WD, 4WD high clearance, ATV, single track…).
  `gis.blm.gov/arcgis/rest/services/transportation/BLM_Natl_GTLF_Public_Display/MapServer` (layers 0–3)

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
