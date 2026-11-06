# Tempo for Safari

A Safari extension with native-style controls that follow the system’s light or dark appearance. No account, runtime dependencies, analytics, or network services.

## Installed on this Mac

The signed app is installed at `/Applications/Tempo.app`, using the Apple Development identity for the Personal Team. Safari has it enabled in the Personal and Myelin profiles with unsigned extensions disabled. The old temporary copy is disabled. This app installation has no temporary-extension 24-hour limit and is retained across Safari restarts.

Xcode 27.1 is installed. The generated native project is `safari-project/Tempo/Tempo.xcodeproj`; both targets use automatic signing with the Personal Team. The development certificate is valid through October 26, 2027; re-signing may be necessary after its expiration. There is no embedded short-lived provisioning profile in this macOS app. No paid developer enrollment was made.

## Temporary installation on another Mac (Safari 27)

1. In **Safari → Settings → Advanced**, enable **Show features for web developers**.
2. Open **Settings → Developer** and choose **Add Temporary Extension…**. Safari may ask you to authenticate to allow this unsigned development extension.
3. Select this project's **extension** folder, or select **dist/Tempo-Safari-1.0.3.zip**.
4. Enable Tempo under **Settings → Extensions**. Allow it on the video websites you choose, then reload any tabs that were already open.
5. Open a video and click **Tempo** in Safari's toolbar, or move the pointer over the video to reveal its floating controls.

Temporary extensions expire after **24 hours or when Safari quits**. Load it again to continue. For a lasting installation, package and sign a containing app with Xcode, as described below. [Apple's installation instructions](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension).

## Use

- Enter any speed from **0.25× to 8×** in hundredth increments; choose a preset; use the slider; or press **− / +** for 0.1× steps.
- **Remember website speeds** saves your chosen speed separately for each hostname. Embedded players use the containing page's hostname. This preference applies across websites.
- **Keep voices natural** preserves audio pitch when the video player supports it.
- **Floating video controls** adds a small controller that appears on hover, focus, and speed changes. Enter a custom value and press Return, or use the buttons. S/D speed feedback appears once on the active visible video; hidden players and embedded frames do not echo the preview.
- **Make default** uses the current speed for websites without a remembered preference.
- The top toggle pauses Tempo and restores each video's original playback rate and pitch settings. Resume it to apply your chosen speed again.

| Mac shortcut | Action |
| --- | --- |
| `S` | Slower by 0.1× |
| `D` | Faster by 0.1× |
| Option + `\` | Reset to 1× |
| Option + S | Show/hide floating controls |

Shortcuts apply when the page contains a video and focus is outside a text field. They can be disabled in the popup. The original Option + `[` / `]` shortcuts also remain available. Your selected speed applies to the videos in the current tab, including frames with website permission. A saved website speed also applies to future tabs on that website.

## Player limitations

Tempo controls standard HTML video elements, including videos added dynamically and inside open shadow roots. Some live streams, protected players, or websites restrict playback speed; Tempo shows the actual rate and a warning if the player keeps rejecting your choice. It retries only a few times to avoid a feedback loop. Closed shadow roots and browser-owned media interfaces cannot be controlled from the page. In Safari's native video-only fullscreen, use the toolbar or shortcuts because the floating page controls may be hidden.

Safari's built-in pages and local files are outside the extension's scope. Cross-origin embedded videos may need permission for both the website and its video host. On an existing tab, reload after granting access or loading the extension.

## Build a lasting Safari app

The extension targets **Safari 16.4 or later**. Safari versions without temporary folder installation require an app packaged with full Xcode. This Mac already has the signed app and full Xcode installed; these instructions also cover rebuilding or setting up another Mac.

After installing and selecting full Xcode:

```sh
npm run safari:project
```

The script uses Apple's `safari-web-extension-packager`, falling back to its older name `safari-web-extension-converter`. It creates `safari-project/` and references the original extension files. Open the generated Xcode project, select your development team and app scheme, and build/run the app. Enable Tempo in Safari. Distribution requires the appropriate Apple signing and distribution setup. [Apple's packaging guide](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari).

## Development and verification

Node 20+ is needed only for development. Safari loads the files in `extension/` directly without an npm build.

```sh
npm ci
npx playwright install webkit chromium
npm run check
npm test
npm run package
```

Tests exercise the background's settings, tab/frame routing, website memory, and session recovery; real WebKit and Chromium video playback; popup interactions; and a complete Chromium extension flow. The signed Safari extension has also been installed and its toolbar popup verified on this Mac with unsigned extensions disabled.

`npm run package` creates `dist/Tempo-Safari-1.0.3.zip` with `manifest.json` at its root. `npm run icons` regenerates the bundled PNG icons from the SVG using WebKit.

## Privacy and permissions

All settings stay in Safari's local extension storage. Website hostnames are saved when you choose a speed with website memory enabled. Tempo requests `storage`, `activeTab`, and HTTP/HTTPS website access so it can discover videos and adjust their playback; Safari lets you grant access only to chosen websites. It sends no page content, playback history, settings, or other information to a server. Test-only browser shims and video fixtures are outside the packaged extension.

## Files

- `extension/`: Safari-ready manifest, background scripts, popup, video controller, and icons.
- `scripts/`: validation, packaging, icon regeneration, and optional Xcode project creation.
- `tests/`: automated checks and a small locally generated test video.
- `artifacts/`: visual verification screenshots.
- `dist/`: installable temporary-extension ZIP produced by the package command.
