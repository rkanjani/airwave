# Working on Airwave

Airwave is an independent, MIT-licensed media player for user-supplied playlists. One bundled web interface serves web, Samsung TV, iOS and macOS; playback and private storage have platform adapters. Apple TV has no WebKit, so it gets a native SwiftUI interface over the same Apple engines, catalog store and `app/core.js`. This is a development build, not a store release. No provider credentials or private catalogs ship with it.

Describe Airwave in its own terms. Keep competitor names, comparisons and inspiration attributions out of repository files and commit messages; preserve required third-party dependency and media license notices.

Read `docs/PROJECT.md` before changing platform boundaries, storage, packaging, or product scope; it holds the complete repo map, history and known limitations.

## How it works

1. `scripts/serve.cjs` serves `app/` on loopback; an optional `AIRWAVE_LIBRARY_PATH` loads a private catalog through `server/library.cjs`. With `ffmpeg` on PATH (or `AIRWAVE_FFMPEG`), `server/preview.cjs` grabs stills for live tiles. `AIRWAVE_CAST=1` adds a token-protected LAN listener (`server/cast.cjs`) for Cast receivers.
2. `app/index.html` loads HLS.js, then `platform.js`, `core.js`, `sports.js`, `guide.js`, `series.js`, `player.js`, `cast.js`, `voice.js` and `app.js`. `AirwavePlatform.loadLibrary()` selects the native bridge, local relay or demo fallback.
3. `app/app.js` owns navigation, imports, favorites and progress. `app/player.js` selects Apple native playback, Samsung AVPlay or browser video/HLS.js. In Chrome, `app/cast.js` hands the title to a Cast device and the same controls drive it.
4. `platforms/apple/Airwave.swift` bundles that same interface, owns the native catalog, and plays each title on one of two engines behind its `PlaybackEngine` protocol: AVPlayer (HLS, MP4/MOV/M4V, and anything while AirPlay is in use) or mpv from MPVKit (raw `.ts` live channels, MKV/AVI and other containers). A failed start, or a first mpv attempt with no frame by its deadline, retries once on the other engine.
5. `platforms/apple/AirwaveTV.swift` is the Apple TV app (`Airwave-tvOS`). It compiles with `Airwave.swift`, whose WebKit parts are `#if !os(tvOS)`, and reuses `PlaybackPolicy`, both engines, `PlaybackState`, `PrivateCatalogStore` and `ArtworkCache`. It runs the bundled `app/core.js` in JavaScriptCore (Foundation stands in for `URL`) for M3U parsing, Tidy names and spoken-title matching.

## Where changes belong

