// SPDX-License-Identifier: LGPL-2.1-or-later
// The scheduled sleep sound, as the firmware reports it. Pure functions (no DOM), unit-tested in test/sched.test.js.
//   sched on=1 clock=ok tz=CST-8 now=2026-12-07 22:31 active=1 owner=1 next=2026-12-08 22:30
//   sched seg 1 on=1 days=1111100 start=22:30 end=06:30 src=noise:brown vol=keep      (five of these; days = Mon..Sun, 1 = ticked)
//   sched ex 2026-12-02 00:00 2026-12-06 23:59                                         (0..10: first and last moment, both included)
export const SEGS = 5, EXS = 10;
const MIN_RUN = 5;

// -> { on, clock, tz, now, active, owner, next, segs: [{ on, days: [7 bool], start, end, src, vol }], ex: [{ from, to }] } | null
export function parseSched(lines) {
  let h = null; const segs = [], ex = [];
  for (const l of lines || []) {
    let m;
    if (!h && (m = /^sched on=(\d) clock=(\w+) tz=(\S*) now=(\d{4}-\d\d-\d\d \d\d:\d\d|-) active=(\d+) owner=(\d) next=(\d{4}-\d\d-\d\d \d\d:\d\d|-)\s*$/.exec(l)))
      h = { on: m[1] === "1", clock: m[2] === "ok", tz: m[3], now: m[4] === "-" ? "" : m[4], active: +m[5], owner: m[6] === "1", next: m[7] === "-" ? "" : m[7] };
    else if ((m = /^sched seg (\d+) on=(\d) days=([01]{7}) start=(\d\d:\d\d) end=(\d\d:\d\d) src=(\S+) vol=(\d+|keep)\s*$/.exec(l)))
      segs[+m[1] - 1] = { on: m[2] === "1", days: [...m[3]].map(c => c === "1"), start: m[4], end: m[5], src: m[6], vol: m[7] === "keep" ? -1 : +m[7] };
    else if ((m = /^sched ex (\d{4}-\d\d-\d\d \d\d:\d\d) (\d{4}-\d\d-\d\d \d\d:\d\d)\s*$/.exec(l))) ex.push({ from: m[1], to: m[2] });
  }
  if (!h || segs.length !== SEGS || segs.some(s => !s)) return null;
  return { ...h, segs, ex };
}

// "0001", "1:5", "6", "06:00" -> "HH:MM" (24-hour), or "" when it is not a time
export function normTime(s) {
  const m = /^\s*(\d{1,2})(?::?(\d{1,2}))?\s*$/.exec(String(s)) || /^\s*(\d{2})(\d{2})\s*$/.exec(String(s));
  if (!m) return "";
  const h = +m[1], mi = m[2] === undefined ? 0 : +m[2];
  return h > 23 || mi > 59 ? "" : String(h).padStart(2, "0") + ":" + String(mi).padStart(2, "0");
}
const hm = s => { const m = /^(\d\d):(\d\d)$/.exec(s); return m ? +m[1] * 60 + +m[2] : -1; };
// length of a segment in minutes (an end before the start runs into the next morning); 0 when they are equal or not times
export function segLen(start, end) { const a = hm(start), b = hm(end); if (a < 0 || b < 0 || a === b) return 0; return b > a ? b - a : b + 1440 - a; }
// why a segment cannot be saved: "" | "days" | "length"
export function segProblem(s) { if (!s.days.some(Boolean)) return "days"; if (segLen(s.start, s.end) < MIN_RUN) return "length"; return ""; }
// the command that saves a segment
export function setCmd(i, s) { return `sched set ${i + 1} ${s.days.map(d => (d ? "1" : "0")).join("")} ${s.start} ${s.end} ${s.src} ${s.vol < 0 ? "keep" : s.vol} ${s.on ? "on" : "off"}`; }
// an unused slot (nothing ticked, 00:00 - 00:00)
export const segEmpty = s => !s.days.some(Boolean) && s.start === s.end;

// "2026-12-02 00:00" + "2026-12-06 23:59" -> { text: "12/2 ~ 12/6", whole: true }; with times when the range is not whole days: "12/2 18:00 ~ 12/3 09:00"
export function exText(r) {
  const d = s => { const m = /^\d{4}-(\d\d)-(\d\d)/.exec(s); return +m[1] + "/" + +m[2]; };
  const whole = r.from.endsWith("00:00") && r.to.endsWith("23:59");
  const one = r.from.slice(0, 10) === r.to.slice(0, 10);
  if (whole) return { text: one ? d(r.from) : d(r.from) + " ~ " + d(r.to), whole };
  return { text: d(r.from) + " " + r.from.slice(11) + " ~ " + d(r.to) + " " + r.to.slice(11), whole };
}
// the command that adds a range from the form's four values (empty "to" date = the same day as "from")
export function exAddCmd(d1, t1, d2, t2) { return `sched ex add ${d1} ${t1 || "00:00"} ${d2 || d1} ${t2 || "23:59"}`; }
export const exDelCmd = r => `sched ex del ${r.from.slice(0, 10)} ${r.from.slice(11)}`;
// the weekday (0 = Monday) of a "YYYY-MM-DD HH:MM" text
export function weekdayOf(s) { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s); if (!m) return -1; return (new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay() + 6) % 7; }
// how the ticked days read in a summary: { k: "none" } | { k: "every" } | { k: "range", a, b } (three or more days in a row, 0 = Monday)
// | { k: "list", d: [day, ...] }
export function daysKind(days) {
  const d = days.map((x, i) => (x ? i : -1)).filter(i => i >= 0);
  if (!d.length) return { k: "none" };
  if (d.length === 7) return { k: "every" };
  if (d.length >= 3 && d[d.length - 1] - d[0] === d.length - 1) return { k: "range", a: d[0], b: d[d.length - 1] };
  return { k: "list", d };
}
