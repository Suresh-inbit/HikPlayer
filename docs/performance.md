# Grid performance on the test TV

[Developer guide](README.md) · [Playback pipeline](playback.md) · [DVR integration](service.md)

On 16 December 2026, **Home Cameras 2.5.1 averaged 3.1 SD preview updates per second per tile** on the four-camera grid. In a separate H.265 test, only the most recently started video kept playing. Version 2.5.3 uses one composite stream for the standard grid and keeps JPEG previews as a fallback.

The Hikvision DVR was wired to the router and the LG webOS TV used Wi-Fi. The TV fetched media directly from the DVR. The laptop ran the inspector and collected timing data.

## SD grid refresh and jitter

Each row represents one 14-second run with all four cameras visible. The median range spans the four individual tile medians. The longest gap is the largest interval observed on any tile.

| Build and SD timing | Updates per tile in 14 s | Average updates/s per tile | Median interval | Longest gap |
| --- | ---: | ---: | ---: | ---: |
| 2.5.0, 850 ms wait after fetch | 11–13 | 0.86 | 1,005–1,092 ms | 1,716 ms |
| 2.5.1, 250 ms target interval | 42–44 | 3.09 | 282–302 ms | 2,862 ms |
| Temporary 333 ms target | 28–29 | 2.05 | 324–341 ms | 2,496 ms |

The inspector counted image load events in 2.5.0 and tile image replacements in 2.5.1. These measure preview updates, which can include duplicate camera images. No HD grid rate was measured.

The old loop added a fixed delay to every download. In 2.5.1, [player.js](../player/player.js) includes fetch and image loading in the interval, staggers the tiles and keeps at most one request in flight per tile. [previews.js](../tvservice/previews.js) pools HTTP connections and reuses Digest challenges per camera.

**The typical interval improved, but long stalls remain.** Two tiles had a 2.86-second gap in the 250 ms run. The 333 ms trial reduced throughput and still had a multi-second gap. The installed SD target remains 250 ms. These short runs do not establish the cause or frequency of the stalls.

## Simultaneous H.265 playback

A temporary 2.5.2 diagnostic build opened four independent RTSP substreams (102, 202, 302 and 402). The TV service repackaged each HEVC feed as fragmented MP4. Each tile had its own MediaSource and muted HTML video element. The DVR reported a 12 fps maximum for channel 102. The TV reported 960 × 480 for all four videos.

We started streams in stages, first in camera order 1 → 2 → 3 → 4, then 4 → 3 → 2 → 1. We sampled playback time, buffered end time, decoded frames and, in the second run, the paused flag.

| Test | Observation |
| --- | --- |
| One active camera | Playback time and decoded frames advanced. |
| Second camera started | The previous camera stopped advancing while its buffer grew. |
| Four cameras, forward order | Only camera 4 continued. Its decoded count rose from 93 to 300 while cameras 1–3 stayed at 78, 75 and 0. |
| Four cameras, reverse order | Only camera 1 continued. Cameras 4, 3 and 2 reported paused with buffered media available. |

In the final seven seconds of the reverse run, camera 1 advanced from 3.92 to 10.92 seconds and from 66 to 156 decoded frames. Camera 4 stayed at 2.76 seconds and 48 decoded frames while its buffer end advanced from 20.3 to 27.8 seconds. This distinguishes paused playback from an empty buffer.

**Only one stream sustained playback through this webOS media path.** The test does not establish the physical decoder count or a limit for other TVs, codecs or playback APIs. The frame counters measure decoding. They cannot confirm every frame reached the panel.

After testing, we reinstalled and launched 2.5.1. The temporary multi-stream probe is outside the production app.

## Widescreen grid in 2.5.3

Channel 001 delivers a 704 × 576 H.264 composite with cameras 1–4 in order, at roughly 12 fps. The native HLS player left side bars even with CSS fill. In Widescreen mode, [mosaic.js](../player/mosaic.js) decodes one Annex B stream with WebCodecs and draws the entire frame to a canvas stretched to the tile bounds. This changes the aspect ratio without cropping. Original mode uses native HLS.

The TV drew 79 frames during a roughly six-second check. A TV screenshot confirmed that the picture reached both grid edges. Full-screen live view and return to the composite both passed.

## Decoder recovery in 2.5.6–2.5.7

The initial three-frame limit triggered seven resets during a burst on the test TV. Version 2.5.7 closes the H.264 decoder when more than three requests remain pending for 250 ms or the queue reaches 12 frames. It discards dependent frames until a keyframe arrives, so a short freeze is possible during recovery. The six-second watchdog still applies. Signed 32-bit subtraction handles RTP wraparound. A duplicate, backwards or one-second-or-larger timestamp jump advances by 7,500 ticks, one frame at the measured 12 fps.

Run `node tests/mosaic.test.js` from the project root to check parameter ordering, timestamp handling, overload recovery and HEVC routing with synthetic data.

## Further tests

- Test one live SD stream on the focused tile alongside three JPEG previews. Measure camera-switch delay and preview stalls.
- If evaluating software decoding, measure sustained frame rate, CPU use, memory and remote responsiveness on the TV.

These options remain unverified. For future comparisons, repeat the same camera order and reverse it, record per-tile update counts and gaps over longer runs, and keep the TV connected directly to the DVR.