- `app/app.js`, `app/styles.css`: shared screens, copy, touch/remote/keyboard navigation. On the wide layout, remote focus treats the sidebar and the page as separate columns (`moveFocus`, `nearest`); Back steps page → sidebar → Home → exit. TV mode (`html.tv`: Samsung, a screen 1700px+ without a fine pointer, or `?tv=1` to preview, kept for the browser session until `?tv=0`) hides the sidebar until Left at the page's left edge, Back or a mouse at the screen's left edge opens it over the dimmed page (`navOpen`), with larger tiles, titles and player scrims; every `.tv` rule sits in one block of `styles.css`.
- `app/tv-library.js`: the Samsung TV's saved library, a version 2 catalog in the app's IndexedDB (`airwave-tv-library`), unencrypted, read by `AirwavePlatform.loadLibrary()` on Tizen; tests in `tests/tv-library.test.cjs`. Updating the app with the same author certificate keeps it.
- `app/guide.js`: the TV guide without a screen: channel order (pinned first), row cells, Left/Right steps, provider schedule links and the schedule queue; tests in `tests/guide.test.cjs`. The screen is `home()` and the `guide*` functions in `app/app.js`. Live TV is the landing page (page id `home`): scores, pinned channels as picture cards (`pins`, `pinsDraw`) only where channels have stills (`hasStills`: the relay with ffmpeg, Apple), then the guide, whose first rows are the pins. With cards in TV mode, `.in-guide` gives the whole screen to the guide once focus is below its first row; row 0 shows the cards again. It draws only the rows in view, so never look for a channel's row in the DOM: use `guideFind(id)` and `guideCell()`.
- `app/series.js`: TV shows without a screen: accounts behind the library's links, the provider's series list and episodes, merging copies of a show into versions, grouping playlist episodes, and what to watch next; `server/shows.cjs` is the relay's side. Tests in `tests/series.test.cjs`. The screens are `browse()` (page id `shows`) and `showPage()` in `app/app.js`.
- Look: solid surfaces on a true-black ground. Buttons over video, menus, dialogs and notices are opaque, with no backdrop blur: a translucent version was tried and looked poor on a Samsung Frame. Menus of short actions use the `stacked` dialog class, which is narrow; dialogs with sentences or fields use the default width.
- `app/voice.js`: Samsung VoiceInteraction callbacks and browser speech recognition, turned into app commands that `voiceCommand` in `app.js` interprets; tests in `tests/voice.test.cjs`.
- `app/core.js`: M3U/XMLTV parsing, display-name tidying, spoken-title matching (`matchSpoken`), time calculations, filtering and movie sorting (`sortMovies`, choice kept in `airwave.movieSort`). It must keep running in plain JavaScriptCore for Apple TV: no DOM except `parseXMLTV`'s injected parser; tests in `tests/core.test.cjs`.
- `app/sports.js`: the followed-league list, scoreboard parsing and game-to-channel matching for the Home scores strip; tests in `tests/sports.test.cjs`.
- `app/platform.js`, `app/player.js`, `app/cast.js`: JavaScript adapter contracts; tests in `tests/platform.test.cjs`, `tests/player.test.cjs` and `tests/sender.test.cjs`.
- `server/library.cjs`, `server/network.cjs`, `server/artwork.cjs`, `server/preview.cjs`: opaque media registry, HLS rewriting, outbound request boundaries, the tile-artwork cache and live tile stills; tests in `tests/library.test.cjs`. `server/cast.cjs`: cast tokens and the LAN listener; tests in `tests/cast.test.cjs`.
- `platforms/apple/`: three shared Xcode schemes (`Airwave-tvOS` builds `AirwaveTV.swift` with `Info-tvOS.plist` and the layered `TVAssets.xcassets` icon and Top Shelf, rendered from the same mark), Swift shell, plist and the `AppIcon` asset catalog (rendered from `app/assets/icon.svg`: an inset tile for macOS, full-bleed for iOS). iOS-only casting stays in `#if os(iOS)` blocks; the Google Cast SDK is an exact-pinned Swift package on the iOS target only. MPVKit (exact 1.0.0, its LGPL `MPVKit` product, never `MPVKit-GPL`) is linked into both targets. Engine choice lives in `PlaybackPolicy`, fallback and timing in `AirwaveModel.begin`/`handle`, and the controls read `PlaybackState`, never an engine directly.
- `scripts/runtime-files.cjs`: explicit web/Tizen release allowlist; update this when adding a runtime asset. Apple bundles the whole `app/` directory, whose contents the check verifies against that same list. The vendor bundle and license remain unmodified.

## Contracts to preserve

