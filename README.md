<img src="player/largeIcon.png" width="88" alt="Home Cameras app icon" align="right">

# HikPlayer

**Home Cameras for LG webOS TV** lets you watch live cameras and browse recordings directly from a Hikvision DVR on your home network. Once installed, the app runs on the TV without a laptop, cloud service or separate relay.

[Version history](docs/version.md) · [Developer guide](docs/README.md) · [Performance tests](docs/performance.md)

## What works

- Watch four cameras using one Zero-Channel video feed, or use SD or HD JPEG previews.
- Open a camera full screen and switch channels with the remote.
- Browse recordings by camera and date. Jump to alarm events or seek with the Magic Remote.
- Save camera names, display preferences and a DVR login on the TV.

## What you need

- An LG webOS TV with Developer Mode and a computer with Node.js and the webOS CLI for installation.
- A Hikvision DVR reachable at a private IPv4 address on the same network. The app uses ISAPI over HTTP on port 80 and RTSP over TCP on port 554.
- A DVR account with live view and playback permissions. Event history may also require log access.

The tested setup uses H.265 for individual cameras and H.264 for the four-camera composite. The composite assumes channels 1–4 in that order in a 2×2 layout. Other layouts use snapshots. Device firmware, decoder support and available DVR features vary. Playback is video-only. The DVR handles recording.

## Build and install

1. Install the CLI with `npm install --global @webos-tools/cli`. Follow [LG’s Developer Mode guide](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app) to pair your TV. Keep the Developer Mode session active.
2. From the project root, run the commands below. Replace `myTV` with the alias you paired.

```sh
ares-package player tvservice
ares-install --device myTV com.home.parentcameras.player_2.6.4_all.ipk
ares-launch --device myTV com.home.parentcameras.player
```

3. Enter the DVR’s private IPv4 address, username and password on the TV. Choose **Save and watch**. Upgrading from a version with a built-in DVR address requires entering the address and password once.

**Privacy:** The TV saves the login in plaintext app storage. The local HTTP and RTSP connections are unencrypted. Use a trusted LAN and a dedicated DVR account with minimal permissions. To remove the saved login, open **Settings → Forget login** and confirm. Keep credentials, footage and pairing keys out of public issues and commits.

## Updates

**Settings → Check for updates** looks up the latest stable [GitHub release](https://github.com/Suresh-inbit/HikPlayer/releases/latest). Automatic checks are on by default. Turn off **Auto check** in Settings to disable them. The TV contacts GitHub directly, which exposes the network's public IP address to GitHub. No DVR address, credentials or footage are included in this request. Local viewing works offline.

To install the latest version on a paired TV, run the following from the repository on a Linux computer on the same LAN with GitHub CLI authenticated, npm and GNU sha256sum installed. Replace `myTV` with your paired alias.

```sh
./scripts/update-tv.sh myTV
```

The script downloads the IPK, compares it with the release checksum, installs it and launches the app. The TV does not install packages itself. Developer Mode must be active.

## Remote controls

| View | Action |
| --- | --- |
| Grid | Choose a tile with the arrows and press OK. From the top row, press Up for Recordings and Settings. |
| Live camera | Left and Right change channels. Back or OK returns to the grid. |
| Recordings | Choose a camera and date. Hour, minute, 30-second and event buttons jump immediately. |
| Timeline | Green marks footage. Orange marks events. Move with Left and Right, then press OK. A pointer click jumps immediately. |

## Development

Run `node --test tests/*.test.js` with Node.js 22 for offline tests. See [development and testing](docs/development.md) for hardware checks and troubleshooting. This independent project is unaffiliated with LG and Hikvision.

## License

HikPlayer’s original code is available under the [MIT License](LICENSE). The bundled LG webOSTV.js library retains its [Apache 2.0 license](player/webOSTVjs-1.2.13/LICENSE-2.0.txt).
