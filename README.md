# Blokvane data

Every copy of Blokvane reads `fixes.json` from this repo once a day. It lets us fix
YouTube, Facebook, Instagram and streaming ads, and add or remove a blocked address,
without a new version of the extension.

`fixes.json` holds data only: names, CSS selectors, words and domains. Blokvane checks
every entry and drops anything that doesn't look exactly right. Nothing here runs as code.

## What each part does

| Part | What it does |
|---|---|
| `youtube.deleteKeys`, `youtube.adRenderers` | New names YouTube uses for ads in its page data |
| `youtube.keepKeys` | Stop removing a name (if it ever breaks YouTube) |
| `youtube.skipButtons`, `youtube.enforcement`, `youtube.shortsAd`, `youtube.overlayClose` | New CSS selectors for Skip buttons, "ad blocker" popups, Shorts ads |
| `facebook.markers`, `facebook.adKeys`, `facebook.words`, `facebook.adLinks` | New signs of sponsored posts on Facebook and Instagram |
| `instagram.words`, `instagram.adLinks` | Instagram only |
| `streaming.<service>`, `streaming.skipWords` | New ad markers on Netflix, Prime Video, Twitch, Spotify and others |
| `block.domains` | Extra ad or tracker addresses to block (never shared services like fonts or CDNs) |
| `allow.domains` | Emergency: stop blocking an address that breaks sites (at most 100) |
| `hide.generic`, `hide.sites` | Extra boxes to hide, everywhere or on one site |
| `unhide.generic` | Emergency: stop hiding a box that breaks sites (at most 300) |

Rules from this file can never override what a user blocked, paused or allowed,
the malware and phishing lists, or Kid mode.

## Safety limits (built into the extension)

Even if this repo were ever taken over, Blokvane drops anything that could do real harm:

- **CSS selectors** (hiding, clicking or spotting ads) must name something specific: a class
  (`.ad-box`), an id (`#ad-top`), a custom element (`ytd-ad-slot-renderer`) or an attribute
  (`[id^="div-gpt-ad"]`, `[data-ad-slot]`). Dropped: `*`, `html`, `body`, plain tags like `div` or
  `button`, page wrappers like `#root` or `.container`, `:has()`, `:is()`, `:where()`, and
  attributes like `lang` or `dir`. A hiding rule can never hide the page itself.
- Every selector must also **name an ad** on the element it hides, clicks or spots: a word like
  `ad`, `ads`, `sponsored`, `advert`, `doubleclick` or `taboola` in its class, id, tag or attribute
  (`skipButtons` may say `skip`, `enforcement` may say `enforcement`). A short word only counts
  when it stands apart: `[class*="ad"]` also matches "header" and "loading", so it is dropped,
  while `[class*="-ad-"]`, `[class^="ad-"]` and `.ad-box` are fine. `banner` and `promo` don't count
  (sites use them for their own headers and coupon boxes).
- **block.domains** can't hold shared services or work sites, a parent of one (`googleapis.com`),
  a whole address ending (`co.uk`, `github.io`, `netlify.app`, `r2.dev`), or a big platform's own
  image and video servers (`fbcdn.net`, `ggpht.com`, `twimg.com`...).
- **allow.domains** can't hold a known ad or tracking company, a big platform (`google.com`,
  `youtube.com`, `amazon.com`... and anything under them), an address that starts like an
  ad server (`ads.`, `pixel.`, `analytics.`...), or a whole address ending.
- **unhide.generic** can't switch off Blokvane's core ad hiding (`.adsbygoogle`, `.ad-banner`...),
  and **youtube.keepKeys** can't stop the core YouTube ad removal (`adPlacements`, `adSlots`, `playerAds`).

## Daily auto test

Every day a GitHub job (in the private app repo) runs Blokvane's Protection test with the
online ad block tests, picks the ad and tracker addresses that got through, checks popular
sites still work without them, and adds them to `block.domains` here. It only adds addresses
that AdGuard's public ad and tracker list already has, at most 25 a day, and never blocks
shared services, work sites or anything in `autotest/never.json`.

