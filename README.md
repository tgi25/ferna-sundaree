# Ferna Sundaree

A security-hardened browser for Windows 10/11 and Linux with **Ferna Tabs** and **Ferna PDF Studio**
built in. Built on Electron 45.6.1 (Chromium 156.0.8078.129). Version 0.9.6.

Since 0.9.0 the feed reader, the equalizer, text-only zoom and the screenshot tool are extensions — **Ferna Feeds**,
**Ferna Equalizer**, **Ferna Zoom** and **Ferna Screenshot** — installed from the Chrome Web Store or a zip, and they
run in Sundaree as in Chrome (side panel, keyboard shortcuts, downloads, tab capture and zoom events included).

## What it does

| Requirement | How |
| --- | --- |
| Hide/unhide the bars | `Ctrl+Shift+H` (which bars: Settings → Tabs and bars); they stay hidden until you press it again |
| Hide/unhide the bookmarks bar | `Ctrl+Shift+B` |
| Tab bar horizontal or vertical | Top, left or right (`Ctrl+Shift+,` cycles); vertical bar resizes and collapses to icons (`Ctrl+Shift+\`) |
| Tabs arranged as in Ferna Tabs | Workspaces, common bar (folder-aware, account badges) and pinned sites drive the tab strip; `Alt+Shift+.` / `,` rotate workspaces. Workspaces show as icons (emoji, letters or an uploaded picture; names optional). The filter button on the workspaces bar (`Alt+Shift+P`) shows only workspaces, favourites (common bar) and pinned tabs. Each tab has ☆ (add to common bar, `Alt+Shift+S`) and pin (pin in the current workspace, or in All tabs when “All” is selected, `Alt+S`) at its left and × at its right; also in the tab and page right-click menus. Drag a tab onto the common bar or the pinned area to add it there. PDFs (web or local) can be pinned and put on the common bar (tab menu, right-click in the reader, or the buttons); Settings → Workspaces pins an address, a file or a whole folder (`C:\Notes\`), and files opened from a pinned folder join that workspace |
| Current tab stands out | The current tab has a mark in the workspace or accent colour (top edge, or left edge for vertical tabs), a bold title and, on dark or black bars, a lighter background; colours are adjusted so the mark reaches 3:1 contrast on every theme |
| Site icons kept | Each site's icon is kept on the PC (encrypted with the profile, as history is), so sleeping tabs, pinned sites and common-bar pages keep their icon in colour when not loaded and after a restart; private windows keep none; cleared with history |
| After closing a tab | Settings → Tabs and bars: go to the tab on the right (default, as in Chrome), the tab on the left, the tab you used before, or the tab that opened it (falls back to the right) |
| Recently used tab | `Ctrl+Tab` flips between the current tab and the one used before (press again to come back); `Ctrl+PageDown`/`PageUp` keep strip order |
| See every open page | Tab Overview `Ctrl+Shift+A` (live thumbnails, grouped by workspace); Ferna Tabs list at the pointer `Alt+Shift+L`; command palette `Ctrl+K` |
| Ferna Tabs 1.16 in the list at the pointer (0.9.0) | Click the workspace you are in for its actions (open all its pinned sites, close its tabs, put them to sleep, gather them from other windows); ☆ on every row, filled when the page is on the common bar; recently closed tabs at the bottom, `Ctrl+Z` reopens the newest and closing from the list offers Undo for six seconds; one offer at a time to close duplicate tabs (query string and # ignored, the tab in use kept) or to review tabs not used for days (oldest first); **Park** (`Alt+P`, or the clock button) closes a tab and keeps its page pinned with the date (“Parked 18 Nov”), cleared when opened again; tabs and bookmarks in one ranked search (initials and gaps: “lec3” finds “Lecture 3”, word starts count more, recent tabs first); drag a row onto the common bar, a workspace or the pinned sites (the footer says what will happen). The ⚙ button sets the list's width, height, where it opens, row size, icon size, font, font size and what it shows |
| New icon (0.9.3) | Sundaree and Siri share one face — her orange tabby half, his black half with the yellow eye behind his glasses — in a Ferna-blue rim that keeps it clear on dark taskbars. `build/icon.svg` (48 px and up) and `build/icon-small.svg` (16–32 px, drawn for small sizes); `node tools/make-icons.js` then `python3 tools/make-ico.py` make every PNG, `build/icons/` and `icon.ico` |
| Extensions in Ferna Tabs (0.9.1) | Pin any extension button to Ferna Tabs — puzzle menu, right-click the button → **Pin to Ferna Tabs**, or Extensions page → *Show in Ferna Tabs* — and it stays at hand whatever Ctrl+Shift+H hides: in the address strip inside Ferna Tabs (address bar hidden) and in an *Extensions* row at the top of the tabs list at the pointer (both bars hidden). Click runs it (its popup opens by the button, or its side panel); right-click gives its menu, Options, both pins and Move left / right. An extension can be pinned to the toolbar, to Ferna Tabs, or both; the tabs list's ⚙ settings can hide the row |
| Video calls (0.9.0) | Zoom, Teams, Meet: camera and microphone are asked for separately and an answer holds for the session even without “Remember”, so the site can name your cameras, microphones and speakers and switch speakers; screen sharing opens a picker of screens, windows and tabs (with system sound on Windows, tab sound for tabs); a shared tab keeps drawing while you look at another; screen wake lock allowed. Microphone and speaker sites (mic tests, dictation, voice chat, call widgets in frames): `navigator.permissions.query()` reports “prompt” before you are asked — Electron alone says “denied”, which made sites give up without asking — and “granted” afterwards with a change event; the site can then list and choose every speaker (`setSinkId` on audio elements and Web Audio) |
| Ferna PDF Studio 1.4.0 (0.9.6) | **Lock zoom** (Ctrl+Alt+Z, the padlock button after the zoom box, Home ribbon, View menu, right-click on the page): keys, Ctrl+wheel, touchpad and touch pinch, zoom buttons and fit commands leave the zoom alone — for touch screens and palms; scrolling still works; kept for every PDF. **Password-protected PDFs save correctly** (Studio 1.3.1–1.3.2): a decrypted copy is cleaned of the old encryption leftovers so it can be saved, and comment text, authors, bookmarks, properties and form values are encrypted like the rest of the file (before, other readers showed them scrambled) |
| Steadier (0.9.5) | An error in the browser's own code no longer stops it with a blocking error box: it is written to `errors.log` in the profile and the browser carries on. Fixed three such errors: a late event listener from an extension being updated, uninstalled or disabled; a common-bar entry the tab strip could not find; screen sharing answered twice when the chosen tab had closed. Starting an extension's background worker never holds up an install (Electron 45.5 could leave it waiting) |
| Ferna PDF Studio 1.3.0 (0.9.5) | The PDF reader is Ferna PDF Studio's: a ribbon (Home · Comment · Edit · Review · Pages · Forms & Sign · Protect) and its menus on **Alt+F / E / V / C / R / P / T / H**; **edit text and images in place** (Ctrl+E, the PDF's own fonts or the closest installed font), find and replace (Ctrl+H); **review like Word** (Ctrl+Shift+E: comments, suggested insertions, replacements and deletions under your name and colour, replies, statuses, accept / reject, apply accepted, summary as PDF or CSV — saved the way Acrobat writes them); organise, insert, extract, delete and duplicate pages; page numbers, headers, footers, watermarks; forms, signatures, stamps; redaction; Sinhala words selected exactly (glyph positions, as in Studio 1.3.0). In the browser: Ctrl+S, Ctrl+P, Ctrl+F, Ctrl+H, Ctrl+D, Ctrl+Shift+O/Y/F and zoom keys belong to the PDF; an unsaved PDF shows • in its tab and closing it asks Save / Don't save / Cancel; new documents (merge, extract) open in their own tab; File → Open recent; Explorer shows PDF files with their own icon (a page with a red PDF banner and the Sundaree badge). |
| PDF loading | Opens every PDF (any address); Save overwrites local files directly — the browser plays the save helper; upcoming pages are pre-rendered in the background while you read (8 ahead in your reading direction, 2 behind, page data for 24 ahead; bounded by an 80-megapixel budget; Settings → Pre-render upcoming pages) so page turns are instant in large PDFs |
| Chrome extensions and themes | “Add to Chrome” works on chromewebstore.google.com; install .crx (signature verified) or .zip; load unpacked folders; toolbar buttons, popups, badges, pin from the puzzle menu; Chrome themes recolour the bars and new tab page. Permissions are shown before every install. 0.9.0 adds what extensions such as Ferna Feeds, Zoom, Equalizer and Screenshot need: the side panel (`chrome.sidePanel`, also opened by the toolbar button), keyboard shortcuts (`commands`, `_execute_action`), `tabs.captureVisibleTab`, `tabs.onZoomChange`, `downloads` (also `data:` and `blob:` files; programs refused; listed and scanned like any download), `storage.sync` as its own area, and `runtime.onInstalled` / `onStartup` |
| No Windows title bar | Minimise / maximise / close sit on the tab bar (tabs on top) or the toolbar (vertical tabs: one bar, as in Brave); when `Ctrl+Shift+H` hides that bar they move to the bar still shown |
| Zoom | As in Chrome: `Ctrl` `+` / `−` / `0`, `Ctrl` + wheel, the magnifier in the address bar (`Alt+Z`); Chrome's steps (25–500 %); each site keeps its own zoom (remembered after a restart, not in private windows); Settings → Zoom: default zoom and the sites with their own. Text-only zoom, AutoFit and a minimum font size: the Ferna Zoom extension |
| Standard Windows package | `FernaSundaree-x.y.z-x64.msi` (Windows Installer: Program Files, Start menu, Apps & features, browser registration, in-place upgrades), plus Setup exe, portable exe and MSIX for the Store |
| Picture-in-Picture | As Google's PiP extension: `Alt+P`, the toolbar button or right-click a video pops the largest video into Chromium's floating, always-on-top window with its own controls; works on players that set disablePictureInPicture and in embedded frames |
| Text selection menu | As SelectON: select text and a small bar offers Copy, Search (your search engine, new tab) and, for an address, Open. Isolated from the page; Settings → Features |
| Bookmarks popup | As Ease Bookmarks: toolbar button / `Ctrl+Shift+Y`, and inside the Ferna Tabs list (`Alt+B`). Folders with breadcrumb, search with folder path, open (new tab / this tab / background), add this page, new folder, rename, delete with undo, drag to reorder or into folders. Bookmarks now have real folders; imports keep them. A default folder (Settings → General, or right-click a bar folder) receives new bookmarks and is where the popup opens, as in Ferna Tabs |
| Ad blocking | EasyList + uBlock Origin lists: network blocking, cosmetic hiding (CSS inserted by the browser), optional uBlock scriptlets (off by default since 0.6.5 — some broke Facebook and YouTube; when on they run once as each page starts; your own `+js` rules always apply); lists are downloaded and parsed in a separate utility process (Chromium's network stack), so pages never wait for them; YouTube: ad schedule pruned from player data at document start, ad slots hidden, leftover ads muted and skipped; a video the player stops by itself in its first seconds (first load, a clicked video, Next/Previous) is started again through the player's own button; only a pause you make on the video (click on it or its play button, Space, K, media key) is kept; "ad-showing" without ad controls never skips the real video; pop-ups opened without a click in the last 5 s are blocked (listed under the shield) |
| Safe browsing | Red "Deceptive site ahead" / "Dangerous site ahead" warning before phishing (PhishTank, OpenPhish via the Phishing URL Blocklist) and malware (abuse.ch URLhaus) sites; downloads and page resources from them blocked. Lists fetched every 12 h, checked on this PC — no address is sent anywhere. "Visit anyway" lasts until restart |
| My filters, element picker | Your own uBlock/ABP rules (exceptions win over the lists), extra list subscriptions by URL; right-click → "Hide this element…" or the shield button picks an element, Wider/Narrower, and saves `site##selector` |
| Automatic updates | Checks GitHub and the Ferna update mirror every 6 h (the newest signed release wins); installs only an update whose manifest is signed with Ferna's own Ed25519 key (public key built in) and whose installer matches the signed SHA-256; no downgrades. MSI → msiexec, Setup → silent update, Portable → new exe saved to Downloads. No paid certificate needed |
| Privacy | Third-party cookies blocked by Chromium itself (headers and document.cookie in frames), tracking tags stripped from links, Global Privacy Control, fingerprinting noise (canvas, audio, WebGL, hardware buckets), WebRTC limited to the public interface |
| Anti-phishing | Look-alike address warning ("Did you mean paypal.com?") for imitations of popular sites, Sri Lankan banks and your bookmarks; password-field warning on unencrypted or first-visit pages |
| Hardening | Microsoft Defender scan of finished downloads; extensions paused when an update asks for more access; optional enhanced security mode (no JIT); strict ZIP reader for all extension packages; ASAR integrity check in release builds; dependency audit and Dependabot in CI |
| Address bar | Copy and clear buttons in the address box; right-click for Undo, Cut, Copy, Paste, Paste and go, Select all (the same menu in every text box of the browser's own pages); a PDF tab shows the PDF's own address |
| Ferna Tabs search fallback | Tabs first, then bookmarks; an address offers "Go to", other text "Search with <engine>" (top when nothing matched) — Enter new tab, Shift+Enter this tab |
| Bookmark manager | Multi-select across folders (checkboxes, Shift-range, `Ctrl+A`, select all shown), delete with a count confirmation and Undo, bulk move / tags / read status / link check / export (JSON or HTML); broken-link finder with "Delete all broken"; duplicates merged in bulk (tags kept); filters by tag, site, date added and read status; imports HTML from any browser, Chrome/Edge/Brave `Bookmarks` JSON, Firefox `.json` backups and Ferna JSON; automatic JSON backups (daily by default) with merge or full restore; Reading list |
| Split view | Two tabs side by side (`Alt+Shift+D`, tab menu, right-click the split button to pick); drag the divider; click a half to make it active |
| Link preview | `Shift`+click a link (or right-click → Preview link): the page floats over the current one; keep it as a tab, in split view or a new window |
| Sleeping tabs, task manager | Unused tabs unload after a set time (never audio, PiP or "Keep loaded" tabs); `Shift+Esc` shows memory and CPU per tab with Sleep / End process / Close |
| Media controls | `Alt+M` lists everything playing in every window: play/pause, ±10 s, mute, PiP, go to tab. A playing video moves to PiP when you switch tabs and back when you return |
| Passwords and autofill | Encrypted vault (DPAPI); save/update bubble on sign-in; list under the field fills on a real click; strong password suggestions; checkup for weak, reused and leaked passwords (k-anonymity range check, optional); warning when a saved password is typed into a never-visited site; addresses and cards (no CVV; Windows Hello before filling a card); CSV import from Chrome, Edge, Firefox, Safari, Bitwarden, LastPass, 1Password; passkeys through Windows Hello |
| AI assistant | Side panel (`Alt+A`): Ollama or LM Studio on this PC (private), or your own Anthropic/OpenAI key; reads the page, other tabs (`@`), selections; skills (`/summarize`, `/quiz`, `/sinhala` …, editable); summarise, explain, translate from the right-click and selection menus |
| Reading and translation | Reading mode `F9` (Mozilla Readability; size, font, width, light/sepia/dark), read aloud `Ctrl+Shift+U` with Windows voices and paragraph highlight; translate page `Alt+Shift+T` or selection with Google Translate or privately with your AI; spell-check languages |
| Identities | Workspaces with separate logins (own cookie jar, badge in the address bar); profiles (`--profile=<name>`, own shortcut); private window with Tor (uses Tor Browser or the Tor service running on the PC) |
| Sync without an account | One AES-256-GCM file (scrypt key from your passphrase) in a folder OneDrive / Google Drive / Dropbox already syncs; three-way merge of bookmarks, workspaces, settings, optionally passwords and history |
| Web apps | Menu → Install this site as an app: own window, icon, taskbar button and Start-menu entry |
| For organisations | Group Policy under `Software\Policies\FernaSundaree` (ADMX in `build/policy/`): settings locked and greyed out, features turned off |
| Parental controls | Parent password; blocks adult sites (optionally gambling, social media, your own list) on every page and resource, in every window and profile; SafeSearch forced on Google, Bing, DuckDuckGo, Yahoo, Brave Search, Startpage and YouTube Restricted Mode; private/Tor windows, developer tools and extensions need the password; "Ask a parent" on the block page |
| Secure exam mode | Instructor sets the exam address, allowed sites, time limit, copy/paste, spell check and an invigilator password (or saves a `.fernaexam` file with only its hash). Full-screen, always-on-top, cannot be closed or captured; no tabs, address bar, menu, new windows, devtools or downloads; other sites blocked; leaving the window is undone and logged; ends by time or password (`Ctrl+Alt+Shift+E`); log saved |
| Context-aware themes | Workspace colours tint the bars and accent; adaptive colour from the site you are on; dark mode on a schedule; all off in exam mode |
| High-contrast toolbar | Icon and text colours chosen against the actual bar colour to keep ≥ 4.5 : 1 (WCAG AA) with any theme; solid highlight and glow for buttons that are on; outlined hover and focus |
| 3D look | Tab bar and toolbar lit with depth; tabs, buttons, pinned and common-bar icons and workspace chips are flat at rest, rise into key-like 3D tiles that lift and tilt after the pointer on hover (a light spot follows it) and press in when clicked; only the selected tab, workspace, pinned site and buttons that are on stay raised; light and dark; respects reduced motion; Settings → Appearance → 3D look |
| Hide the bars (0.8.3) | Ctrl+Shift+H hides what you choose in Settings → Appearance: both bars, only the tab bar, or only the address bar. Hidden bars stay hidden (no window-edge reveal) until the key is pressed again; the window controls move to the bar still shown. With the address bar hidden, a compact address bar sits in Ferna Tabs: back, reload, the site (click or Ctrl+L to edit the address), bookmark and one ⋯ menu with every address-bar action; with both bars hidden, the tabs list at the pointer carries the same controls and Ctrl+L opens it ready to edit the address. 0.8.4: the address-bar buttons are always there: Copy address, Clear, Reading mode, Translate, Page feed, Zoom, Equalizer, Tracker and ad blocking, Screenshot, Bookmarks, Ferna Feeds, AI assistant and Tab Overview stay in the address bar on every page (greyed out where they do not apply), and the same buttons are in the Ferna Tabs address bar and the tabs list while the address bar is hidden |
| Fact-check bubble | On news articles a shield in the address bar opens the Safety check panel: other coverage of the same story from Google News (searched without cookies), established outlets (international and Sri Lankan) counted separately from other sites, fact-checks (Fact Crescendo Sri Lanka, AFP and others), and warning signs in English and Sinhala (share-before-deleted, miracle cures, all-caps, no author or date). Shows evidence, not verdicts. Search on click, or automatically (Settings → Privacy). Right-click selected text → Check this claim or message |
| Scam and payment guard | A page asking for a password, card, PIN or OTP that presents itself as a Sri Lankan bank (official addresses from the CBSL list of licensed banks), wallet, telecom, courier or government office but is not on its site gets a warning before you type (Leave / Go to the official site / I trust this site). Pages with the patterns of Sri Lankan SMS and WhatsApp scams (courier customs fee, prize wins, OTP requests, account blocking, KYC update links, easy money) are flagged; pasted or selected messages are checked, and each link in them is compared with the organisation the message names. Runs on the PC |
| Smart workspaces | Notices sites you open together at about the same time of day on 3+ days (e.g. LMS, Gmail and timetable at 8 a.m. on weekdays) and offers a workspace with those sites pinned that opens itself on a schedule (also when the browser starts up to 90 min later). Settings → Workspaces: days, time, open now, any workspace on a schedule, forget. Notes stay on the PC, encrypted, six weeks; never in private windows |
| Also | Bookmarks (import/export), history, downloads, private windows, find, zoom per site, print, session restore, focus mode, tracker/ad/malware blocking, HTTPS-first, secure DNS, re-assignable shortcuts |

## Security model (short)

- Every web page runs in Chromium's OS sandbox with site isolation; no Node.js and no Ferna IPC. The
  extension libraries add a preload to web-session frames that only acts on `chrome-extension://` pages
  and chromewebstore.google.com; ordinary pages see no bridge (tested). The YouTube preload exposes
  nothing and acts only on YouTube. Page tools (selection menu, YouTube watcher) run in
  isolated worlds with no channel back to the browser.
- Extensions are installed only after the user confirms their permissions; .crx signatures are verified;
  private windows run without extensions.
- The browser UI and Ferna pages live on a private `ferna://` scheme in a separate session; a page
  can never be navigated into a view that has Ferna's preload (the view is swapped instead).
- One IPC channel; each command lists which Ferna page may call it and the type of every argument.
- Deny-by-default permissions, HTTPS-first with an interstitial, DNS over HTTPS, network-level
  blocking (EasyList, EasyPrivacy, URLhaus), risky-download warnings and Mark of the Web.
- Bookmarks, history and session encrypted with Windows DPAPI; private windows write nothing.
- Electron fuses: RunAsNode, NODE_OPTIONS and inspector flags off; cookie encryption on; app
  loads only from its ASAR.

"Military grade" is not a certification. Known gaps versus Chrome: Chromium fixes reach Electron a
few days later (ship patch builds within 7 days), no Google Safe Browsing (local phishing/malware lists instead),
Widevine DRM only in the separate Streaming edition (castLabs Electron, one version behind; built by
`.github/workflows/streaming-edition.yml` once a free castLabs EVS account is added), ASAR integrity validation only in CI
release builds, builds are not Authenticode-signed until the free SignPath Foundation signing is set up (secrets
`SIGNPATH_API_TOKEN`, `SIGNPATH_ORGANIZATION_ID`; Windows shows "unknown publisher" until then), no phone apps, no live
captions or casting (Chromium features Electron does not include), and no independent security audit. See the design
specification for the full threat model.

## Linux

Packages for x64 (Intel/AMD) and ARM64, built from the same code as the Windows version. Tested on
Ubuntu 24.04; any distribution with glibc 2.28 or later and a recent desktop (GNOME, KDE Plasma,
Xfce, Cinnamon) should work, on X11 or Wayland.

| Package | Install | Updates |
|---|---|---|
| `.deb` (Ubuntu, Debian, Mint, Pop!_OS) — **recommended** | `sudo apt install ./FernaSundaree-0.6.1-x64.deb` | Downloaded, verified, then `pkexec dpkg -i` (asks for your password) |
| `.rpm` (Fedora, RHEL, openSUSE) | `sudo dnf install ./FernaSundaree-0.6.1-x64.rpm` | Same, with `pkexec rpm -U` |
| `.AppImage` (any distribution, no install) | `chmod +x FernaSundaree-0.6.1-x64.AppImage` and run it | The verified new AppImage replaces the file, then restarts |
| `.tar.gz` | Unpack anywhere, run `ferna-sundaree` | Saved to Downloads for you to unpack |

Use the `-arm64` files on ARM computers (Raspberry Pi 4/5 with a 64-bit OS, Snapdragon laptops). Updates
are signed with the same Ferna key as on Windows and refused if the signature or checksum is wrong.

**Sandbox and AppImage on Ubuntu 23.10+.** Ubuntu restricts unprivileged user namespaces, which Chromium's
sandbox uses. The `.deb` installs an AppArmor profile so the sandbox works; an AppImage cannot, and would have
to run without the sandbox. Ferna Sundaree never turns the sandbox off by itself, so on Ubuntu use the `.deb`.
(The `.deb` and `.rpm` also set up `chrome-sandbox` for older kernels.)

What differs from Windows:

| Windows | Linux |
|---|---|
| Profile, history and vault encryption with DPAPI | Your login keyring (GNOME Keyring or KWallet, via libsecret). With no keyring, the browser says the vault is not encrypted. |
| Windows Hello before showing a password | Your account password through polkit (`pkexec`) |
| Passkeys in Windows Hello | USB/NFC security keys and phones (QR code). Recent systemd (244+) lets you use USB keys out of the box; on older systems install the udev rules (`sudo apt install libu2f-udev`) |
| Microsoft Defender scans downloads | ClamAV, if installed: `sudo apt install clamav clamav-daemon` (uses `clamdscan`, else `clamscan`) |
| Group Policy (ADMX) | JSON files in `/etc/ferna-sundaree/policies/managed/`, owned by root and not writable by others; see `resources/policy/README.txt` |
| Start-menu shortcuts for profiles and site apps | `.desktop` launchers in `~/.local/share/applications` and on the desktop |
| Settings → Default apps | Settings → Make default runs `xdg-settings` and `xdg-mime` (browser, links and PDFs) |
| Exam mode hides the window from screenshots | Not possible on Linux; disable capture apps on exam computers. Kiosk, always-on-top, refocus and the password still apply. |
| Read aloud with Windows voices | speech-dispatcher voices (`sudo apt install speech-dispatcher espeak-ng`) |

## Build

```
npm ci
npm test            # unit tests
npm run test:e2e    # end-to-end under Xvfb (Linux), screenshots in test/e2e/out
npm start           # run from source
npm run dist        # on Windows: Setup exe, MSI (WiX) and portable exe in dist/
npm run dist:msix   # on Windows: MSIX package for the Microsoft Store
npm run dist:msi-linux  # on Linux: MSI from dist/win-unpacked with msitools (wixl)
npx electron-builder --linux --x64 --arm64 --publish never && node tools/linux-names.js
                    # on Linux: AppImage, .deb, .rpm (needs rpmbuild: sudo apt install rpm), .tar.gz
node tools/make-crx.js <folder> <out.crx> [key.pem]   # pack and sign an extension
```

Update signing (once): `node tools/update-key.js` creates `update-signing-key.pem` (keep it secret and backed
up; never commit it) and writes the public key into `src/main/update-key.js`. Put the whole PEM text into the
GitHub secret `UPDATE_SIGNING_KEY`. The release workflow then runs `node tools/sign-update.js`, which writes
`update.json` + `update.json.sig`; installed copies accept only updates signed with that key.

Weekly Chromium security updates: `.github/workflows/chromium-patches.yml` checks every Thursday for a new
Electron patch, pins it, bumps the patch version, runs every test, builds, signs and publishes (after your one-click
approval, or automatically), and copies the release to an optional S3/R2 update mirror. Set-up:
[docs/AUTOMATIC-SECURITY-UPDATES.md](docs/AUTOMATIC-SECURITY-UPDATES.md).

Release: push a tag `vX.Y.Z`; the workflow tests on Ubuntu (sandbox on), builds the Windows installers on
`windows-latest` and the Linux packages on `ubuntu-latest` (each smoke-tested), then one job signs a single
`update.json` covering every file and attaches everything with `SHA256SUMS.txt` to the release.

## Layout

```
src/main/       main process: windows, tabs, workspaces, IPC gate, network policy, capture, storage
src/preload/    the single preload used by Ferna pages only
src/pages/      browser UI, overlay (Tab Overview, list at pointer, palette, screen-sharing picker), internal pages
src/features/   pdf-reader/ (Ferna PDF Studio 1.3.0 viewer + bridge: ferna-shim.js), tabs/
build/          icon, installer registration (Default apps)
test/           unit and end-to-end tests, fixtures
```

Profile data: `%LOCALAPPDATA%\FernaSundaree\Profiles\Default` (override with `FERNA_SUNDAREE_DATA`).

MIT licence · Ferna Software Solutions
