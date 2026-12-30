// Everything the app can ask for. Used by the TV service and by the PC preview.
const { loadLibrary, loadMusic } = require('./library');
const { readCover, readLyrics } = require('./music');
const { findLyrics } = require('./lyrics');
const { loadArtwork, searchArtwork } = require('./artwork');
const { measure } = require('./mkv');
const remote = require('./remote');
const fs = require('fs');
const { isHdr, listTracks, listAudio, readLines } = require('./subtitles');
module.exports = {
  library: (p) => loadLibrary({ location: p.location }),
  music: (p) => loadMusic({ location: p.location }),
  cover: (p) => readCover(p.urls),
  lyrics: async (p) => ({ lines: await readLyrics(p.url) }),
  lyricsOnline: (p) => findLyrics(p),
  artwork: (p) => loadArtwork(p.items),
  artworkSearch: async (p) => ({ found: await searchArtwork(p.title, p.kind) }),
  subtitleTracks: async (p) => ({ tracks: await listTracks(p.url), audio: await listAudio(p.url), hdr: await isHdr(p.url) }),
  subtitles: async (p) => ({ lines: await readLines(p.url, p.track, p.from, p.to) }),
  // The date of this file is when the Developer Mode session was started. Its content is a secret and is not read.
  devMode: async () => { try { return { startedAt: fs.statSync(process.env.DEVMODE_FILE || '/var/luna/preferences/devmode_enabled').mtimeMs }; } catch (e) { return { startedAt: 0 }; } },
  speed: (p) => measure(p.url, p.size, p.ms),
  remoteOn: (p) => remote.turnOn(p),
  remoteOff: () => remote.turnOff(),
  remoteNext: () => remote.next(),
  remoteTell: (p) => remote.tell(p),
};
