// SPDX-License-Identifier: LGPL-2.1-or-later
// The music library index of the box (`lib`, `lib find`, `lib ls`; firmware library_svc.c). Pure parsers, unit-tested in test/library.test.js.
//   lib state=ready tracks=1234 folders=56 done=1234 gen=2 skipped=0
//   lib find n=3 shown=3
//   lib t<TAB>idx<TAB>file<TAB>title<TAB>artist<TAB>album<TAB>path
// An older firmware answers `?` (or nothing): the parsers return null / [] and the page hides the library.

// -> { state: "none"|"scanning"|"ready", tracks, folders, done, gen, skipped } | null
export function parseLib(lines) {
  for (const l of lines || []) {
    if (!/^lib state=/.test(l)) continue;
    const o = {};
    for (const m of l.matchAll(/(\w+)=(\S*)/g)) o[m[1]] = m[2];
    return { state: o.state, tracks: +o.tracks || 0, folders: +o.folders || 0, done: +o.done || 0, gen: +o.gen || 0, skipped: +o.skipped || 0 };
  }
  return null;
}

// the track lines of `lib find` / `lib ls` -> [{ idx, file, title, artist, album, path }]
export function parseTracks(lines) {
  const out = [];
  for (const l of lines || []) {
    if (!l.startsWith("lib t\t")) continue;
    const f = l.split("\t");
    if (f.length < 7) continue;
    out.push({ idx: +f[1], file: f[2], title: f[3], artist: f[4], album: f[5], path: f[6] });
  }
  return out;
}

// `lib find n=<all matches> shown=<listed>` -> { n, shown } | null
export function parseFind(lines) {
  for (const l of lines || []) { const m = /^lib find n=(\d+) shown=(\d+)/.exec(l); if (m) return { n: +m[1], shown: +m[2] }; }
  return null;
}

// "title" with the artist and album as the second line of a result: "Artist · Album" (empty parts left out)
export const subLine = t => [t.artist, t.album].filter(Boolean).join(" · ");
