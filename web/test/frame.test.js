// SPDX-License-Identifier: LGPL-2.1-or-later
import test from 'node:test';
import assert from 'node:assert';
import { newReader, newIds, frameCmd } from '../src/js/lib/frame.js';

test('frame: a reply split across notifications', () => {
  const r = newReader(), all = [];
  for (const piece of ['\x027\n{"st":"id', 'le","x":1}\n_play', 'er/\n\x037 2\n']) all.push(...r.feed(piece));
  assert.deepStrictEqual(all, [{ t: 'start', id: 7 }, { t: 'line', id: 7, text: '{"st":"idle","x":1}' }, { t: 'line', id: 7, text: '_player/' }, { t: 'end', id: 7, n: 2 }]);
});

test('frame: a late line of an older reply keeps its own id', () => {
  const r = newReader();
  const ev = r.feed('\x021\nlate\n\x031 1\n\x022\nmine\n\x032 1\n');
  assert.deepStrictEqual(ev.filter(e => e.t === 'line').map(e => [e.id, e.text]), [[1, 'late'], [2, 'mine']]);
});

test('frame: lines outside a reply (console noise) have id 0; reset drops a half line', () => {
  const r = newReader();
  assert.deepStrictEqual(r.feed('hello\n'), [{ t: 'line', id: 0, text: 'hello' }]);
  r.feed('\x025\nhalf'); r.reset();
  assert.deepStrictEqual(r.feed('next\n'), [{ t: 'line', id: 0, text: 'next' }]);
});

test('frame: a line that only looks like a mark is a line', () => {
  const r = newReader();
  const ev = r.feed('\x029\n\x03not a mark\n\x039 1\n');
  assert.deepStrictEqual(ev.map(e => e.t), ['start', 'line', 'end']);
});

test('frame: ids and the command', () => {
  const next = newIds();
  assert.deepStrictEqual([next(), next()], [1, 2]);
  assert.strictEqual(frameCmd(12, 'ls /sdcard'), '@12 ls /sdcard');
});
