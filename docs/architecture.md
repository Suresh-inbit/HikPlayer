# Architecture and UI state

[Developer guide](README.md) · [Service API](service.md) · [Playback](playback.md)

```mermaid
flowchart LR
  subgraph TV["LG webOS TV"]
    UI["Web app"]
    Service["Node.js service"]
    Player["HTML video / grid images"]
    UI -->|"Luna requests"| Service
    Service -->|"Loopback HTTP"| Player
    UI -->|"Controls"| Player
  end
  DVR["Hikvision DVR"]
  Service -->|"ISAPI requests"| DVR
  DVR -->|"JPEG and recording index"| Service
  DVR -->|"RTSP / interleaved RTP"| Service
```

## Package layout

The [app manifest](../player/appinfo.json) launches [index.html](../player/index.html). The [service manifest](../tvservice/services.json) registers the service named in [package.json](../tvservice/package.json). Keep the service name aligned with the Luna URI in [player.js](../player/player.js).

The UI uses classic scripts sharing a global scope. Load order matters. LG's library loads first, then [media.js](../player/media.js), [mosaic.js](../player/mosaic.js), [player.js](../player/player.js) and [archive.js](../player/archive.js). For example, `stop()` calls `releaseMedia()` during initial navigation, so the cleanup function must already exist. Functions in the media script use the shared video element once the UI has initialized.

## Views and input

| Mode | Entry point | Behavior |
| --- | --- | --- |
| `setup` | `settings()` | Edits the login, ordered channel list, first four camera names and grid aspect ratio. |
| `grid` | `grid()` | Shows one composite stream or up to four JPEGs per page. Each tile tracks its channel through the selected list index. |
| `single` | `live(index)` | Plays one live stream full screen. Left and Right wrap through the configured channels. |
| `archive` | `openArchive(reset)` | Keeps the video, control panel and timeline on screen together. `archiveKey()` handles remote input. |

The app handles Back because the manifest sets `disableBackHistoryAPI`. Back returns from live or recordings to the grid. In settings with a saved login, Back cancels edits. At the root, the app calls `webOS.platformBack()`.

The shared video element lives inside `#single`. In archive mode, `show()` makes both sections visible. The CSS selector `#archive:not([hidden]) ~ #single` positions the video to the left of the controls. Preserve that sibling order when changing the HTML. Archive arrow navigation uses button rectangles, so moving a button can change its remote neighbors.

## Lifecycle and race prevention

- `stop()` increments `generation`, releases the media session, cancels the outstanding service request, resets the video element and leaves tile cleanup to `show()`.
- Async callbacks compare their captured generation with the current value. Preserve these checks around new asynchronous work, especially after a fetch or camera change.
- The service owns one current grid or video session. A new subscription replaces it. Cancellation checks the message token so an old cancellation cannot stop the newer session.
- When the TV hides the app, the UI saves the archive position where applicable and stops active work. On return it reopens the previous view. Settings stay open while hidden.

## Saved settings

The TV stores JSON under `localStorage.cameraLogin`. The password is plain text in that app storage. Avoid printing the object in diagnostics. A DVR account with preview and playback permissions is sufficient for normal use.

| Key | Meaning |
| --- | --- |
| `host` | DVR address in a private IPv4 range. |
| `user`, `password` | Credentials sent to the TV service with requests. A blank password reuses the saved one only for the same address and user. |
| `channels` | Ordered, deduplicated channel numbers as strings, each from 1 through 99. |
| `names` | Camera labels indexed by channel number minus one. Reordering tiles preserves their labels. |
| `quality` | SD or HD grid previews. Existing settings default to SD. |
| `original` | True preserves preview proportions. False fills each grid tile. |
| `version` | Settings schema version, currently 2. Unversioned settings are migrated by adding missing default channels and honoring the old `last` selection when possible. |

`remember()` persists changes after a preview succeeds or the player prepares playback. **Forget login** requires a second selection and removes the stored entry. Settings migration and app release numbering are independent.