- `autotest/log.json`: what each daily run did (newest first)
- `autotest/never.json`: addresses the auto test must never add, like `["example.com"]`

To undo an address: remove it from `block.domains`, and add it to `autotest/never.json`
so it isn't added again. If it broke sites, also add it to `allow.domains` for a day.

## Templates

`templates/index.json` is the free list of extra Signage templates. In the Signage Studio they
show under "More templates" in the Templates window, and in their own categories next to the
built-in ones. Blokvane only downloads the list when someone opens "More templates" (or presses
"Check for new templates"), at most once a week after that (a part that could not be downloaded is
tried again the next time), keeps it on that computer, and sends nothing about anyone.

The list has two parts:

- `templates`: hand-made templates, one per line (at most 500).
- `packs`: more files of templates, one per category, in `templates/packs/` (at most 60 packs,
  400 templates and 2 MB each, 2000 templates and 24 MB in all). Blokvane only reads packs over https,
  on the list's own site and in its folder.

```json
{ "templates": [
    { "id": "pi-day", "name": "Pi Day", "cat": "Education", "color": "blue", "tags": ["pi day", "math", "march"], "wide": { ... }, "tall": { ... } }
  ],
  "packs": [
    { "url": "packs/restaurants.json", "cat": "Restaurants", "count": 40 }
  ] }
```

**The packs are built, not written by hand.** Each template in them comes from a short spec in
`templates/src/` (a layout, a color set and the words), and the builder makes its wide and tall
slides with Blokvane's own code. See [templates/src/README.md](templates/src/README.md) for how
to write specs, with examples. The tools (they need Node.js; the path is the extension folder of
the app repo, the one with `manifest.json`):

| Command | What it does |
|---|---|
| `node tools/build-templates.js ../blokvane/blokvane` | Builds every spec in `templates/src` into `templates/packs/*.json` and updates `templates/index.json` (the hand-made templates stay as they are). Writes nothing if any template has a problem |
| `node tools/check-templates.js ../blokvane/blokvane` | Checks the whole list as it will go live, and loads it the way Blokvane does |
| `node tools/sheet-templates.js ../blokvane/blokvane` | Contact sheets: pictures of the templates, wide and tall (`--src` for the specs, `--filter=menu` for some). Needs Playwright |
| `node tools/kit-info.js ../blokvane/blokvane` | What a spec can use: layouts and their options, palettes, fonts, categories, holidays, drawings |

| Part of a template | What it is |
|---|---|
| `id` | Short lowercase words with dashes. It must not be the id of another template, built-in or online (Blokvane puts `more-` in front) |
| `name` | The name people see |
| `cat` | A category (below). Anything else shows as "Other" |
| `color` | For the color filter: red, orange, yellow, gold, green, teal, blue, navy, purple, pink, brown, sand, black, pastel, coral or rainbow |
| `tags` | Words people might search for (at most 20). Search also finds words that mean the same, like "sale" for "discount" |
| `when` | Optional: when the template makes sense, as a schedule rule (`year` for a date, `nth` for "the first Friday of June", `week` for weekdays), or the name of a holiday Blokvane knows, like `"halloween"`. Leave it out for templates that fit any time |
| `palette` | Its eight colors by role, so people can recolor it exactly with "Make it yours" (the builder adds it) |
| `wide` | The slide for a wide screen (16:9) |
| `tall` | The same slide made for a tall screen (9:16). Without it, tall screens get the wide one |

The categories, in the groups the Studio shows them in:

| Group | Categories |
|---|---|
| Celebrate | Holidays, Seasons, Celebrations, Events |
| Food and drink | Restaurants, Menus, Cafes and bakeries, Bars and nightlife |
| Shops and services | Retail, Sales and deals, Beauty and spa, Cars and auto, Real estate, Pets, Home services, Finance and law |
| Work | Business, Office life, Numbers and charts, Marketing and social |
| Learning | Education, College, Kids and youth |
| Health and fitness | Healthcare, Fitness, Wellness, Sports |
| Community and travel | Worship, Charity and fundraising, Public services, Hotels, Travel |
| Info and safety | Info screens, Safety, Split screens |

