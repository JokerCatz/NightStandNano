// SPDX-License-Identifier: LGPL-2.1-or-later
import test from 'node:test';
import assert from 'node:assert';
import { parseSys, healthRows, upParts } from '../src/js/lib/health.js';
import { STRINGS } from '../src/js/core/strings.js';

// a reply as the board gave it (2026-12-03, CX31993 attached)
const LINE = '{"sys":1,"ver":"v0.2.1","up":3725,"reset":"poweron","safe":0,"imem":165879,"imin":100836,"ibig":65536,"pfree":16456044,"ptot":16662608,"app":5116368,"apart":15728640,"nvs":[113,756],"dac":{"name":"CX31993+97220 hifi audio","vid":1739,"pid":5524,"rmin":8000,"rmax":384000,"bits":16,"ch":2},"btmode":"headphones","bt":null,"phone":0,"cast":0}';
const ST = { card: 'ok', cc: 0 }, CARD = { state: 'mounted', size: 252874588160, free: 232650964992, fs: 'exFAT' };
const byKey = rows => Object.fromEntries(rows.map(r => [r.k, r]));

test('health: parse the sys line, junk ignored', () => {
  assert.strictEqual(parseSys(['?', LINE]).dac.rmax, 384000);
  assert.strictEqual(parseSys(['{"st":"idle"}']), null);
  assert.strictEqual(parseSys(['{"sys":1,']), null);
});

test('health: rows from a healthy box, every text exists in three languages', () => {
  const rows = healthRows(parseSys([LINE]), ST, CARD), r = byKey(rows);
  assert.ok(rows.every(x => !x.level), 'nothing flagged');
  assert.deepStrictEqual(r['hl.dac'].v, ['hl.dac.on', { n: 'CX31993+97220 hifi audio', r: '384', b: 16, rmin: '8' }]);
  assert.deepStrictEqual(r['hl.card'].v, ['hl.card.ok', { fs: 'exFAT', f: '232.7', s: '252.9' }]);
  assert.deepStrictEqual(r['hl.app'].v[1], { u: '4.9', t: '15.0', p: 33 });
  for (const x of rows) for (const key of [x.k, x.v[0]]) for (const l of ['en', 'zh-TW', 'zh-CN']) assert.strictEqual(typeof STRINGS[key][l], 'string', key + ' ' + l);
});

test('health: problems are flagged', () => {
  const s = parseSys([LINE]);
  const r = byKey(healthRows({ ...s, dac: null, reset: 'brownout', safe: 1, imin: 12000, nvs: [700, 756] }, { card: 'ok', cc: 2 }, CARD));
  assert.strictEqual(r['hl.out'].level, 'warn');           // no DAC, no headphones, no broadcast
  assert.strictEqual(r['hl.reset'].level, 'warn');
  assert.strictEqual(r['hl.safe'].level, 'bad');
  assert.strictEqual(r['hl.iram'].level, 'bad');
  assert.strictEqual(r['hl.nvs'].level, 'warn');
  assert.strictEqual(r['hl.cc'].level, 'warn');
  assert.strictEqual(byKey(healthRows(s, { card: 'bad' }, null))['hl.card'].level, 'bad');
  // speaker mode: no output warning (the phone is the source, the DAC the output, and that is the phone's business)
  assert.ok(!byKey(healthRows({ ...s, dac: null, btmode: 'speaker' }, ST, CARD))['hl.out']);
  // every reset word of the firmware has a text
  for (const w of ['poweron', 'ext', 'sw', 'panic', 'int_wdt', 'task_wdt', 'wdt', 'deepsleep', 'brownout', 'sdio', 'usb', 'jtag', 'efuse', 'pwr_glitch', 'cpu_lockup', 'unknown'])
    assert.ok(STRINGS['hl.reset.' + w], w);
});

test('health: uptime parts', () => {
  assert.deepStrictEqual(upParts(3725), { d: 0, h: 1, m: 2 });
  assert.deepStrictEqual(upParts(90061), { d: 1, h: 1, m: 1 });
});
