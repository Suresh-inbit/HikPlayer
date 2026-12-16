# HikPlayer developer guide

HikPlayer ships as **Home Cameras** on LG webOS. The TV runs both the interface and a Node.js service. The DVR stores recordings and supplies video over the home network. The laptop is only needed for development and installation.

| Task | Start here |
| --- | --- |
| Review changes by version | [Version history](version.md) |
| Build, install, or troubleshoot the app | [Development and testing](development.md) |
| Change the grid, remote navigation, or saved settings | [Architecture and UI state](architecture.md) |
| Add a DVR operation or debug a recording lookup | [Service API and DVR integration](service.md) |
| Investigate slow startup, stalls, or incorrect timestamps | [Video and playback](playback.md) |
| Compare grid refresh rates and simultaneous H.265 playback | [Performance measurements](performance.md) |
| Learn the remote controls | [User guide](../README.md) |

## Follow a camera selection through the code

1. The user presses OK on a tile. [player.js](../player/player.js) calls `live(index)`, stops the grid subscription and selects a channel.
2. [media.js](../player/media.js) chooses the playback format and requests `watch` over the webOS service bus.
3. [service.js](../tvservice/service.js) opens a temporary HTTP listener on the TV's loopback interface. [stream.js](../tvservice/stream.js) receives the camera's compressed video over RTSP.
4. [mp4.js](../tvservice/mp4.js) packages HEVC frames into fragmented MP4. The fallback uses [mux.js](../tvservice/mux.js) to build MPEG transport stream segments.
5. The same HTML video element displays live video and [recorded footage](../player/archive.js). Closing the view releases the stream.

The service implements the DVR protocols directly. The platform dependencies are LG's bundled [webOSTV.js](../player/webOSTVjs-1.2.13/webOSTV.js) library, the TV's `webos-service` runtime, Node built-ins and the TV media engine. The [LG library license](../player/webOSTVjs-1.2.13/LICENSE-2.0.txt) travels with the package.