**Pictures are left out.** A template here can only hold words, colors, drawings, shapes and
widgets: pictures, videos, links and parts of websites become empty areas people fill with their
own photos. Every template also goes through the same checks as a saved slideshow, so this list
can never put anything harmful on a screen.

**To add a hand-made template** (one you made in the Studio):

1. Make the slide in the Signage Studio (for a wide screen, and a tall one if you like).
2. Use "Save as a template file" to export it.
3. Open that file and copy the template in it (the part with `id`, `name` and `wide`) into the
   `templates` list in `templates/index.json`, on its own line, with a comma after the template before it.
4. Give it a new `id`, the right `cat`, a `color` and a few `tags`.
5. Run `node tools/check-templates.js ../blokvane/blokvane`.
6. To try the list before it goes live, put its raw GitHub address (from a branch) into
   "Template list address" under "More templates" in the Studio, and set it back afterwards.

## Boo Box and Elements

`boobox/` holds the lists behind Boo Box in the Signage Studio: moving stickers Blokvane drew,
animated emoji (Noto Emoji Animation by Google, CC BY 4.0), moving words and moving
backgrounds. `elements/` holds the icons in Elements (Tabler Icons, MIT, without logos of companies,
products or organizations).
Blokvane downloads a part only when someone opens it, keeps it on that computer, checks it again
at most once a week, and sends nothing about anyone. Every sticker, emoji and icon is checked
with Blokvane's own rules before it is shown, and none of it can run code.

How they are built and checked (`node boobox/tools/build.js`, `node boobox/tools/check.js`), what
each file holds and where each part comes from: see [boobox/README.md](boobox/README.md).

## The pet or baby monitor (`go/monitor.html`)

Blokvane Monitor is the fourth small app on `app.blokvane.com/go/` (next to BV Remote, BV Games and
BV Ad Block): a monitor made from any two devices. One is the camera and stays in the room, the
others watch, listen and talk. It is one page for every place it runs: a browser, an icon on the
home screen, and the Blokvane app (which shows it as its own Monitor screen and opens it for a
scanned code).

- What is after the `#` says what to do: nothing (the first page), `c.<secret>` (this device is the
  camera of that monitor), `w.<secret>` (watch it) or `all` (every camera this device watches, on
  one screen). The secret is the whole key. The older `index.html#mon.<secret>` and
  `#monv.<secret>` links are handed over by `go/m/camera.js`. A watching device can also show a
  code itself ("Show a code"): the phone that scans it becomes the camera.
- The two devices meet in a room made from the secret (`go/live-kit.js`, label `bvmon`), then
  picture and sound go straight from one to the other (WebRTC). What a watching device asks of the
  camera, and what the camera tells it, goes on that same line. Nothing passes through Blokvane's
  server, there is no account, and there is no relay for the picture: on a mobile network that
  does not let two devices connect directly, the page says so.
- Alerts while Monitor is closed on the watching phone (`go/mon-push.js`, `go/sw.js`): that phone
  asks its browser for notifications and hands the address it gets to the camera, over their own
  line. The camera locks each alert for that one phone (RFC 8291) and gives it to Blokvane's
  server (`POST https://blokvane.com/v1/mon/push`), which signs it as coming from Blokvane (RFC
  8292) and passes it on to the browser maker's notification service. The server can't read it and
  keeps nothing. `sw.js` shows it, in the phone's language, and a tap opens the camera. An iPhone
  or iPad does this only from the icon on the Home Screen. Inside the Blokvane app for Android the
  app itself keeps watching in the background instead (a lasting notification, and one for each
  alert).
- "Show on a TV" opens this same page on the TV as `monitor.html?tv=1#w.<secret>`: the TV watches
  the camera like any other device. From Chrome on Android and from the Blokvane app that is
  Google Cast, to Blokvane's own screen on the TV (`play/cast.html`, which shows the page in a
  frame); on a computer it is the browser's own "Cast" window; an iPhone mirrors its screen.
- Talking back needs no reconnecting: the watching device's first offer already carries a silent
  sound track, and "Talk" puts the microphone in its place.
