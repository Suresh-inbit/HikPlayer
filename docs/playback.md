# Video and playback

[Developer guide](README.md) · [Service API](service.md) · [Testing](development.md)

## From camera to screen

The standard four-camera grid uses [Zero-Channel video](performance.md#widescreen-grid-in-253). Other layouts and fallback mode use still images. [player.js](../player/player.js) spreads initial requests across one refresh interval. Each tile targets a 250 ms interval for SD or 750 ms for HD, including fetch and image loading time. Slow responses reduce the rate without queuing more requests. The app keeps the previous image through two transient failures, then hides it and retries with a delay capped at five seconds. Each full-screen or recorded view uses a single compressed video stream.

[stream.js](../tvservice/stream.js) separates RTSP messages from interleaved RTP packets, reconstructs fragmented or aggregated H.264 and HEVC units, and groups them into frames using RTP timestamps and marker bits. It caches decoder parameters and prepends them to keyframes. Empty units are discarded. The frame callback supplies both Annex B bytes for MPEG-TS and individual units for MP4.

### Primary path — fragmented MP4

1. [media.js](../player/media.js) checks for MediaSource, the HEVC MIME type `video/mp4; codecs="hvc1.1.6.L120.B0"` and ReadableStream. It creates a MediaSource object URL and requests `watch` with `format: "mp4"`.
2. [mp4.js](../tvservice/mp4.js) waits for the first HEVC keyframe. It reads the sequence parameter set for dimensions and decoder configuration. The initialization segment contains `ftyp` and `moov`, including an `hvc1` sample entry with VPS, SPS and PPS.
3. Frame durations come from successive 90 kHz RTP timestamps. The packager emits a `moof` and `mdat` after accumulating at least 18,000 ticks, roughly 200 ms. A recording's last pending frame gets a 3,600-tick duration when the socket closes.
4. The TV reads the loopback response with Fetch and serializes SourceBuffer operations using `updateend`. The video remains encoded throughout. The TV performs decoding.

This path assumes forward-moving timestamps and uses the same decode and presentation order. It rejects non-HEVC input and timestamp differences outside 1–90,000 ticks. Check those assumptions when adding support for another DVR.

### Startup, recovery and fallback

| Condition | Current behavior |
| --- | --- |
| Initial MP4 playback | Start at 1.55 seconds of buffered media, or at the end of a shorter recording. |
| Player emits `waiting` with at most 0.5 seconds ahead | Pause to refill, then restart with 2.8 seconds buffered. |
| More than 35 seconds of history behind the playhead | Remove data older than 15 seconds behind the playhead. |
| Unsupported MSE, stream errors, or 10 seconds without a watchdog reset | Open HLS. For recordings, calculate a new start from the current playback position. |
| TV service startup exceeds 25 seconds | Fail the session if the MP4 output or HLS playlist has not become ready. |

The MSE watchdog resets on `timeupdate` and on entry to recovery. [mux.js](../tvservice/mux.js) produces the HLS fallback by packaging encoded frames into MPEG-TS. Live segments split at keyframes after roughly one second. Recordings can split between keyframes after the initial keyframe. The service keeps at most ten segments in memory and adds `#EXT-X-ENDLIST` when a recording finishes.

Buffer thresholds describe media duration. Actual startup also includes the recording search, authentication, waiting for a keyframe, network delivery and decoder startup. See [how to measure playback](development.md#measure-playback).

## Recording time

[archive.js](../player/archive.js) uses three representations of time:

| Representation | Example | Use |
| --- | --- | --- |
| Calendar day | `2026-12-16` | Search the DVR for one local day. |
| Seconds since midnight | `36000` | Place the cursor at 10 AM and test availability. |
| Compact timestamp | `20261216T100000Z` | Start an RTSP recording session. |

**This DVR reports local wall time with a trailing Z.** The code uses UTC arithmetic to preserve the clock digits. Applying another timezone offset shifts playback. The day is fixed at 86,400 seconds. Validate the convention against the image timestamp before adapting the code to another device or timezone.

Ranges use an inclusive start and exclusive end. For example, `[36000,37800]` permits 10:00:00 through 10:29:59. Opening Recordings selects ten minutes ago. If the requested time falls in a gap, `loadDay()` chooses the next recorded interval or moves near the end of the final interval.

## Playback state

- `offset` is the selected time in seconds. Yellow indicates remote focus. While `adjusting` is true, the white marker follows the playing video independently.
- `position()` adds whole elapsed video seconds to `playStart`, capped at the final second of the interval. During a pause it returns `pausedAt`.
- `replay()` starts a fresh RTSP session from the selected second to the end of that range. A 30-second jump stays within that interval. Hour and minute buttons jump immediately from the playback position, skipping gaps in the requested direction and staying within the selected day. Timeline arrows only move the cursor until OK. Pointer clicks seek immediately to the clicked second or the exact event timestamp. Clicking a gap leaves playback running.
- Pause saves the position, releases the media reader and cancels the service request. Resume opens a new stream. This explains the startup delay after resuming.
- A camera or date change reloads the recording index. A normal end returns the controls to idle. An error offers Retry.
