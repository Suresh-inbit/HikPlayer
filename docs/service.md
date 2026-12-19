# Service API and DVR integration

[Developer guide](README.md) · [Architecture](architecture.md) · [Playback](playback.md)

The web app calls `webOS.service.request` with the URI `luna://com.home.parentcameras.player.service`. [service.js](../tvservice/service.js) registers five methods. The four media methods receive `host` (private IPv4), `user` and `password` in its payload. Channel numbers are strings. The examples below omit credentials.

| Method | Additional payload | Successful result |
| --- | --- | --- |
| `grid` | `{"subscribe":true,"channels":["1","2","3","4"],"quality":"SD"}` | Subscribed response with a base URL. Append the channel number to fetch one JPEG. |
| `watch` | `{"subscribe":true,"channel":"1","format":"mp4"}` | Subscribed response with the video URL. Omit `format` for HLS. |
| `recordings` | `{"channel":"1","day":"2026-12-16"}` | One response such as `{"returnValue":true,"ranges":[[0,3600],[7200,9000]]}`. |
| `events` | `{"channel":"1","day":"2026-12-16"}` | Alarm starts in seconds from midnight with channel and type, returned as an `events` array. |

For recorded playback, add this field to `watch`. Omitting it selects live video.

```json
{
  "recording": {
    "start": "20261216T100000Z",
    "end": "20261216T103000Z"
  }
}
```

The service checks the compact timestamp pattern and requires start to precede end. The UI chooses an end time from the recording index. See [time handling](playback.md#recording-time) before changing the timestamp conversion.

The separate `reachability` method accepts only the DVR host and returns a boolean `reachable`. A valid RTSP response including an authentication challenge confirms connectivity. It does not verify credentials or camera availability. The UI checks every 15 seconds, retries after five seconds on failure, and pauses while hidden.

## Zero-Channel video

For the standard four-camera grid, `watch` accepts live channel `"0"` and format `"annexb"`. The service requests RTSP channel 001. Each access unit starts with a nine-byte header containing a big-endian 32-bit payload length, a big-endian 32-bit RTP timestamp and a flags byte. Bit 0 indicates a keyframe and bit 1 indicates HEVC. H.264 uses the canvas decoder. HEVC reopens the stream with the existing MP4/HLS player.

## Local media delivery

Each subscription creates a listener on `127.0.0.1` with an OS-assigned port and a random 18-byte path token. The URL is meaningful only on the TV during that session. Treat it as temporary and private. Responses use `Cache-Control: no-store`.

- **Grid** accepts one to four channels. A request outside the subscription returns 404. A rejected login returns 401, an invalid image returns 502 and a transport failure returns 503.
- **MP4** returns a URL as soon as the listener starts. The first GET opens RTSP. A second GET on the same session returns 404. When the HTTP writer fills, it pauses the RTSP socket until the writer drains.
- **HLS** starts RTSP immediately. The service returns a playlist URL once four segments are available or a shorter recording finishes. The playlist and numbered segments share the same path prefix.

Luna failures use `returnValue: false`, `errorText` and `errorCode`. Code 1 indicates invalid input, 2 indicates session or streaming failure and 3 indicates a recording search failure. The UI should also handle a valid empty search result.

## DVR requests

Replace `DVR_IP` with the address saved on the TV. The TV initiates all connections. For channel 1, the requests are:

| Purpose | Request |
| --- | --- |
| Preview | `GET /ISAPI/Streaming/channels/102/picture` over HTTP |
| Recording index | `POST /ISAPI/ContentMgmt/search` with XML for track `101` |
| Live video | `rtsp://DVR_IP:554/Streaming/channels/101` |
| Recorded video | `rtsp://DVR_IP:554/Streaming/tracks/101/?starttime=20261216T100000Z&endtime=20261216T103000Z` |

SD previews request `02` at 704 × 480. HD previews request `01` at 1920 × 1080.
Live video and recorded playback use the main stream suffix `01`. For example, camera 4 uses `402` and `401`.

[previews.js](../tvservice/previews.js) sends HTTP Digest requests with MD5 and `qop=auth`. During grid viewing, the service pools up to four HTTP connections and reuses the Digest challenge per channel with an incrementing nonce count. A 401 triggers a fresh challenge. After a second 401, that client stops retrying the rejected login. The HTTP inactivity timeout is 4.5 seconds and each response is capped at 4,000,000 bytes. HTTP and RTSP traffic use the local network without TLS.

The recording search requests 100 results at a time. It follows `MORE`, advances by the number of returned items and reuses the search ID. Preserve the DVR field spelling `searchResultPostion`. The parser extracts time spans from XML, clips them to the requested day, sorts them and merges overlaps and gaps of at most one second. A different firmware's XML structure may require parser changes.

[stream.js](../tvservice/stream.js) handles RTSP Digest separately. It negotiates video with DESCRIBE, SETUP and PLAY, sends OPTIONS every 20 seconds and ends an inactive socket after 15 seconds. Video RTP packets arrive on interleaved TCP channel 0. Audio is ignored.

## Event history

The separate `events` request uses `POST /ISAPI/ContentMgmt/logSearch` with
`log.hikvision.com/Alarm`. The DVR returns all channels. The service filters on
the channel suffix in each alarm ID and uses the local `StartDateTime` field.
It requests 64 rows per page in six-hour windows and splits windows reaching
the recorder's 2,000-row limit. Error code 4 indicates unavailable alarm history.
The UI displays only starts inside recorded ranges. A missing log permission
can prevent markers even when video is available.
