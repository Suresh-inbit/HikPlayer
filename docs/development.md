# Development and testing

[Developer guide](README.md) · [Service API](service.md) · [Playback internals](playback.md)

## Prepare a development machine

Use Node.js, npm and the LG webOS CLI. Install the Developer Mode app on the TV and pair it with the development machine using [LG's setup guide](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app). The examples use the paired alias `myTV`. Substitute your own alias if needed.

Run commands from the project root. An existing CLI installation provides the `ares-*` commands. With the CLI cached in npm, the following form also works:

```sh
npm exec --offline --package @webos-tools/cli -- ares-setup-device --list
```

The HTML UI calls a webOS service. Opening the HTML file on a laptop alone cannot exercise the service or the TV decoder. No laptop process is required for day-to-day viewing.

## Change the DVR address

Enter a private IPv4 address in **Settings** on the TV. The service validates the address on every request. The DVR uses HTTP port 80 and RTSP port 554. The CLI device profile holds the TV address separately.

## Offline tests

Run `node --test tests/*.test.js` from the repository root. These tests use simulated inputs. Use the hardware checks below to verify the actual TV and DVR.

## Build and deploy

Keep the release versions in [appinfo.json](../player/appinfo.json) and [package.json](../tvservice/package.json) aligned. Use the generated filename when installing another version. The service directory is required in the package.

```sh
for file in player/*.js tvservice/*.js; do
  node --check "$file" || exit 1
done
ares-package player tvservice
ares-install --device myTV com.home.parentcameras.player_2.6.1_all.ipk
ares-launch --device myTV com.home.parentcameras.player
```

Generated IPKs are ignored by Git. The CLI can warn that the TV runs a different Node version. Verify service startup on the target TV after packaging. Renew the Developer Mode session before it expires.

## Smoke test on the TV

| Action | Expected result |
| --- | --- |
| Launch, sign in, then reopen | The grid loads with saved channels, names and layout. |
| Move focus across the four previews | The yellow border follows the remote. Check the composite feed or individual JPEG updates. |
| Press OK, switch cameras, then press Back | Video fills the screen, changes channels and returns to the grid. |
| Open Recordings and choose Yesterday | A green timeline appears for available footage. The player and controls stay visible together. |
| Move the timeline, press OK, then try ±30 seconds | The cursor moves independently until confirmed. A jump opens video in the selected interval. |
| Pause, resume and switch back to live | Playback resumes near the saved second and grid images return. |
| Leave a recording playing for at least a minute | Elapsed time continues past the buffer cleanup threshold. Check for stalls and unexpected fallback. |
| Hide and restore the app | The previous view reconnects without a second active stream. |

## Measure playback

Run the inspector for the installed app and open the URL printed by the CLI.

```sh
ares-inspect --device myTV --app com.home.parentcameras.player
```

In the app's developer console, run the following once before opening a stream. It logs playback timing and buffer depth without printing the video URL or login.

```js
const screenVideo = document.querySelector('video');
function reportPlayback(event) {
  const ranges = screenVideo.buffered;
  const end = ranges.length ? ranges.end(ranges.length - 1) : 0;
  console.log(event.type, performance.now(), screenVideo.currentTime,
    Math.max(0, end - screenVideo.currentTime),
    screenVideo.currentSrc.startsWith('blob:') ? 'MSE' : 'HLS or pending');
}
for (const name of ['loadstart', 'playing', 'waiting', 'error', 'ended']) {
  screenVideo.addEventListener(name, reportPlayback);
}
```

For end-to-end latency, record `performance.now()` immediately before selecting the camera or time. Compare it with the first `playing` event and confirm that `currentTime` advances. A measurement starting at `loadstart` can omit the DVR search and HLS preparation. Track later `waiting` events separately. Reloading the app clears these temporary listeners.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Installer cannot connect | Check the TV's current IP, the CLI alias and Developer Mode session. Enable Key Server for pairing. |
| Login rejected | Verify credentials on the DVR. Reopen Settings to correct the saved login. Avoid logging the `cameraLogin` object. |
| Previews work but live video fails | Check RTSP port 554, camera substream availability and video permissions. Previews use a separate HTTP endpoint. |
| Live video works but the timeline is empty | Check the camera, date, DVR clock, recording schedule and playback permissions. A failed search displays a separate error. |
| Playback opens at the wrong time | Compare the DVR overlay with the selected clock time. Review the local-time convention in [playback.md](playback.md#recording-time). |
| Playback pauses or switches to HLS | Compare buffered seconds with `waiting` events. Inspect packet timing, keyframe spacing and MSE errors before adjusting buffer thresholds. |

## Publish a release

Keep both package versions in sync and update the version history. After the checks on main pass, push a matching tag such as `v2.6.1`. The release workflow checks the tag and manifests, runs tests, builds the IPK and publishes it with SHA256SUMS. Only the publish job has repository write permission. Verify the release assets and the update check on a paired TV.

The release checker uses the public latest-release endpoint without a token. It accepts a stable version only when the corresponding IPK is present. Successful checks are cached for 24 hours. Manual checks bypass the cache. The checksum detects mismatched downloads and is distributed alongside the IPK. It is not a separate digital signature.
