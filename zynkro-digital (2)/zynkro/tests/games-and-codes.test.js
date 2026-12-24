'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../public/js/shared/sudoku');
const C = require('../public/js/shared/code128');
const QR = require('../public/js/shared/qr');

const puzzles = {};
for (const level of ['easy', 'medium', 'hard', 'expert']) {
  test(`sudoku ${level}: valid, unique solution, genuinely graded`, () => {
    for (let i = 0; i < 5; i++) {
      const p = (puzzles[level] = S.generate(level));
      assert.ok(S.isSolved(p.solution));
      const found = S.solve(p.puzzle, 2);
      assert.equal(found.length, 1);
      assert.deepEqual(found[0], p.solution);
      assert.ok(p.puzzle.every((v, c) => !v || v === p.solution[c]));
      assert.equal(S.grade(p.puzzle), S.LEVELS[level].grade);
    }
  });
}

test('sudoku validation rejects rule violations', () => {
  const g = puzzles.easy.solution.slice();
  [g[0], g[1]] = [g[1], g[0]];
  assert.equal(S.isSolved(g), false);
  assert.equal(S.isSolved(new Array(81).fill(0)), false);
});

test('sudoku game: fixed cells, counter, notes, undo/redo, mistakes, hint, completion', () => {
  const p = S.generate('easy');
  const game = new S.Game(p);
  const empty = p.puzzle.indexOf(0), fixed = p.puzzle.findIndex((v) => v);
  assert.equal(game.enter(empty, 1), false, 'not started');
  game.start();
  assert.equal(game.enter(fixed, 1), false, 'fixed numbers cannot change');
  const before = game.counts();
  const wrong = (p.solution[empty] % 9) + 1;
  game.enter(empty, wrong);
  assert.equal(game.counts()[wrong - 1], before[wrong - 1] + 1);
  assert.equal(game.isWrong(empty), true);
  game.enter(empty, p.solution[empty]);
  assert.equal(game.counts()[wrong - 1], before[wrong - 1], 'counter follows a change');
  game.erase(empty);
  assert.equal(game.values[empty], 0);
  game.undo(); assert.equal(game.values[empty], p.solution[empty]);
  game.redo(); assert.equal(game.values[empty], 0);
  game.enter(empty, 3, true); game.enter(empty, 5, true); assert.deepEqual(game.notes[empty], [3, 5]);
  assert.equal(game.hint(empty), empty);
  p.puzzle.forEach((v, c) => { if (!v && game.values[c] !== p.solution[c]) game.enter(c, p.solution[c]); });
  assert.equal(game.status, 'won');
  game.reset();
  assert.deepEqual(game.values, p.puzzle);
});

test('sudoku timer: stopwatch, pause, countdown game over, reset', () => {
  let clock = 0;
  const p = S.generate('easy');
  const watch = new S.Game(p, { now: () => clock });
  watch.start(); clock = 5000; assert.equal(watch.elapsed(), 5);
  watch.pause(); clock = 50000; assert.equal(watch.elapsed(), 5);
  watch.start(); clock = 52000; assert.equal(watch.elapsed(), 7);
  const down = new S.Game(p, { mode: 'countdown', limitSeconds: 60, now: () => clock });
  down.start(); clock += 59000; assert.equal(down.tick(), 'running'); assert.equal(down.remaining(), 1);
  clock += 2000; assert.equal(down.tick(), 'over'); assert.equal(down.remaining(), 0);
  assert.equal(down.enter(p.puzzle.indexOf(0), 1), false);
  down.resetTimer(); assert.equal(down.remaining(), 60); assert.equal(down.status, 'paused');
});

test('Code 128 structure and checksum', () => {
  const w = C.widths('AB');
  assert.equal(w.join(''), '211214' + '111323' + '131123' + w.slice(18, 24).join('') + '2331112');
  assert.equal(w.reduce((a, b) => a + b), 11 * 4 + 13);
  assert.throws(() => C.widths('é'));
});

test('QR sizes grow with content and reject overflow', () => {
  assert.equal(QR.encode('HELLO', 'M').size, 21);
  assert.ok(QR.encode('x'.repeat(300), 'H').size > 80);
  assert.throws(() => QR.encode('x'.repeat(3000), 'H'));
});
