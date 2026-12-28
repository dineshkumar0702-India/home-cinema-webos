// Everything the app can ask for. Used by the TV service and by the PC preview.
const { loadLibrary, loadMusic } = require('./library');
const { readCover } = require('./music');
const { loadArtwork } = require('./artwork');
const { isHdr, listTracks, listAudio, readLines } = require('./subtitles');
module.exports = {
  library: (p) => loadLibrary({ location: p.location }),
  music: (p) => loadMusic({ location: p.location }),
  cover: (p) => readCover(p.urls),
  artwork: (p) => loadArtwork(p.items),
  subtitleTracks: async (p) => ({ tracks: await listTracks(p.url), audio: await listAudio(p.url), hdr: await isHdr(p.url) }),
  subtitles: async (p) => ({ lines: await readLines(p.url, p.track, p.from, p.to) }),
};