- `go/mon-sense.js` is what the camera notices by itself, all on the camera device: loud sound
  (next to how quiet the room usually is), the kind of sound (a small model, YAMNet), movement (a
  lamp switched on does not count), a sleeper moving again after ten quiet minutes, and people,
  dogs and cats coming into the picture (a small model, EfficientDet-Lite0). The models and their
  engine are in `go/ml/` (MediaPipe Tasks 0.10.21, Apache 2.0; see `go/ml/NOTICE.txt`), about 24 MB,
  loaded only by a camera that is asked to tell sounds apart or to look for people. How well they
  work was measured with real recordings and photos; the numbers are at the top of
  `tools/test-monitor.js`.
- The camera's microphone is asked for without the browser's noise suppression: with it, a baby's
  cry is no longer recognized (measured).
  The same model says what a sound was ("A voice", "Music", "Knocking"...), for the list a person
  reads: a name is given only when the model is sure, and the sound stays "Sound" otherwise. Each
  name was measured with 2,540 real recordings (the table is in `tools/test-monitor.js`).
- `go/mon-clips.js` keeps the list of events, about twelve seconds of the sound of each one (from
  two and a half seconds before the noise began, as a plain WAV file) and, only when recording is
  on, a short clip of each, in the camera device's own browser storage. A watching device plays a
  sound or a clip by asking the camera for it. The few voice messages a person records for the
  room are kept there too, until that person removes them.
- The camera can play in the room: eight calming sounds made note by note on the device (one of
  them can start by itself when it hears crying), the recorded voice messages, and short sounds
  that make a pet look up. A camera that is stopped, or whose page leaves the phone's screen, goes
  silent at once.
- The report draws the last hours as one line of time from the camera's own list: what it noticed,
  the longest quiet stretch, and when the camera was not on.
- `go/stores.js` holds the app's addresses in the stores. They are empty until the app is in a
  store; then every page offers "Get the app".
- `.well-known/assetlinks.json` lets Android open `go/monitor.html` in the Blokvane app (it names
  the app and the key the app is signed with: when that key changes, the fingerprint here changes
  too).
- Its words in six more languages are in `go/lang/mon-<code>.js`. `node tools/test-monitor.js`
  checks them, the files and the page's rules, that an alert is locked the standard way (the very
  bytes of the example in RFC 8291), how a sound gets its name, and that the sound of an event
  starts before the noise.

## Party games on any browser (`play/`, `go/`)

The party games (`play/`, the TV) and the phone page (`go/`) also run on older browsers, like the
ones inside smart TVs from 2018 to 2020 (Chrome 53 to 69) and older phones:

