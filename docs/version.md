# Home Cameras version history

## 19 December 2026

### 2.6.3–2.6.4 · DVR connection status

A colored dot and the labels **Connected** and **Disconnected** report whether the DVR answers the TV on RTSP port 554. The check runs separately from video, GitHub updates and the Developer Mode connection.

## 16 December 2026

### 2.6.1–2.6.2 · Release notifications

Settings shows the installed version and can check GitHub for updates. A grid notice appears when a newer stable IPK is available. Automatic checks can be disabled. A paired computer can install the latest release with one command. Version 2.6.2 is a version-only release for testing that upgrade path.

### 2.6.0 · Configurable DVR address

Enter the DVR’s private IPv4 address on the TV. Live video, recordings, event searches and previews all use the saved address. Changing the address or username requires the password again.

### 2.5.8 · Magic Remote seeking

Click a recorded time or orange event marker to start playback immediately. Left and Right still move the cursor without interrupting playback until you press **OK**.

### 2.5.6–2.5.7 · Live grid recovery

The H.264 grid restarts decoding at a keyframe when the decoder falls behind. It handles out-of-order setup data and RTP clock resets. If Zero-Channel reports HEVC, the app tries the MP4/HLS player before JPEG previews. HEVC routing was tested with simulated input. Version 2.5.7 gives brief bursts time to drain before resetting.

### 2.5.4–2.5.5 · Playback shortcuts

- **2.5.4** moved cameras to the top right and playback controls above the timeline. Hour and minute jumps now start playback immediately. The separate **Play from here** button was removed.
- **2.5.5** made **Previous event** and **Next event** play immediately. Focus stays on the button for repeated jumps. Event navigation wraps within the selected day. Timeline arrows and orange markers still wait for **OK**.

### 2.5.3 · Widescreen grid

The native player left black bars on both sides of the four-camera feed. Widescreen mode now uses WebCodecs to draw the full frame across the grid without cropping. **Original** preserves the source proportions.

### 2.5.2 · Live four-camera video

The TV could sustain only one of four independent video streams during testing. The standard camera order (1, 2, 3, 4) now uses the DVR’s Zero-Channel feed, which combines all four views into one H.264 stream at about 12 fps. Other camera orders and failed connections use JPEG previews.

### 2.5.1 · Faster previews

Reusing DVR connections and counting download time toward the refresh interval raised the measured SD update rate from 0.86 to 3.09 updates per second per camera. [Performance tests](performance.md) also recorded occasional stalls.

### 2.5.0 · TV interface redesign

- Reserved yellow for remote focus and made active camera and date selections easier to distinguish.
- Added live indicators, camera position dots, a paused badge and a time bubble above the timeline.
- Grouped camera settings and separated **Forget login** from the save controls.

### 2.4.0 · Grid quality and event history

- Added an SD/HD preview setting. SD became the default for the grid, while full-screen live video kept the HD stream.
- Added orange markers for DVR events with matching recordings, plus event type, timestamp and previous/next navigation.

### 2.3.1 · First version preserved in Git

Home Cameras connected the LG TV directly to the DVR without a laptop relay. It included a four-camera preview grid, full-screen live viewing, a saved login and remote-controlled recording playback with a date selector and timeline. HEVC playback used Media Source Extensions with an HLS fallback.

Earlier builds are included in this baseline because their individual version numbers are unavailable in the repository.
