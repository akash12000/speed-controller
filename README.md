# Tempo for Safari

Watch videos at your pace. Tempo is a Safari extension that sets any playback speed from 0.25× to 8×, remembers your speed for each website, and adds floating controls and keyboard shortcuts. It follows the system's light or dark appearance and has no account, analytics, dependencies, or network requests.

## Install on a Mac

You need:

- **macOS 12 or later with Safari 16.4+**
- **Xcode**, free from the App Store. Open it once after installing, then sign in under **Xcode → Settings → Accounts** with your Apple ID (a free account works).
- **GitHub CLI**, to download this private repo: `brew install gh`, or use the installer from [cli.github.com](https://cli.github.com).

```sh
gh auth login
gh repo clone akash12000/speed-controller
cd speed-controller
./scripts/install-safari-app.sh
```

The script builds and signs `Tempo.app`, installs it in `/Applications`, and opens it once so Safari registers the extension. Then:

1. In Safari, open **Settings → Extensions** and turn on **Tempo**.
2. Allow it on the websites you want (or on all websites), and reload tabs that were already open.
3. Click **Tempo** in the toolbar on a page with a video, or hover over the video for the floating controls.

**Update:** `git pull && ./scripts/install-safari-app.sh`. Safari keeps Tempo enabled and your settings.

**Signing with a different Apple account:** the project is set up for team `FD9FK9YS95`. To use another team, pass its 10-character ID, which you can find in Xcode → Settings → Accounts:

```sh
TEAM_ID=ABCDE12345 ./scripts/install-safari-app.sh
```

Free development certificates last about a year. If Safari stops loading Tempo after that, run the script again.

### Try it without Xcode

Safari can load the extension temporarily, until it quits or for 24 hours:

1. In **Safari → Settings → Advanced**, turn on **Show features for web developers**.
2. In **Settings → Developer**, choose **Add Temporary Extension…** and select the `extension` folder.
3. Turn on Tempo in **Settings → Extensions**.

## Using Tempo

- **Speed:** type any speed from 0.25× to 8× (to the hundredth), pick a preset, drag the slider, or use **− / +** for 0.1× steps.
- **Remember website speeds** saves a speed per website. Embedded players use the page's website.
- **Make default** uses the current speed on websites without a saved speed.
- **Keep voices natural** preserves audio pitch where the player supports it.
- **Floating video controls** shows a small speed control on the video when you hover, focus, or change speed.
- The **top switch** pauses Tempo and restores each video's original speed and pitch.

| Shortcut | Action |
| --- | --- |
| `S` / `D` | Slower / faster by 0.1× |
| `⌥ \` | Reset to 1× |
| `⌥ S` | Show or hide floating controls |
| `⌥ [` / `⌥ ]` | Slower / faster (alternate keys) |

Shortcuts work when the page has a video and you aren't typing in a text field. You can turn them off under **Keyboard shortcuts** in the popup.

**Limitations:** Tempo controls standard HTML video, including videos added later and players inside open shadow roots. Some live streams and protected players reject speed changes; Tempo then shows the actual speed and a warning. Closed shadow roots, Safari's own pages, and local files are out of reach. In native video-only fullscreen, use the toolbar button or shortcuts. Videos embedded from another site may need permission for that site too.

## Development

Safari loads `extension/` as is: there is no build step. Development tools need **Node 22+**.

```sh
npm ci
npx playwright install webkit chromium
npm run check && npm test
```

| Command | What it does |
| --- | --- |
| `npm run check` | Validates the manifest, files, syntax, popup CSP, version agreement, and Xcode file references |
| `npm test` | Unit tests plus real WebKit and Chromium tests of video playback, the popup, and the installed extension |
| `npm run safari:install` | Same as `./scripts/install-safari-app.sh` |
| `npm run package` | Creates `dist/Tempo-Safari-<version>.zip` for temporary installs |
| `npm run icons` | Regenerates PNG icons from `extension/icons/*.svg` |
| `npm run bump -- 1.2.3` | Sets the version in `package.json`, `manifest.json`, and Xcode, and increments the build number |

The Xcode project references the files in `extension/` directly rather than copying them. After you edit them, reinstall to test in Safari, or use a temporary extension. If you **add a file** to `extension/`, also add it to the *Tempo Extension* target in Xcode; `npm run check` reports any you miss.

**Releasing:** run `npm run bump -- <version>`, then `npm run check && npm test`, commit, and reinstall. GitHub Actions runs the checks and tests on every push.

## Project layout

```
extension/       The Safari web extension: manifest, background, content script, popup, icons
safari-project/  Xcode project for the Tempo app that contains and signs the extension
scripts/         Install, check, package, version bump, and icon generation
tests/           Node unit tests, Playwright browser tests, and fixtures
```

## Privacy and permissions

Settings stay in Safari's local extension storage. Website hostnames are saved only when you set a speed with website memory on. Tempo asks for `storage`, `activeTab`, and website access so it can find videos and change their speed. Safari lets you limit access to the websites you choose. Nothing is sent anywhere.