- `go/compat.js` loads first on both pages. It adds what those browsers lack (newer array and
  text functions, pointer events on older iPhones, gaps in flex boxes, `min()` for the TV's size)
  and only where a browser has no own version, so newer browsers run exactly as before.
- `play/*.old.js` and `go/*.old.js` are copies of the TV's scripts for browsers that can't read
  async functions. `play/async.js` finds out, and `play/boot.js` (the list of the TV's scripts and
  their versions: bump a script's `?v=` there when it changes) loads them only there. Make them
  again after changing one of those scripts: `npm i esbuild@0.24.0` (once), then `node tools/old-js.js`
  (`node tools/old-js.js --check` says if one is out of date).
- `python3 tools/old-css.py play/play.css play/imp.css play/gir.css play/world.css play/wlook.css play/bwlook.css play/trivia.css play/emoji.css go/go.css`
  adds the older way of writing newer CSS just before it, after a stylesheet changes. The phone
  page's own styles (in `go/m/party.js`) get the same. For the designed screens of Who's the
  Imposter?, Emoji Riddles, Where in the World? and Boo Who?, after they are made again:
  `python3 tools/old-css.py --inline play/imp-tpl.js play/imp-ph.js play/emoji-tpl.js play/world-tpl.js play/boowho-tpl.js`.
- Emoji Riddles is its own game: `play/emoji-game.js` (the TV), `play/emoji-tpl.js` (its designed
  screens: three question looks and three winner screens, made from the designs in
  `Games/Emoji Riddles`), `play/emoji.css` (its fonts, the lobby's Cinema Marquee, the green and
  red answers), `play/emoji-data.js` (its riddles, with their answers in all seven languages, loaded
  once the game is picked) and `play/sounds/e-*.mp3` (its music). The phones' screens for it are in
  `go/m/party.js`, with the winners' picture to share.
- Where in the World? is `play/world-game.js` (the TV: six modes, Classic, Bullseye, Lightning,
  Close-up, Knockout and Kids), `play/world.css`, `play/wlook.css` (its four lobby looks, Map Room,
  Orbit, Passport and Vintage Atlas, made from the designs in `Games/Where in the World`),
  `play/world-tpl.js` (its four winner screens), `play/icons/wmap.svg` (the designs' world map) and
  `play/sounds/wv-*.mp3` (its music). The phones' pin screen fits one screen on any phone, and only
  the map zooms (`go/m/party.js`). The map (`play/map.js`, pictures in `play/map/`) moves as one layer
  on the TV; a phone, an iPad or an iPhone draws each picture at its size on the screen instead
  ("flat"), since an iPhone's browser keeps a big layer at its full size in memory even when it shows
  small, and closes the page.
- Boo Who? is `play/boowho-game.js` (the TV: five modes, Classic, Superstar, Face-off, Lightning and
  Kids; Boo's funny line after every question; the scores every five questions), `play/boowho-tpl.js`
  (its designed screens, made from the designs in `Games/Boo Who`: three how-to-play looks, seven
  live-vote looks that draw the votes as they come in, and three winner screens), `play/bwlook.css`
  (its four lobby looks, Comedy club, Comic pop, Election night and Sleepover, and the screens' fonts
  and moves), `play/bw/<lang>.json` (800 questions in 13 categories and Boo's lines, ten for each
  moment, written for each of the seven languages, in the same order everywhere) and
  `play/sounds/bw-*.mp3` (its music). Each look takes turns from one game to the next, or the host
  picks one. The phones' vote screen, results and winners' picture are in `go/m/party.js`.
- Dominoes 151 is `play/dom-core.js` (the rules, the tiles, the tables and the borders, drawn the
  way the game in `Games/Dominoes 151` draws them, and its words in Iraqi Arabic; the TV and the
  phones share it), `play/dom-game.js` (the TV: the table with everyone's tiles face down, four
  modes, computer players in the empty seats, the deal, lock and round-end looks, the winners) and
  `play/dom-ph.js` (the phones: the table is on the TV only, so a phone shows the score, whose turn
  it is and its player's own tiles, to tap or to drag; the host's look sheet with its live preview,
  the computer players' names and faces, the moves of the round, and the winners' picture to share).
  `play/dom.css` is its first lobby, `play/fonts/dm-*.woff2` its fonts, and `play/sounds/d-*.mp3` its
  music; the tile sounds are made in the browser. The lobby has three looks, and the host picks one
  ("Lobby look"): Royal velvet (the one a new game starts with) and Starry night medals, drawn
  exactly as they were designed in `Games/Dominoes 151`, and Teal and gold, the first lobby. The two
  designed looks live in `play/dom-game.js` (`lobbyCss`, `lobbyDress`): the kit still builds the
  lobby, and a look dresses it (its colors and typefaces, shield or medal seats, its emblem, its
  tiles, the stars, the crown), in the designs' own sizes (a length of theirs is a share of the
  screen's height, so a look fits any screen). The table, the tiles and the border can be changed
  in the middle of a match (a setting marked `live` in a game's list may change while it is played).
  The winners' screen is one of five designs (Trophy in the spotlight, Royal crest, Gold medals,
  Stained glass window, Certificate with gold seal), drawn exactly as they were designed in
  `Games/Dominoes 151`; the host picks one ("Winner screen", the trophy unless they say otherwise).
  `play/dom-core.js` holds their drawings once, as lists of shapes, and draws them twice: as the
  TV's screen (1920 x 1080, sized to the screen) and, stood upright with Blokvane's mark at the
  foot, as the picture every phone shares (1080 x 1920, on a canvas, in that phone's own language).
  A winner's place shows their photo or their Boo (a phone knows the others' Boos and its own
  player's photo: the photos stay on the TV). A computer player the host gave no Boo gets one there
  too, always the same one for the same name, so the TV and the phones agree.
  Their typefaces come with the game: Playfair Display, Cinzel and Pinyon Script
  (`fonts/OFL-PlayfairDisplay.txt`, `OFL-Cinzel.txt`, `OFL-PinyonScript.txt`). The Playfair files
  are a changed copy (its figures that stand on the line are the ones it draws by itself), so they
  carry another name inside, as its license asks.
  Its own screens show no emoji. Instead a player sends one of the game's own stickers from their phone (one
  button opens them all; a tap sends one; one every four seconds at the most), and it shows on the TV
  only, by that player's seat, every sticker the same size. `play/stickers/ar/` is the Arabic pack
  (79 stickers, numbered 1 to 80: number 6 was taken out, and a number never moves to another
  picture), used when the game is played in Arabic; `play/stickers/en/` is the English pack
  (59 stickers), used when the game is played in English. A game in a language with no pack sends a
  short line in a bubble instead. `tools/stickers.py` makes the small files from the big drawings: it
  trims and resizes them and brings them all to the same visual size, and it frees the English ones
  of the slivers of their neighbours that were left on them when they were cut out of their sheets.
  Their sizes, their words and their groups are `STICKERS` in `play/dom-core.js`.
- Trivia's questions (`play/q/`) are made by the question bank's `build_q.js`. The Trick questions
  (category 33) have an eighth part: the line that explains the trick, shown on the TV and on every
  phone once the answer is out.
- The last screen of Where in the World?, Trivia, Guess It Right! and Boo Who? has a picture of the winners
  to share (a tall story picture, drawn on the phone in the game's own look).
- TVs near you: a phone on the same Wi-Fi as a TV finds it in a list (`BVLIVE.nearby` in
  `go/live-kit.js`). Two ways lead both to the same room, and each device uses both: Blokvane's
  server answers with the room of the network a request comes from (`/v1/near`: made from the
  address with a secret only the server has, and nothing is kept), and each device asks the free
  STUN servers for its public address and makes a room from a hash of it. The TV says there what
  it shows, never its join code: a Blokvane member's phone knocks with its host pass, and only then
  does the TV send it the game's link, sealed for that phone alone. The host can turn it off
  (Phones nearby can find this TV).
- Who may host (`go/pass.js`): the host signs in on their phone with a code Blokvane's server
  emails them, and the phone asks the server for a pass for that one game. The TV checks the
  server's signature with the public key written in `go/pass.js`, and that the pass names the phone
  that shows it. Everyone else joins without signing in. The pass says the plan: the free games
  (15 questions, the same ones each time; in Dominoes 151, 1 vs 1 to 51: a game's `free` fixes a
  few of its choices, and the host's phone marks the others Pro) or the full games with Pro.
- Handing the game over (`play/play.js`, `go/m/party.js`): the host can make any other player the
  host, from the players list or as they leave ("Make someone else the host"; or "End the game for
  everyone"). A Blokvane member with the same games or better simply becomes the host. Anyone else
  borrows the host's games, the full ones with Pro or the free ones, until they leave: the host's
  phone asks Blokvane's server for a pass for that hand-over (`/v1/games/lend`, it names both
  phones' own ids in that game), and the TV checks it like a host's pass. The player it was handed
  to can't pass it on, and the host who handed it over can take it back ("Take the host back").
  When that player leaves (or is away longer than a host may be), a Blokvane member here takes over
  with their own games, or the game is over. Each person has one hand-over at a time: the TV asks
  the server every 5 minutes if it still stands (`/v1/games/lend/check`), a newer one ends it, and
  so does an hour without reaching the server. The server keeps only a random id for each hand-over,
  and forgets it when the TV says it ended (`/v1/games/lend/end`), or a day after the last check.
- How the messages travel: sealed and signed on the devices, through the free public relays and,
  for a party game only, through Blokvane's own relay first (`wss://blokvane.com/relay`,
  `server/app/relay.py` in blokvane-app: it passes the sealed bytes on and keeps nothing). The TV
  sends the big things a phone needs once (`setup`), small changes after that (`lobby`), and a
  short heartbeat while a game runs, so a phone that missed something asks for it within seconds.
- More ways to a TV, all in the lobby and in Start a game: "Cast to a TV" (the browser's own Cast
  window, in Chrome and Edge on a computer), and "Play here too" (`play/duo.html`: the game and
  your own answers side by side on one screen, for a laptop on a cable or a mirrored phone).
- A slow screen (a TV's own browser) gets the calm look by itself: still pictures and no moving
  backgrounds (`k_calm` in `play/play.js`). The host can switch it in the game's settings.
- Each page says what it may load and talk to (the `Content-Security-Policy` line at the top of
  `go/index.html`, `go/games.html`, `play/index.html`, `play/duo.html` and `tv/index.html`), so
  the pages carry no scripts written into them: keep it that way.
- The Games app's camera (`go/go.js`, "Scan the QR code") reads a game's QR code on the TV with the
  phone's own reader where there is one (Android's Chrome) and with jsQR everywhere else (iPhones):
  `go/vendor/jsQR.min.js`, jsQR 1.4.0 from https://github.com/cozmo/jsQR (Apache License 2.0, its
  text in `go/vendor/jsQR-LICENSE.txt`), made smaller with esbuild 0.24.0 and otherwise unchanged.
  It loads only on a phone that needs it.
- The Games app's look, Silk waves (`go/go.css`, the `html.pt-night` part, with the sky drawn by
  `go/go.js`): by day or by night, as the phone is set, and the game screens always at night like the
  TV (`html.pt-dark`, from `go/m/party.js`). Its fonts are in `play/fonts`; every face of one font
  family must have the same weight range, or browsers don't use the family at all.
- Start a game (`go/m/party.js`): a signed-in host picks the game, its language and where everyone
  watches: a TV near you, a link for any screen (`play/#<game>.<language>.<code>`: the screen opens
  the game with the join code the phone made, and the phone joins it as the host by itself), or the
  computer the phone is linked to and its TV screens. The game and language go to the TV once the
  phone is its host.
- The short addresses for TVs are `blokvane.com/tv` (the TV screen page) and `blokvane.com/play` (the
  party games on a TV or a computer, the phone's side of the games on a phone). They are two doors in
  Blokvane's server (`server/app/web.py` in blokvane-app) that open the pages here.
  `tools/short-address/index.html` is a spare door that does the same on any plain file host.
- `play/wheel.js` is Trivia's category wheel, made from its design by
  `python3 tools/make-wheel.py "<the design's export>/source/Spin Wheel.dc.html" > play/wheel.js`.
  The TV and the phones both draw it from there.

## TV screens anywhere (`tv/`)

`tv/` is the page a TV opens with a screen's private link from Blokvane, like
`https://app.blokvane.com/tv/#s1.<secret>.<owner>`. GitHub Pages serves it
(Settings, Pages, Deploy from a branch, `main`, `/ (root)`) at Blokvane's own address,
`app.blokvane.com`: the `CNAME` file names it, and a DNS record for `app` points to
`blokvane.github.io`. `.nojekyll` tells Pages to serve every file as it is.

There is no server behind it. The page finds the computer with the slideshows through the same
free public relays Watch together uses, connects straight to it (WebRTC, encrypted), and copies the
slideshow player, that one screen's slideshows and their pictures and videos into the TV's browser.
`sw.js` plays them from that copy, so the screen keeps playing when the computer is off. The
secret after `#` never leaves the TV (browsers don't send that part to any website), and only
messages signed by the computer's own key are believed.

`wt-core.js` and `wt-net.js` are copies of `blokvane/lib/wt-core.js` and `blokvane/lib/wt-net.js`
in the extension (and of `go/wt-core.js` and `go/wt-net.js`). Copy them again when those change.

## Blokvane's list (the `lists` branch)

A robot (`.github/workflows/blokvane-list.yml`, every hour) runs `tools/build-lists.js`. It downloads the public block
lists Blokvane uses, checks them, puts them together into Blokvane's own list and publishes it on the `lists` branch.
The extension reads it from there (`blokvane/filters.js`), so each computer downloads one list, and for malware and
phishing only what changed.

The list also teaches. `meta.json` carries the addresses that scam pages crowd under (`hints`): a free page service, a
web host's temporary address or a scam site's own name with at least 300 listed scam sites under it and not one site
from this month's million most-visited sites. The extension treats a page under one of them as a warning sign, never
as a block, so the scam page put there tomorrow is noticed before any list has it. Nobody has to keep that list by hand.

Phones get more (`phone.json`). A phone blocks by name only, so blokvane.com takes every whole name from `ads.json`, and
this part adds what makes it smarter: the pop-up and pop-under ad servers the lists name (the extension stops those as
pop-ups, a phone only by name), the addresses in this repo's `fixes.json` (so an address added there reaches phones
within the hour), and the web endings where nearly every site is an ad, scam or malware server and next to no real site
lives (like `.cfd` and `.qpon`). Those endings are worked out from the numbers every hour: at least 500 listed sites on
it, at most 30 of this month's most-visited sites, and listed ones at least 100 times as many. A phone then blocks
every name there, so the next throwaway ad address is stopped before any list has it; the real sites on them stay
open. Never in it: a shared platform, a company's own site, a popular site, a name on a big shared network, or an
ending everybody uses (`.com`, `.net`, a country's own two letters ...). blokvane.com follows it every hour, and checks
it again before it uses it.

- `tools/lists/sources.json`: the lists it is made from and their licenses. Only lists that allow use in a paid product.
  Malware and phishing sites come from Phishing.Database, uBlock's badware list, MetaMask's and polkadot{.js}'s lists of
  fake crypto sites, and TweetFeed (whole scam sites that security researchers reported in the last 30 days).
- `tools/lists/filters.js`: a copy of the extension's `blokvane/filters.js` (the compiler). Copy it again when that file changes.
- `tools/lists/never-block.json`: sites the security list never blocks: shared platforms, companies' own sites, big real
  sites that a list named by mistake, and shared storage addresses (the extension's `background2.js` has the short lists too).
- `tools/lists/popular-sites.txt.gz`: a copy of the established popular sites: the ones among the 500,000 most-visited
  sites now that were already on the most-visited list a year ago. The newer scam lists never add one of them. (Being
  popular this month is not enough: a fake sale shop or a look-alike of a game's site can be very popular for a few
  weeks.) The robot downloads both lists each time and uses this copy only when that fails. Renew it now and then with
  `node tools/build-lists.js --save-popular`.
- `tools/lists/licenses/`: the full text of the licenses that ask to be passed on. They are published with the list.
- `node --test tools/test-lists.js`: checks with made-up lists. Nothing is downloaded.
- If a list breaks, the part published last time stays and the run fails, so GitHub sends an email. (TweetFeed is small
  and optional: when it can't be read, the list is made without it.)

## Blokvane's country table (the `geo` branch)

A second robot (`.github/workflows/blokvane-geo.yml`, once a week) runs `tools/build-geo.js`. It downloads the public
"server-country" tables of ip-location-db (public domain, PDDL 1.0), checks them, packs them into the small table that
Country blocking uses to tell which country a server is in, and publishes `geo.bin` with its note `geo.json` (the day it
was made, its size and its fingerprint) on the `geo` branch. The extension fetches it from there about once a week
while Country blocking is on (`blokvane/bg-country.js`), and only takes a table that matches its note, was made later
than the one it has and is not much smaller. So the table stays fresh without a new release.

- `tools/build-geo.js`: the same file as `tools/build-geo.js` in the app repo, where it makes the copy that comes inside
  the extension. `tools/geo/geo.js`: a copy of the extension's `blokvane/lib/geo.js`. Copy them again when those change.
- `node --test tools/test-geo.js`: checks with made-up tables. Nothing is downloaded.
- If the tables come back broken or much smaller than last time, the table published last time stays and the run fails,
  so GitHub sends an email.
