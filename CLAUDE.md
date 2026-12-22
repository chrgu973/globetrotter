# Globetrotter

Repo: `globetrotter`. Live site: https://chrgu973.github.io/globetrotter/

Geography games for a 9-year-old who loves geography.
UI language: English. Code, comments and docs: English.
Primary devices: tablet and mobile (touch first). Desktop must work but is secondary.

## Constraints
- Static site, hosted on GitHub Pages from `main`. No own backend, no build step.
- Live multiplayer (each player on their own device) uses Supabase Realtime only: broadcast messages and presence, no database tables, nothing stored. Project `globetrotter` (free plan, eu-north-1); URL and publishable key in `shared/config.js` (public by design). The host device owns the game state and broadcasts it; players send their moves to the host. Use `shared/room.js` for every multiplayer game.
- Vanilla JS (ES modules). D3 v7 + topojson-client + supabase-js (UMD) + qrcode-generator vendored in `/vendor` (no CDN dependency, versions in `vendor/README.md`).
- Game rules live in a pure `logic.js` per game (no DOM, no network) with `node --test` tests next to it. Run all: `node --test games/ shared/`.
- Service worker: code (HTML/JS/CSS) is network-first, `vendor/`, `data/` and `icons/` are cache-first. Add new files to `PRECACHE` in `sw.js` and bump `VERSION` when files are added or anything in `vendor/`, `data/` or `icons/` changes. Bump it on every release anyway: `APP_VERSION` in `shared/pwa.js` (shown on the start page) must equal it, so you can see which version a phone runs.
- Map data: Natural Earth via world-atlas (countries) and Natural Earth lakes + rivers (TopoJSON), vendored in `/data`. No tile servers, no labels on game maps (labels give away answers).
- Country names: `Intl.DisplayNames('en', {type: 'region'})` from ISO codes.
- Flags: flag-icons (SVG, 4x3), vendored as `vendor/flags/4x3/<iso2>.svg` for the 197 countries in `data/countries.json` (add a flag when a country is added). `sw.js` precaches every flag from that list. Do not use flag emoji (not rendered on Windows).
- Highscores and progress in localStorage only. No accounts.
- Snapshot data that changes over time (population etc.) in JSON with source and year noted.

## Project structure
```
index.html, hub.js      start page: Host / Join / Solo first, then the game
manifest.webmanifest    PWA manifest (relative start_url/scope)
sw.js                   service worker (offline cache), icons/ app icons
shared/map.js           reusable map component (all map games use it)
shared/room.js          live rooms on Supabase Realtime (multiplayer games)
shared/config.js        Supabase URL + publishable key
shared/geo.js           haversine distance, km formatting
shared/score.js         highscores in localStorage
shared/countries.js     country names, typed-name matching (matchCountries, suggestCountries: fuzzy + aliases)
shared/pwa.js           registers the service worker (import on every page)
shared/ui.css           shared styles, touch-first
shared/party.js         host / join / solo shell for round-based multiplayer games (lobby, change game, timer, scorebar, results)
shared/games.js         the list of games (start page, "Change game"), hubUrl / gameUrl
shared/party.css        styles for party games
shared/rounds.js        pure round engine (pick item, answers, reveal, winners, tiebreak); tested via each game's logic.test.js
shared/players.js       player list, names, avatars, colours (pure)
shared/dom.js           small DOM helpers ($, el, toast, segmented fields)
shared/country-pool.js  countries per continent and level (Easy = well-known countries), pure
shared/quiz.js          rules of the "which country is it?" quizzes (options, answers, scoring), pure
shared/quiz-game.js     their play screen: options, typing with suggestions, reveal, solo modes (Picture Quiz, Flag Quiz, Guess the Country)
shared/quiz.css         styles for quiz-game.js
data/                   countries + water (lakes, rivers) TopoJSON, sweden-10m.json (detailed Sweden map), countries.json, cities.json, peaks.json, pictures.json + pictures/ (Picture Quiz), flags.json (Flag Quiz look-alikes and zoom windows), shapes.json (Guess the Country outlines and similar shapes), SOURCES.md
vendor/                 d3, topojson-client, supabase-js, qrcode-generator, flags/ (flag-icons)
games/<game-name>/      one folder per game (index.html + game.js + logic.js + assets)
tools/flags/            scripts that build data/flags.json (Node + sharp; not part of the site)
tools/shapes/           script that builds data/shapes.json (plain Node; not part of the site)
```

## Hosting rules (GitHub Pages project site)
- The site is served from a sub-path (`https://<user>.github.io/<repo>/`).
- Use relative paths only (`./data/...`, `../../shared/...`). Never root-absolute paths like `/images/...`.
- Service worker and manifest must use relative scope and start_url.
- Images: WebP, max 800 px wide, target under 150 KB each.