- Shared UI changes apply to every surface. Differences in playback, native controls and storage are documented platform behavior, not full codec parity.
- Playback callbacks belong to their generation. Closing or switching invalidates old success, failure and time callbacks; cleanup releases the stream.
- Private catalog JSON is version 2 with `name` and `items`. Each item has a stable `id`, `name`, HTTP(S) `url`, `kind` (`live` or `movie`), and optional grouping, logo, EPG and favorite fields. Keep the raw file outside Git and app bundles.
- Web snapshots replace upstream URLs with `/api/media/` IDs and give live items an `/api/preview/<id>.jpg` still; native snapshots use `airwave-native://` media IDs, `airwave-art://logo/<id>` artwork IDs and `airwave-art://frame/<id>` stills. Provider credentials and image URLs stay outside JavaScript for these two paths. Normal M3U Remember remains explicit opt-in, unencrypted local storage.
- `airwave.library` local-storage format is version 1. Favorites, history, favorite-seed, the Tidy names preference and the followed sports leagues (`airwave.sportsLeagues`) keys are separate; tidied names are display-only, so stored items and search keep playlist names. Preserve existing IDs and storage readability when evolving imports.
- TV shows are not part of the catalog format. They are requested (`player_api.php`, no stream) only when TV Shows, a search or a favorite show needs them; a direct link is asked at its own host and the slimmed list is kept 12 hours in IndexedDB (`airwave-shows`) without account details, while the relay keeps links server-side behind opaque `/api/shows/` paths. An episode is a `movie` item with `show`, `season` and `number`; its history entry repeats those, so Continue watching works before the list loads. `isFilm`, not `isMovie`, is the test for Movies.
- Apple bridge messages are `{id, action, payload}`; replies resolve by ID and playback events by token, whichever engine plays. The native catalog is AES-GCM encrypted with a Keychain-held key. Engines receive provider URLs only from native code; the opt-in timing log (`-AirwavePlaybackTiming YES`) records engine, kind, container and seconds, never URLs.
- Screens name no library and show no totals of channels, movies or groups. No screen shows the page's name or a clock; headings are for screen readers only. Holding OK on a channel opens its options, including Pin (`holdKey`).
- Pinned channels are the live channels in `airwave.favorites`, in that array's order; there is no separate pin store.
- Guide schedules come from the viewer's XMLTV link or pasted file first, else one `get_short_epg` request per channel to the stream's own host, for channels on screen only: three at a time, never while the player is open except for the channel being watched, and stopped for five minutes after four failures. It opens no stream. Relay items use an opaque `/api/schedule/<id>.json`; Apple bridge items have no schedule source except a guide link. A saved guide link (`airwave.guideUrl`, opt-out checkbox in the dialog) is read at most every 12 hours by `AirwavePlatform.readGuide` as a stream (plain or .gz), parsed by `AirwaveGuide.Listings`, matched by `matcher` (channel ID, then name, never across countries) and cached in the `airwave-guide` IndexedDB. Never ship a guide link or listings: the viewer supplies the link, and its source is credited in Settings.
- Live tile stills cost the provider a connection, so every layer limits them: the page asks only for tiles that stay on screen, one at a time and never while the player is open; the relay and `FrameGrabber` run one grab at a time with a gap, abort and requeue a grab when playback starts, wait 15 s after playback, keep stills 10 minutes and failures 30. ffmpeg (relay) and mpv (Apple) decode bytes the grabber fetched, never a URL.
- The web relay is a local single-user process: loopback binding, Host/origin/session checks, registered upstream URLs and private-network rejection are part of its boundary. Public hosting requires a separate security design. The opt-in cast listener is the only LAN-facing path: one rotating, expiring token, its own Host check, registered media only, never upstream URLs.
- Airwave never records or sends audio itself: Samsung's assistant, the browser's speech service (Chrome sends audio to its provider; listening starts only from the mic button) and Apple's dictation do the listening, and Airwave receives only commands or a transcript. Apple builds hide the mic button, since a web view's microphone needs usage descriptions the app does not declare. Samsung needs the `voicecontrol` privilege in `config.xml`; `use.keypad.without.useraction` is false so passing through a text field with the remote does not pop the keyboard (OK opens it). Apple TV relies on the system keyboard's dictation and Siri's playback commands.
- Apple TV keeps files only in Caches, which tvOS may purge: the encrypted catalog lives there, and its source link (it can hold credentials) is in the Keychain so the app can fetch it again. Favorites, history and Tidy names use the same keys as the web interface, in UserDefaults.
- Scores are fetched from ESPN's public scoreboard feed only while at least one league is followed and Live TV (the landing page) is open; the request carries no library or user data. Keep it that way.
- Private provider data stays out of tests and CI. Use reserved `.example` hosts and synthetic credentials; validate real playback manually only when authorized.

## Commands

From the repo root, with Node 18+ (CI uses Node 22):

```sh
npm ci --ignore-scripts
npm run check                 # Run before calling a change done; same command as CI
npm test                      # Automated tests only
npm start                     # Demo at http://127.0.0.1:4317
AIRWAVE_PORT=4318 npm start    # Alternative when another local preview owns 4317
AIRWAVE_CAST=1 AIRWAVE_LIBRARY_PATH=... npm start   # Also serve Cast receivers on the LAN (port+1, or AIRWAVE_CAST_PORT)
npm run release               # Checked, allowlisted static runtime in dist/
AIRWAVE_CERT_PROFILE='YourProfileName' npm run package
```

