// SPDX-License-Identifier: LGPL-2.1-or-later
// The box's framed replies (firmware cmd.c exec()): the page sends "@<id> <command>", the box answers
//   "\x02<id>"       the reply starts
//   ...              its lines
//   "\x03<id> <n>"   the reply ends; n = how many lines it had
// Pure: no DOM, no link (tested in test/frame.test.js). The transport delivers text in arbitrary pieces (BLE notifications of MTU-3 bytes).

export const STX = "\x02", ETX = "\x03";
export const frameCmd = (id, cmd) => `@${id} ${cmd}`;

// A line splitter + frame reader. feed(text) -> events in order:
//   { t: "start", id }, { t: "line", id, text } (id: the reply it belongs to, 0 = outside any reply), { t: "end", id, n }
export function newReader() {
  let buf = "", cur = 0;
  return {
    feed(text) {
      buf += text;
      const ev = [];
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (line[0] === STX) { const id = +line.slice(1); if (id > 0) { cur = id; ev.push({ t: "start", id }); continue; } }
        if (line[0] === ETX) {
          const m = /^\x03(\d+) (\d+)$/.exec(line);
          if (m) { const id = +m[1]; if (cur === id) cur = 0; ev.push({ t: "end", id, n: +m[2] }); continue; }
        }
        ev.push({ t: "line", id: cur, text: line });
      }
      return ev;
    },
    reset() { buf = ""; cur = 0; },
  };
}

// The ids: 1..999999, then from 1 again (the firmware's range)
export function newIds() { let n = 0; return () => (n = n % 999999 + 1); }
