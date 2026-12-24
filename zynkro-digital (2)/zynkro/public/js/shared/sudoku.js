/* Sudoku generator, solver, technique grader and game model (no DOM). */
(function (root) {
  'use strict';
  const UNITS = [];
  for (let i = 0; i < 9; i++) {
    UNITS.push([...Array(9)].map((_, j) => i * 9 + j));
    UNITS.push([...Array(9)].map((_, j) => j * 9 + i));
    UNITS.push([...Array(9)].map((_, j) => (Math.floor(i / 3) * 3 + Math.floor(j / 3)) * 9 + (i % 3) * 3 + (j % 3)));
  }
  const PEERS = [...Array(81)].map((_, c) => [...new Set(UNITS.filter((u) => u.includes(c)).flat())].filter((x) => x !== c));
  const ALL = 0x3fe;
  const bits = (m) => { let n = 0; while (m) { m &= m - 1; n++; } return n; };
  const digit = (m) => 31 - Math.clz32(m);
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const candidates = (g, c) => { let m = ALL; for (const p of PEERS[c]) m &= ~(1 << g[p]); return m; };

  /* Backtracking search; stops after `limit` solutions. */
  function solve(grid, limit = 2, randomise = false) {
    const g = grid.slice(), found = [];
    for (let c = 0; c < 81; c++) if (g[c] && PEERS[c].some((p) => g[p] === g[c])) return found;
    (function step() {
      let best = -1, bestMask = 0, n = 10;
      for (let c = 0; c < 81; c++) {
        if (g[c]) continue;
        const m = candidates(g, c), k = bits(m);
        if (k < n) { best = c; bestMask = m; n = k; if (k < 2) break; }
      }
      if (best < 0) { found.push(g.slice()); return; }
      const ds = []; for (let d = 1; d <= 9; d++) if (bestMask & (1 << d)) ds.push(d);
      for (const d of randomise ? shuffle(ds) : ds) { g[best] = d; step(); g[best] = 0; if (found.length >= limit) return; }
    })();
    return found;
  }

  /* 1 = naked singles, 2 = hidden singles, 3 = locked candidates / naked pairs, 4 = needs more advanced logic. */
  function grade(puzzle) {
    const g = puzzle.slice();
    const cand = g.map((v, c) => (v ? 0 : candidates(g, c)));
    let level = 1, left = g.filter((v) => !v).length;
    const place = (c, d) => { g[c] = d; cand[c] = 0; left--; for (const p of PEERS[c]) cand[p] &= ~(1 << d); };
    while (left) {
      let c = cand.findIndex((m) => m && bits(m) === 1);
      if (c >= 0) { place(c, digit(cand[c])); continue; }
      let hit = null;
      for (const u of UNITS) {
        for (let d = 1; d <= 9 && !hit; d++) { const at = u.filter((x) => cand[x] & (1 << d)); if (at.length === 1) hit = [at[0], d]; }
        if (hit) break;
      }
      if (hit) { level = Math.max(level, 2); place(hit[0], hit[1]); continue; }
      let changed = false;
      const strip = (cells, mask) => { for (const x of cells) if (cand[x] & mask) { cand[x] &= ~mask; changed = true; } };
      for (const u of UNITS) {
        for (let d = 1; d <= 9; d++) { // locked candidates
          const at = u.filter((x) => cand[x] & (1 << d));
          if (at.length < 2) continue;
          for (const o of UNITS) if (o !== u && at.every((x) => o.includes(x))) strip(o.filter((x) => !at.includes(x)), 1 << d);
        }
        for (const a of u) if (bits(cand[a]) === 2) for (const b of u) if (b > a && cand[b] === cand[a]) strip(u.filter((x) => x !== a && x !== b), cand[a]);
      }
      if (!changed) return 4;
      level = 3;
    }
    return level;
  }

  const LEVELS = {
    easy: { grade: 1, floor: 42 }, medium: { grade: 2, floor: 31 },
    hard: { grade: 3, floor: 22 }, expert: { grade: 4, floor: 17 },
  };
  function generate(difficulty = 'easy') {
    const spec = LEVELS[difficulty];
    if (!spec) throw new Error('Unknown difficulty');
    for (let attempt = 0; attempt < 400; attempt++) {
      const solution = solve(new Array(81).fill(0), 1, true)[0];
      const puzzle = solution.slice();
      let clues = 81;
      for (const c of shuffle([...Array(81).keys()])) {
        if (clues <= spec.floor) break;
        const keep = puzzle[c];
        puzzle[c] = 0;
        // Expert may break technique limits; other levels must stay within theirs.
        if (solve(puzzle, 2).length !== 1 || (spec.grade < 4 && grade(puzzle) > spec.grade)) puzzle[c] = keep;
        else clues--;
      }
      if (grade(puzzle) === spec.grade) return { puzzle, solution, difficulty, clues };
    }
    throw new Error('Could not generate a puzzle, please try again');
  }
  const isSolved = (g) => g.length === 81 && UNITS.every((u) => new Set(u.map((c) => g[c])).size === 9 && u.every((c) => g[c] >= 1 && g[c] <= 9));

  class Game {
    constructor(data, { mode = 'stopwatch', limitSeconds = 600, now = () => Date.now() } = {}) {
      Object.assign(this, data);
      this.now = now; this.mode = mode; this.limit = limitSeconds;
      this.reset();
    }
    reset() { // restart the same puzzle
      this.values = this.puzzle.slice(); this.notes = [...Array(81)].map(() => []);
      this.past = []; this.future = []; this.status = 'ready'; this.banked = 0; this.since = 0;
      this.hints = 0; this.revealed = false;
    }
    elapsed() { const ms = this.banked + (this.status === 'running' ? this.now() - this.since : 0); return Math.floor((this.mode === 'countdown' ? Math.min(ms, this.limit * 1000) : ms) / 1000); }
    remaining() { return Math.max(0, this.limit - this.elapsed()); }
    start() { if (this.status === 'ready' || this.status === 'paused') { this.since = this.now(); this.status = 'running'; } }
    pause() { if (this.status === 'running') { this.banked += this.now() - this.since; this.status = 'paused'; } }
    resetTimer() { this.banked = 0; this.since = this.now(); if (this.status === 'over') this.status = 'paused'; }
    stop(status) { if (this.status === 'running') this.banked += this.now() - this.since; this.status = status; }
    tick() { if (this.status === 'running' && this.mode === 'countdown' && this.now() - this.since + this.banked >= this.limit * 1000) this.stop('over'); return this.status; }
    fixed(c) { return this.puzzle[c] !== 0; }
    canEdit(c) { this.tick(); return this.status === 'running' && !this.fixed(c); }
    change(c, value, notes) {
      this.past.push({ c, value: this.values[c], notes: this.notes[c] }); this.future = [];
      this.values[c] = value; this.notes[c] = notes; this.check();
    }
    enter(c, d, noteMode = false) {
      if (!this.canEdit(c)) return false;
      if (noteMode) {
        if (this.values[c]) return false;
        const n = this.notes[c];
        this.change(c, 0, n.includes(d) ? n.filter((x) => x !== d) : [...n, d].sort());
      } else if (this.values[c] !== d) this.change(c, d, []);
      return true;
    }
    erase(c) { if (!this.canEdit(c) || (!this.values[c] && !this.notes[c].length)) return false; this.change(c, 0, []); return true; }
    swap(from, to) {
      this.tick();
      if (this.status !== 'running' || !from.length) return false;
      const s = from.pop();
      to.push({ c: s.c, value: this.values[s.c], notes: this.notes[s.c] });
      this.values[s.c] = s.value; this.notes[s.c] = s.notes; this.check();
      return true;
    }
    undo() { return this.swap(this.past, this.future); }
    redo() { return this.swap(this.future, this.past); }
    isWrong(c) { return !this.fixed(c) && this.values[c] !== 0 && this.values[c] !== this.solution[c]; }
    counts() { const n = new Array(10).fill(0); for (const v of this.values) if (v) n[v]++; return n.slice(1); }
    hint(c) {
      this.tick();
      if (this.status !== 'running') return -1;
      if (c == null || c < 0 || this.values[c] === this.solution[c]) c = this.values.findIndex((v, i) => v !== this.solution[i]);
      if (c < 0) return -1;
      this.hints++; this.change(c, this.solution[c], []);
      return c;
    }
    reveal() { this.values = this.solution.slice(); this.notes = this.notes.map(() => []); this.revealed = true; this.stop('revealed'); }
    check() { if (this.status === 'running' && isSolved(this.values)) this.stop('won'); }
  }
  const api = { generate, solve, grade, isSolved, Game, PEERS, LEVELS };
  if (typeof module !== 'undefined') module.exports = api; else root.Sudoku = api;
})(typeof self !== 'undefined' ? self : this);