Use `AIRWAVE_LIBRARY_PATH` with an external private JSON file for the local relay. There is no provider account in the repo. `npm run check` checks owned JavaScript syntax, asset wiring, vendor integrity, CI permissions/pins, tracked-file hygiene and tests. There is no formatter, linter or static JS typechecker configured; match the surrounding source.

Apple builds are separate, require macOS/Xcode, and do not sign a distribution release:

```sh
xcodebuild -project platforms/apple/Airwave.xcodeproj -scheme Airwave-macOS -configuration Debug -derivedDataPath build/mac CODE_SIGNING_ALLOWED=NO
xcodebuild -project platforms/apple/Airwave.xcodeproj -scheme Airwave-iOS -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath build/ios CODE_SIGNING_ALLOWED=NO
xcodebuild -project platforms/apple/Airwave.xcodeproj -scheme Airwave-tvOS -configuration Debug -sdk appletvsimulator -destination 'generic/platform=tvOS Simulator' -derivedDataPath build/tvos CODE_SIGNING_ALLOWED=NO
```

The tvOS build needs Xcode's tvOS platform component (Xcode → Settings → Components); the SDK alone is not enough for `xcodebuild`. Without it, type-check the tvOS sources with `swiftc -typecheck` against `appletvsimulator` and MPVKit's `tvos-arm64_x86_64-simulator` Libmpv slice.

## Making the common change

The initial work centered on shared browsing and platform playback; there is not yet enough history to infer long-term churn. For a screen or adapter change:

1. Run `npm run check`; read the relevant existing tests and the map's open threads. Add a behavior test at the adapter boundary for logic changes.
2. Change the shared interface once; keep native-only code in its adapter. Avoid editing the HLS vendor bundle.
3. Run the check again. For UI work, inspect phone-width and desktop/TV layouts and exercise keyboard/remote focus; no browser automation framework is bundled.
4. For Apple changes, compile both targets. For playback changes, separately report what was observed in the browser, Apple runtime and actual Samsung hardware.

## Gotchas

