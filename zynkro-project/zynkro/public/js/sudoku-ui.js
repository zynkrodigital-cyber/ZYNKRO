'use strict';
(function () {
  const root = document.getElementById('sudoku');
  if (!root) return;
  const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const button = (text, onclick, cls = 'su-btn') => h('button', { type: 'button', className: cls, textContent: text, onclick });
  let game = null, selected = -1, noteMode = false, showMistakes = true;

  const difficulty = h('select', { ariaLabel: 'Difficulty' }, ...['easy', 'medium', 'hard', 'expert'].map((d) => h('option', { value: d, textContent: d[0].toUpperCase() + d.slice(1) })));
  const mode = h('select', { ariaLabel: 'Timer mode' }, h('option', { value: 'stopwatch', textContent: 'Stopwatch' }), h('option', { value: 'countdown', textContent: 'Countdown' }));
  const minutes = h('input', { type: 'number', min: 1, max: 180, value: 10, ariaLabel: 'Time limit in minutes' });
  const limitLabel = h('label', {}, minutes, ' min');
  const time = h('span', { className: 'su-time', textContent: '00:00', role: 'timer' });
  const playBtn = button('Start', () => { if (!game) return; if (game.status === 'running') game.pause(); else game.start(); draw(); });
  const cells = [...Array(81)].map((_, i) => h('button', { type: 'button', className: 'su-cell', onclick: () => { selected = i; draw(); } }));
  const veil = h('div', { className: 'su-veil' });
  const nums = [...Array(9)].map((_, i) => button('', () => input(i + 1), 'su-num'));
  const noteBtn = button('Notes', () => { noteMode = !noteMode; draw(); });
  const mistakeBtn = button('Show mistakes', () => { showMistakes = !showMistakes; draw(); });
  const undoBtn = button('Undo', () => { game?.undo(); draw(); });
  const redoBtn = button('Redo', () => { game?.redo(); draw(); });
  const status = h('p', { className: 'hint', role: 'status' });

  root.append(
    h('div', { className: 'su-bar' }, difficulty, mode, limitLabel, button('New game', () => newGame())),
    h('div', { className: 'su-bar' }, time, playBtn, button('Reset timer', () => { game?.resetTimer(); draw(); }), button('Restart', () => { game?.reset(); selected = -1; draw(); })),
    h('div', { className: 'su-wrap' }, h('div', { className: 'su-grid' }, ...cells), veil),
    h('div', { className: 'su-nums' }, ...nums),
    h('div', { className: 'su-bar' }, button('Erase', () => { if (game && selected >= 0) { game.erase(selected); draw(); } }), undoBtn, redoBtn, noteBtn, mistakeBtn),
    h('div', { className: 'su-bar' },
      button('Hint', () => { if (!game) return; const c = game.hint(selected); if (c >= 0) selected = c; draw(); }),
      button('Show solution', () => { if (game && confirm('Reveal the solution and end this game?')) { game.reveal(); draw(); } })),
    status,
  );

  function readTimer() {
    const m = Math.min(180, Math.max(1, parseInt(minutes.value, 10) || 10));
    minutes.value = m;
    return { mode: mode.value, limitSeconds: m * 60 };
  }
  function newGame() {
    status.textContent = 'Creating a puzzle…';
    setTimeout(() => {
      try { game = new Sudoku.Game(Sudoku.generate(difficulty.value), readTimer()); selected = -1; status.textContent = `${game.difficulty} puzzle, ${game.clues} given numbers.`; }
      catch (e) { status.textContent = e.message; }
      draw();
    }, 20);
  }
  // Timer settings can be changed until the game has started.
  for (const el of [mode, minutes]) el.addEventListener('change', () => { if (game?.status === 'ready') { const t = readTimer(); game.mode = t.mode; game.limit = t.limitSeconds; } draw(); });

  function input(d) {
    if (!game || selected < 0) { status.textContent = 'Select an empty cell first.'; return; }
    if (game.status !== 'running') { status.textContent = 'Press Start to play.'; return; }
    game.enter(selected, d, noteMode); draw();
  }
  const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  let veilState = null;
  function veilFor() {
    const s = game?.status;
    // Rebuild only when the message changes, so a button is never replaced while it is being clicked.
    const state = game ? `${s}|${game.difficulty}|${game.hints}` : 'empty';
    if (state === veilState) return;
    veilState = state;
    veil.replaceChildren();
    veil.hidden = s === 'running' || s === 'revealed';
    if (veil.hidden) return;
    const add = (title, text, ...btns) => veil.append(h('h3', { textContent: title }), h('p', { textContent: text }), ...btns);
    const fresh = () => button('New game', newGame);
    if (!game) add('Sudoku', 'Choose a difficulty and timer, then create a puzzle.', fresh());
    else if (s === 'ready') add('Ready', `${game.difficulty} puzzle`, button('Start', () => { game.start(); draw(); }));
    else if (s === 'paused') add('Paused', 'The grid is hidden while paused.', button('Resume', () => { game.start(); draw(); }));
    else if (s === 'over') add('Time is up', 'Game over.', button('Restart', () => { game.reset(); draw(); }), fresh());
    else add('Solved!', `${game.difficulty} · ${fmt(game.elapsed())}${game.hints ? ` · ${game.hints} hint(s)` : ''}`, fresh());
  }
  function drawTime() {
    time.textContent = !game ? '00:00' : fmt(game.mode === 'countdown' ? game.remaining() : game.elapsed());
  }
  function draw() {
    limitLabel.hidden = mode.value !== 'countdown';
    const v = selected >= 0 && game ? game.values[selected] : 0;
    cells.forEach((cell, i) => {
      let cls = 'su-cell';
      cell.replaceChildren();
      if (game) {
        const value = game.values[i];
        if (game.fixed(i)) cls += ' fixed';
        if (selected >= 0 && Sudoku.PEERS[selected].includes(i)) cls += ' rel';
        if (v && value === v) cls += ' same';
        if (i === selected) cls += ' sel';
        if (showMistakes && game.isWrong(i)) cls += ' wrong';
        if (value) cell.textContent = value;
        else if (game.notes[i].length) cell.append(h('span', { className: 'su-notes' }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => h('span', { textContent: game.notes[i].includes(n) ? n : '' }))));
      }
      cell.className = cls;
      cell.ariaLabel = `Row ${Math.floor(i / 9) + 1} column ${(i % 9) + 1}: ${game?.values[i] || 'empty'}`;
    });
    const counts = game ? game.counts() : new Array(9).fill(0);
    nums.forEach((b, i) => { b.replaceChildren(String(i + 1), h('small', { textContent: `${counts[i]}/9` })); b.classList.toggle('full', counts[i] >= 9); });
    noteBtn.ariaPressed = noteMode; mistakeBtn.ariaPressed = showMistakes;
    undoBtn.disabled = !game?.past.length; redoBtn.disabled = !game?.future.length;
    playBtn.textContent = game?.status === 'running' ? 'Pause' : game?.status === 'paused' ? 'Resume' : 'Start';
    playBtn.disabled = !game || !['ready', 'running', 'paused'].includes(game.status);
    if (game?.status === 'revealed') status.textContent = 'Solution shown. Start a new game to play again.';
    drawTime(); veilFor();
  }
  setInterval(() => { if (game?.status === 'running') { if (game.tick() === 'over') draw(); else drawTime(); } }, 250);
  document.addEventListener('visibilitychange', () => { if (document.hidden && game?.status === 'running') { game.pause(); draw(); } });
  const sheet = root.closest('dialog');
  sheet.addEventListener('close', () => { game?.pause(); draw(); });
  document.addEventListener('keydown', (e) => {
    if (!sheet.open || !game || e.target.matches('input,select')) return;
    if (/^[1-9]$/.test(e.key)) input(+e.key);
    else if (['Backspace', 'Delete', '0'].includes(e.key) && selected >= 0) { game.erase(selected); draw(); }
    else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const step = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[e.key];
      selected = selected < 0 ? 0 : (selected + step + 81) % 81; draw(); cells[selected].focus();
    }
  });
  draw();
})();