## Shared country data (data/countries.json)
One record per country, used by every game:
`{ iso2, iso3, mapId, name, aliases: [], continent, capital, population, populationYear, areaKm2, lat, lon }`
- 197 countries. `mapId` is the feature id in the world TopoJSON (`countryLayers` in `shared/map.js` fixes the ids Natural Earth lacks); `lat`/`lon` is a label point inside the country (used for tiny-country tap circles).
- `name` is the canonical English display name (always show this, never the user's typed input).
- `aliases` covers common alternatives (e.g. "UAE", "USA", "UK", "Holland", "Czechia"/"Czech Republic").
- Population (World Bank, 2025) and area (CIA World Factbook, total area incl. inland water): snapshots, sources and years in `data/SOURCES.md`.

## Mobile and tablet requirements
- Mobile first, portrait as default layout; landscape must also work.
- Use `100dvh`, respect safe areas (`env(safe-area-inset-*)`).
- Tap targets at least 48x48 px. Large, readable fonts.
- Use Pointer Events, not separate mouse/touch handlers.
- Viewport: `width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no` so only the map zooms, never the page.
- Disable double-tap zoom and text selection on game areas (`touch-action`, `user-select: none`).
- Installable as a PWA (manifest + service worker) so it can run from the home screen and offline.

## Map component (shared/map.js)
- One reusable component used by every map game.
- Zoom and pan via d3-zoom (pinch, drag, wheel). Must never zoom or scroll the page.
- Map container: `touch-action: none`.
- Visible +, - and reset buttons (children may not discover gestures).
- Distinguish tap from pan: a drag must not register as an answer.
- Small countries (e.g. Luxembourg, Vatican, Caribbean islands): circle markers (`targets` option) for countries smaller than about 9 px on screen; a tap in the sea snaps to the nearest circle within 22 px, a tap on land only within 6 px. A sea tap within 4.5 px of a coast counts as that country (a near miss), unless it is on a circle. `showTargets: false` hides them (Find the Country Hard). `borders: false` hides internal borders (coastlines stay).
- API sketch: `createMap(container, {projection, region, onTap(feature | lonLat)})`, plus `highlight(id, style)`, `zoomTo(feature)`, `reset()`.
- The map fills all remaining viewport height (flex: 1). In the earlier version the map used about a third of a phone screen and left the rest empty, which is why zooming was needed so often.

## Shared quiz rules (all multiple-choice games)
- Distractors are not random: pick from the same continent/region, and in harder levels similar shape or similar flag colours. (Earlier version showed Afghanistan next to United States, which is too easy.)
- Never show two options that are visually identical for the question type (e.g. Indonesia/Monaco flags, Chad/Romania flags, and in grayscale mode any flags that become identical without colour).
- After an answer: show correct/wrong clearly, highlight the right option, and wait for a "Next" tap (or at least 2 s). Wrong answers are a learning moment and must not flash past.
- No lingering focus/hover state on the next question's buttons (tap targets on touch must look unselected).
- Optional timer, off by default on Easy.

## Party games (host or solo)
Games are played either as a hosted game (every player on their own phone) or as a "Solo game". Never call it "practice" in the UI. `shared/party.js` provides the lobby, "Change game", timer, scorebar and results; each game supplies its rules (`logic.js`), settings fields and play screen.
- The start page (`index.html` + `hub.js`) is the only menu: Host a game / Join a game / Solo game first, then the game. Name and animal are picked there. It opens a game page with `?host=CODE`, `?join=CODE` or no parameter (the game's solo setup, "‹ All games" goes back). The URL stays, so a reload carries on.
- Host a game: a 4-letter room code + QR code (join link: the start page with `?room=CODE`); the host also plays. Others join with code, name and an animal avatar; the start page finds the host's game (`findRoom`, the host's presence carries the game). No shared screen.
- A room outlives a game: Realtime channel `room:CODE`, not per game. The host can "Change game" in the lobby and after a game; ✕ during a game brings everyone back to the lobby. Every phone follows the host to the new game page (a `switch` message, plus the host's presence and the `game` in its state for phones that missed it), with the same code, players and colours (`globetrotter.room` in localStorage) and new scores.
- Robustness: host state saved in localStorage (a reload continues); the start page offers "Continue hosting" / "Rejoin room"; players send a heartbeat so the host does not wait for players who left. A round ends when the timer runs out or every connected player has locked in.
- Answers: each game decides. Closest Wins: tap to place or move the pin, then "Lock in" (when the timer runs out, the pin counts where it is). Find the Country: the first tap is the answer (no Lock in: on Hard a highlighted guess would show the borders). Others' answers stay hidden until the reveal. Host taps "Next".
- Solo game: no timer, 10 questions, offline, best result saved per map and level.

## Built first: Closest Wins (games/closest-wins/)
Inspired by the "Närmast vinner" segment in På spåret, in English. A city or a mountain peak is named; every player drops a pin on their own device; the closest pin (rounded km, exact ties share) gets 1 point. First to 3/5/7 wins; players reaching the target together play tiebreak rounds (only they pin, no points).
- Find: cities (`data/cities.json`) or mountain peaks (`data/peaks.json`, height shown; no Sweden map for peaks).
- Levels: Easy (capitals + famous cities / famous peaks, country shown), Medium (all, country shown), Hard (all, country hidden until the reveal; on the Sweden map the hint is the province).
- Host settings: find, map (Europe, Asia, Africa, North America, South America, Oceania, World, Sweden), level, first to 3/5/7 points, timer 10/20/30 s or off.
- Reveal: true location, all pins, dashed lines, distances, zoom to fit.
- Solo game: lowest total km is the highscore.
- Maps: each region in `REGIONS` (`shared/map.js`) has a projection and bounds; cities and peaks carry a `region` field. World asks places from all continents. Sweden has its own towns (region `sweden`) and a detailed 1:10m map (`detail` in `REGIONS`). Lakes and rivers are drawn on every map (no labels).

## Games (build in this order)
1. Find the Country (games/find-country/, built): a country name is shown, tap it on the map. Host or Solo game.
   - Map: Europe, Asia, Africa, North America, South America, Oceania or World (a country can be on a second map, e.g. Turkey in Europe, Russia in Asia).
   - Levels: Easy (big, well-known countries), Medium (all countries, borders shown), Hard (all countries, no internal borders and no tiny-country circles).
   - The first tap is the answer, on every level. A tap in the sea is not an answer ("That's the sea").
   - 10 countries per game. Hosted: everyone right gets 1 point, most points wins, ties share the win. Optional timer (countdown per round): then every player's answer time is shown, added up, and the fastest total breaks a tie (no answer = the whole round).
   - Solo: optional stopwatch (total answer time over the game, reveals not counted); the best is most right, then fastest. Answer times are measured on each phone, from the question appearing to the tap.
   - Reveal: right country green, own wrong pick red, others' wrong picks light red, capital shown; zoom to fit.
2. (Dropped: "Where Is the City?" was too similar to Closest Wins, which covers it in Solo game.)
3. Flag Quiz (games/flag-quiz/, built; port of the earlier Guess the Flag): a flag is shown, name the country. Host or Solo game, same play screen and solo modes as Picture Quiz (`shared/quiz-game.js`).
   - Settings: Countries from (a continent or the world), Level, Flag, (hosted) Timer, (solo) Mode.
   - Level: Easy = well-known countries, pick from 6 (others as well-known); Medium = all countries, pick from 6 with look-alike flags first (same layout and colours: Nordic crosses next to Sweden); Hard = all countries, type the name (same fuzzy matching as Picture Quiz).
   - Flag: Whole; Zoomed in (a 45% window, about 2.2x, on the part that sets the flag apart from all others, not a plain colour field); No colours (CSS `filter: grayscale(1)`). The reveal zooms out and brings the colours back.
   - Options are from the same continent and never look the same as the asked flag in that look (identical flags: Chad/Romania, Indonesia/Monaco; without colours: same layout in similar shades, e.g. Italy/Nigeria, Austria/Netherlands; zoomed: the zoomed part appears somewhere on the other flag, e.g. Poland/Czechia). Typing such a look-alike counts as right, with a note ("Armenia's flag looks just the same without colours").
   - All flag comparisons are precomputed in `data/flags.json` (see `data/SOURCES.md`).
   - Best saved per continent, level, flag and mode.
3b. Guess the Country (games/guess-country/, built): the outline of a country is shown, name the country. Host or Solo game, same play screen and solo modes as Picture Quiz (`shared/quiz-game.js`).
   - Settings: Countries from (a continent or the world), Level, Hint (only for the world), (hosted) Timer, (solo) Mode.
   - Level: Easy = well-known countries, pick from 6; Medium = all countries, pick from 6 with the most similar shapes of the continent first; Hard = all countries, type the name.
   - Outline from the 1:50m world (same merge and id fixes as the maps), Mercator turned to the country, fitted to the box, no labels. Far-away parts are left out (France without French Guiana, the USA without Alaska and Hawaii, Norway without Svalbard). Countries with no recognisable outline at this scale (Tuvalu, Vatican City, Monaco, scattered atolls; 21 in all) are never asked. All precomputed in `data/shapes.json` (`tools/shapes/build.cjs`, see `data/SOURCES.md`).
   - Hint: a small globe in the corner shows the continent. The reveal zooms out so the neighbours appear around the country, and the globe turns to the country (red, with a ring for small ones).
   - Best saved per continent, level, hint and mode.
   - Later: Worldle-style distance and direction hint after each wrong guess.

4. Picture Quiz (games/picture-quiz/, built; port of the earlier GeoMaster): an illustrated scene of a country is shown, guess the country. Host or Solo game.
   - The 123 scene images from the old GeoMaster repo, as 800 px WebP (about 35 KB each) in `data/pictures/img-001.webp`… with neutral, shuffled ids so file names do not reveal the answer; `data/pictures.json` maps id to country and picture level. The service worker precaches them all (about 4 MB).
   - Levels: Easy = the well-known pictures (easy + medium, 84), pick from 4. Medium = all 123 pictures, pick from 6. Hard = all pictures, type the name.
   - Options: the answer and others from the same continent, as well-known as the answer where possible (big countries next to Canada, small ones next to Montenegro, so the answer is never the odd one out).
   - Typing: suggestion chips while typing (tap one to fill the input, the keyboard stays open). Send accepts a clear country; a name that fits two ("Congo", "Irak") asks "Which one?"; something that is not a country says so and is not sent.
   - Free-text matching (`matchCountries` in `shared/countries.js`): case-insensitive, ignore accents and punctuation, accept aliases, accept small typos (1 for names up to 6 letters, 2 for longer; swapped letters count as one; abbreviations of 3 letters or less must be exact). An exact name wins over a typo of another one (Austria / Australia).
   - The first answer counts. With a timer, a clear name typed but not sent counts when time runs out (as the whole round's time).
   - Answer reveal always shows the canonical name, flag and capital; Easy colours the right option green and a wrong pick red.
   - Input and submit button must be fully visible on a 375 px wide screen, and stay visible when the on-screen keyboard is open: the play screen takes the visual viewport's height (`--vvh`), and the question and scores hide while the keyboard is open.
   - Hosted: 10 pictures, every right answer 1 point, most points wins; optional timer 10/20/30 s, then the fastest total time breaks a tie (as in Find the Country).
   - Solo: Normal (10 pictures), ⚡ Time trial (10 s each) or 🎓 Training (every picture of the level, "Show the answer", no score). Best saved per level and mode. The old "Head to Head" (same device) is replaced by hosting.
5. Country Ladder (games/country-ladder/, built; port of the earlier Geoladder, Hitster style): place country cards in the correct order by population or area. Host or Solo game.
   - Both: sort by population or area, countries from a continent or the world. Tap a + to preview the card there, then "Place it here".
   - Hosted (turns, Hitster style): one shared ladder that everyone sees. Players take turns in order; the player whose turn it is gets a new card (only they can place it). Right: the card stays, next player. Wrong or no answer: that player is out of the round and the card is thrown away. The last player left wins the round (+1 point). The next round starts with a new ladder and the next player in the list goes first (round 2: player 2). Host settings: Easy (well-known countries) / Hard (all), first to 2/3/5 points, time per turn (off: the host can skip a player who is offline). After a right card the next turn starts by itself (2.5 s); after a wrong one the host taps Next. If the cards run out, everyone still in gets the point. Players who join during a round play from the next round. Whose turn it is must be obvious: my turn = green header "👉 Your turn!", glowing "Your card" and a short vibration; someone else's turn = grey header with their name and a greyed card without + buttons.
   - Solo: your own ladder, 10 cards, 1 point per right card. Easy (well-known) / Medium (all): a wrong card moves to its right place; Hard (all): a wrong card is thrown out. Best saved per sort, region and level.
   - Vertical ladder, not horizontal: lowest at the bottom, highest at the top (label both ends).
   - Each placed country is a compact row (name, flag, value), about 48-56 px tall, so 10-12 rows fit on a phone in portrait without horizontal scrolling.
   - Insert by tapping the gap between two rows; gaps get a clear + target of at least 48 px tap height.
   - The card to place is pinned at the bottom of the screen.
   - After placing: animate the card into its slot, show clear right/wrong feedback, keep the new row visible (scroll it into view if needed).
   - Wrong placement: show where it should have gone, then remove it (Hitster rule) or keep it in the correct spot (easy mode).
   - No decorative phone frame; use the full viewport. Title must never be clipped.
   - Hosted on own phones (shared/party.js) instead of 2 players on one device.

6. Practice pages (from the earlier version): "All countries" (browse outlines with names) and "All flags" (browse flags with names). Filter by continent, search box, tap a card to see facts (capital, population, area, location on a small map).

Later candidates: border journey (travel via neighbouring countries), higher or lower (population/area), capitals memory.

## Definition of done per game
- Playable on a phone in portrait with one hand.
- Rounds of about 10 questions, score shown at the end, highscore saved.
- No console errors. Works offline after first load.