- The Samsung manifest is still 0.1.0 while npm and Apple are 0.2.0. The version-parity expectation is a deliberate pending test, not a passing assertion. Resolve it in release work.
- Tiles show catalog logos/posters and XMLTV programme icons when present, otherwise the name on a flat tint; there is no poster lookup for titles without catalog artwork. Automatic provider refresh and cloud sync are not implemented. MKV/AVI play on Apple through mpv; the browser and Samsung still cannot play them.
- mpv was measured slower than AVPlayer on multi-rendition HLS (11–23 s on Apple's bipbop), so keep HLS on AVPlayer. AVPlayer cannot open an unbounded raw MPEG-TS stream (it fails at once), which is why live `.ts` channels start on mpv. With AVPlayer, `automaticallyWaitsToMinimizeStalling = false` broke start-up in earlier testing, and `timeControlStatus == .playing` can arrive before a frame: first frame means the playhead moved.
- AVPlayer requests an HLS playlist twice while starting. `RedirectResolver` follows one provider redirect first so both go straight to the target. It checks one hop only, because checking the target costs the full request it saves. Use the completion-handler form of `willPerformHTTPRedirection`: the async form was not called for a per-task delegate in testing.
- Providers often allow one connection per account and free it a few seconds after a player lets go. On Samsung, `Player.connect` gives AVPlay the provider link itself, waits 1.5 s after the previous stream closed (so fast channel surfing opens only the channel still selected), and after a refused start (`PLAYER_ERROR_CONNECTION_FAILED`) lets go and retries up to twice, 4 s then 8 s later, never holding two connections at once; the start gives up after 60 s. Do not add a request to the stream link before AVPlay opens it: an earlier redirect pre-check with `fetch` took the provider's slot (or its one-time redirect token), and AVPlay was then refused on a Frame.
- AVPlay waits for 10 s of media before starting unless `setBufferingParam` (IDLE state only) lowers it; `Player.start` asks for Samsung's documented minimum of 4 s.
- A Samsung start that fails for good (after the retries above) is explained, not just reported. `Player.diagnose` first asks the stream's own host for `player_api.php`, which reports the account's status, expiry and stream counts on providers that serve `/live/<user>/<pass>/<id>` and takes no stream slot. Only if that settles nothing does it request the stream link once, after the same 1.5 s gap, to read its HTTP status; a format error skips that request. Messages live in `Player.explain`.
- Samsung AVPlay draws video on a plane beneath the page, so any opaque layer above it shows black while audio and the playhead run. While the player is open on AVPlay, `html.video-plane` makes `html`, `body` and `#player` transparent and hides `#shell`. Check the picture with a channel that is broadcasting: an event channel with nothing on can be black too.
- WebKit does not focus a button on click, so `document.activeElement` cannot tell the web interface which row started playback; `play()` takes the button. While Apple's native player covers the screen, the web player keeps its controls hidden (`native-cover`) and shows them again only for an error and Retry.
- Signed Apple builds run with the hardened runtime, and LuaJIT in mpv's built-in scripts writes executable memory, which kills the app with `OS_REASON_CODESIGNING` as soon as mpv plays. `MPVEngine.options` turns every built-in script off. Linker-signed Debug builds (`CODE_SIGNING_ALLOWED=NO`) do not enforce this, so test mpv changes in a signed Release build.
- An unsigned simulator build (`CODE_SIGNING_ALLOWED=NO`) cannot save an imported library: the Keychain write fails. To exercise a synthetic catalog in the iOS simulator, build with `CODE_SIGN_IDENTITY=- CODE_SIGNING_ALLOWED=YES` and put the JSON in the simulator's `group.com.apple.FileProvider.LocalStorage` app group (On My iPhone). A macOS Debug build shares the installed app's encrypted catalog and Keychain key, so it plays from the real provider.
- mpv debands by default (`-AirwaveDeband NO` disables it). Its `ewa_lanczossharp` upscaler was measured at twice the GPU time of the default lanczos (16 vs 8 ms per frame at 3024×1832 on an M3 Pro) with no visible gain, so it is not used. AVPlayer super-resolution is opt-in (`-AirwaveSuperResolution YES`): VideoToolbox's low-latency scaler only takes 8-bit SDR sources up to 960×960 at 2×, is missing from the simulator SDK (keep it behind `#if !targetEnvironment(simulator)`), and MetalFX spatial scaling was measured at 5–10 ms GPU per frame with no visible gain over AVPlayerLayer at 720p. MPVKit's FFmpeg has no image encoders, so mpv `screenshot-to-file` fails; use `screenshot-raw`.
- MPVKit ships static libraries. LGPL compliance for a distributed Apple build relies on this source being public and relinkable; see `NOTICE.md` before any store submission.
- Reset clears browser preferences and the Apple artwork cache, not the relay's external catalog or the Apple encrypted file. Check the actual storage path before promising deletion.
- Apple uses an ATS HTTP-media exception. No certificate validation bypass is present. Review the exception for distribution.
- Mocked AVPlay tests and successful compilation do not prove device playback. See `VERIFICATION.md`.
- The relay's 20-second upstream idle limit guards connecting, headers and playlist reads only. `pipeMedia` lifts it for media bodies, because a paused player or a Cast receiver with a full buffer stops reading a movie for longer than that.
- Samsung removed `onsearch` and its search-term helpers from the VoiceInteraction reference in 2026; `voice.js` still answers them for older firmware but relies on title selection, navigation and playback commands. Spoken titles reach the app only for tiles on screen (`onrequestcontentcontext`), so `voiceCommand('title')` falls back to the whole library, then to Search.
- The Cast sender tests use a synthetic framework; real receiver playback needs a Cast device on the owner's network. The Cast SDK only loads in Chrome on a secure origin (`http://127.0.0.1` counts, `localhost` fails the relay's Host check), and the iOS target needs `@executable_path/Frameworks` to load the SDK.

## Releasing

`npm run release` creates only the static runtime plus license notices; it is not the private relay or an installable native app. Samsung packaging checks the repo, stages the same allowlist, and requires Tizen CLI and a configured signing profile. Apple distribution requires owner-selected identifiers, signing, assets and device acceptance. The maintainer authorizes uploads, store submissions, tags/releases and deployments; preparation alone is not authorization to publish. Branch protection is an owner decision.

Update this guide and `docs/PROJECT.md` in the same change when paths, commands, contracts or platform support change. Add commit-backed timeline entries for milestones.
