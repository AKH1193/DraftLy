/* DraftLy: working with table rows and columns the way Word does.
   - Right-click a table: Insert Columns to the Left / Right, Insert Rows Above / Below, Delete, Merge, Split.
   - Point at the left edge of a table between two rows (or the top edge between two columns): a (+) appears;
     click it to add a row (or column) there. On touch screens the (+) buttons sit beside the row and column
     you are in.
   - Click just to the right of a row (outside the table) and press Enter: a new row is added below, as in Word.
   - A small table button at the top-left corner of the table opens the same menu. */
const TableCtl = (() => {
  let layer = null, hoverEl = null, menuBtn = null, touchEls = [];
  let rowEnd = null, rowEndMark = null, ownSel = false, selT = 0;
  const hoverless = () => matchMedia('(hover: none)').matches;
  const scale = () => (ui.view === 'print' ? ui.zoom : 1);
  const inEditor = n => n && editor.contains(n);
  const tables = () => [...editor.querySelectorAll('table')].filter(t => !t.closest('.toc'));

  function ensureLayer() {
    if (!layer || !layer.isConnected) { layer = h('div', { id: 'tblLayer' }); $('#pages').append(layer); }
    return layer;
  }
  // screen point -> layer coordinates (the layer is scaled with the page)
  const pt = (x, y) => { const pr = $('#pages').getBoundingClientRect(), z = scale(); return { x: (x - pr.left) / z, y: (y - pr.top) / z }; };
  // keep a button fully on screen when the table runs to the edge (phones)
  const edgeX = x => { const c = $('#canvas').getBoundingClientRect(); return Math.max(c.left + (hoverless() ? 15 : 11), x); };
  const unscale = el => { const z = scale(); if (z !== 1) el.style.transform = `translate(-50%,-50%) scale(${1 / z})`; return el; };

  /* where rows and columns meet, in screen coordinates */
  function rowLines(t) {
    const G = tableGrid(t), out = [];
    G.rows.forEach((r, i) => { const rr = r.getBoundingClientRect(); out.push({ y: rr.top, ri: i, below: false }); if (i === G.rows.length - 1) out.push({ y: rr.bottom, ri: i, below: true }); });
    return out.map((o, i) => (i > 0 && !o.below ? { y: o.y, ri: o.ri - 1, below: true } : o)); // a line between rows = "below the upper row"
  }
  function colLines(t) {
    const G = tableGrid(t), m = new Map();
    G.start.forEach((st, cell) => {
      const r = cell.getBoundingClientRect();
      const add = (x, k) => { const key = Math.round(x); if (![...m.keys()].some(v => Math.abs(v - key) < 3)) m.set(key, k); };
      add(r.left, st.c); add(r.right, st.c + (cell.colSpan || 1));
    });
    return [...m.entries()].map(([x, k]) => ({ x, k })).sort((a, b) => a.x - b.x);
  }

  /* ----- the (+) insert buttons ----- */
  function plus(kind, t, line, cls) {
    const tr = t.getBoundingClientRect(), z = scale();
    const b = h('button', { class: 'tbl-plus ' + kind + (cls ? ' ' + cls : ''), type: 'button', title: kind === 'row' ? 'Insert a row here' : 'Insert a column here', html: icon('Plus') });
    const guide = h('div', { class: 'tbl-guide ' + kind });
    if (kind === 'row') {
      const p = pt(edgeX(tr.left - 13 * z), line.y);
      Object.assign(b.style, { left: p.x + 'px', top: p.y + 'px' });
      const q = pt(tr.left, line.y);
      Object.assign(guide.style, { left: q.x + 'px', top: (q.y - 1) + 'px', width: (tr.width / z) + 'px' });
    } else {
      const p = pt(line.x, tr.top - 13 * z);
      Object.assign(b.style, { left: p.x + 'px', top: p.y + 'px' });
      const q = pt(line.x, tr.top);
      Object.assign(guide.style, { left: (q.x - 1) + 'px', top: q.y + 'px', height: (tr.height / z) + 'px' });
    }
    unscale(b);
    b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', e => {
      e.preventDefault();
      const anyCell = t.querySelector('td,th');
      mutate(() => {
        if (kind === 'row') tableRC(line.below ? 'rowBelow' : 'rowAbove', t, anyCell, { at: line.ri, count: 1, focusNew: true });
        else tableRC('colLeft', t, anyCell, { at: line.k, count: 1, focusNew: true });
      });
      hideHover(); setTimeout(refresh, 60);
    });
    return [b, guide];
  }
  function hideHover() { if (hoverEl) { hoverEl.forEach(e => e.remove()); hoverEl = null; } }
  let raf = 0, lastMove = null;
  function onMove(e) {
    if (e.pointerType !== 'mouse' || ui.readonly) return;
    lastMove = e;
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; hover(lastMove); });
  }
  function hover(e) {
    if (e.target && e.target.closest && e.target.closest('.tbl-plus')) return;
    const z = scale(), x = e.clientX, y = e.clientY;
    for (const t of tables()) {
      const tr = t.getBoundingClientRect();
      if (x > tr.left - 30 * z && x < tr.left + 3 && y > tr.top - 6 && y < tr.bottom + 6) {
        const l = rowLines(t).find(o => Math.abs(o.y - y) < 7 * Math.max(z, .6));
        if (l) return showHover(plus('row', t, l));
      }
      if (y > tr.top - 30 * z && y < tr.top + 3 && x > tr.left - 6 && x < tr.right + 6) {
        const l = colLines(t).find(o => Math.abs(o.x - x) < 7 * Math.max(z, .6));
        if (l) return showHover(plus('col', t, l));
      }
    }
    hideHover();
  }
  function showHover(els) {
    // keep the same button if it is already there
    if (hoverEl && hoverEl[0].style.left === els[0].style.left && hoverEl[0].style.top === els[0].style.top) return;
    hideHover(); ensureLayer().append(...els); hoverEl = els;
  }

  /* ----- touch: (+) beside the current row and column, and the table button ----- */
  function refresh() {
    touchEls.forEach(e => e.remove()); touchEls = [];
    if (menuBtn) { menuBtn.remove(); menuBtn = null; }
    if (rowEnd) drawRowEnd();
    const cell = curCell();
    if (!cell || !inEditor(cell) || ui.readonly) return;
    const t = cell.closest('table');
    const tr = t.getBoundingClientRect(), z = scale();
    if (!tr.width) return;
    const p = pt(edgeX(tr.left - 13 * z), tr.top - 13 * z);
    menuBtn = h('button', { class: 'tbl-handle', type: 'button', title: 'Table options: insert or delete rows and columns', html: icon('Table') });
    Object.assign(menuBtn.style, { left: p.x + 'px', top: p.y + 'px' });
    unscale(menuBtn);
    menuBtn.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
    menuBtn.addEventListener('mousedown', e => e.preventDefault());
    menuBtn.addEventListener('click', e => { e.preventDefault(); const r = menuBtn.getBoundingClientRect(); openMenu(r.left, r.bottom + 2); });
    ensureLayer().append(menuBtn);
    if (!hoverless()) return;
    const G = tableGrid(t), st = G.start.get(cell);
    if (!st) return;
    const ri = st.r + (cell.rowSpan || 1) - 1, rr = G.rows[ri].getBoundingClientRect();
    const cr = cell.getBoundingClientRect();
    const [rb, rg] = plus('row', t, { y: rr.bottom, ri, below: true }, 'touch');
    const [cb, cg] = plus('col', t, { x: cr.right, k: st.c + (cell.colSpan || 1) }, 'touch');
    touchEls = [rb, rg, cb, cg];
    ensureLayer().append(...touchEls);
  }

  /* ----- right-click menu ----- */
  function openMenu(x, y) {
    const cell = curCell(); if (!cell) return;
    const t = cell.closest('table');
    const many = cellsInSelection(t).length > 1;
    const go = op => () => { tableOp(op); setTimeout(refresh, 60); };
    const items = [
      { label: 'Cut', icon: 'Scissors', fn: () => CMD.cut() }, { label: 'Copy', icon: 'Copy', fn: () => CMD.copy() }, { label: 'Paste', icon: 'ClipboardPaste', fn: () => CMD.paste() },
      { sep: true }, { header: 'Insert' },
      { label: 'Insert Columns to the Left', icon: 'BetweenVerticalStart', fn: go('colLeft') },
      { label: 'Insert Columns to the Right', icon: 'BetweenVerticalEnd', fn: go('colRight') },
      { label: 'Insert Rows Above', icon: 'BetweenHorizontalStart', fn: go('rowAbove') },
      { label: 'Insert Rows Below', icon: 'BetweenHorizontalEnd', fn: go('rowBelow') },
      { sep: true }, { header: 'Delete' },
      { label: 'Delete Rows', icon: 'Trash2', fn: go('delRow') },
      { label: 'Delete Columns', icon: 'Trash2', fn: go('delCol') },
      { label: 'Delete Table', icon: 'Trash2', fn: go('delTable') },
      { sep: true },
      many ? { label: 'Merge Cells', icon: 'TableCellsMerge', fn: go('merge') } : null,
      (cell.colSpan || 1) > 1 ? { label: 'Split Cells', icon: 'Columns3', fn: go('split') } : null,
      { label: 'Select Row', fn: () => selectTablePart('row') },
      { label: 'Select Table', fn: () => selectTablePart('table') },
      { label: 'Table Layout tab…', icon: 'Table', fn: () => { currentTab = 'tlayout'; renderTabs(); renderRibbon(); } }
    ];
    showMenu({ getBoundingClientRect: () => ({ left: x, top: y, bottom: y, right: x, width: 0, height: 0 }) }, items);
  }
  editor.addEventListener('contextmenu', e => {
    const cell = e.target.closest && e.target.closest('td,th');
    if (!cell || !inEditor(cell) || ui.readonly) return;
    e.preventDefault();
    const r = getRange();
    if (!r || !cell.contains(r.startContainer) && !(cellsInSelection(cell.closest('table')).includes(cell) && !r.collapsed)) {
      const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
      const s = getSelection(); s.removeAllRanges();
      if (cr && cell.contains(cr.startContainer)) s.addRange(cr); else { const rr = document.createRange(); rr.selectNodeContents(cell); rr.collapse(true); s.addRange(rr); }
      lastRange = getSelection().getRangeAt(0).cloneRange();
    }
    openMenu(e.clientX, e.clientY);
  });

  /* ----- the end of a row: click right of a row, press Enter for a new row ----- */
  function rowAt(x, y) {
    let best = null, depth = -1;
    for (const t of tables()) {
      const tr = t.getBoundingClientRect();
      if (x <= tr.right || x > tr.right + 120 * scale() || y < tr.top || y > tr.bottom) continue;
      const row = realRows(t).find(r => { const rr = r.getBoundingClientRect(); return y >= rr.top && y <= rr.bottom; });
      if (!row) continue;
      let d = 0, n = t; while ((n = n.parentElement && n.parentElement.closest('table'))) d++;
      if (d > depth) { best = row; depth = d; }
    }
    return best;
  }
  function lastCellOf(row) { const cs = [...row.cells]; return cs[cs.length - 1]; }
  function setRowEnd(row) {
    rowEnd = row;
    ownSel = true;
    if (document.activeElement !== editor) editor.focus({ preventScroll: true });
    caretInCell(lastCellOf(row), true);
    setTimeout(() => { ownSel = false; }, 0);
    editor.classList.add('row-end');
    drawRowEnd();
  }
  function drawRowEnd() {
    if (!rowEnd || !rowEnd.isConnected) return clearRowEnd();
    const t = rowEnd.closest('table'), tr = t.getBoundingClientRect(), rr = rowEnd.getBoundingClientRect(), z = scale();
    if (!rowEndMark) rowEndMark = h('div', { class: 'tbl-rowend' });
    const p = pt(tr.right + 3 * z, rr.top + 3 * z);
    Object.assign(rowEndMark.style, { left: p.x + 'px', top: p.y + 'px', height: Math.max(12, (rr.height / z) - 6) + 'px' });
    ensureLayer().append(rowEndMark);
  }
  function clearRowEnd() {
    rowEnd = null;
    editor.classList.remove('row-end');
    if (rowEndMark) { rowEndMark.remove(); rowEndMark = null; }
  }
  function addRowAtEnd() {
    const row = rowEnd, t = row.closest('table');
    clearRowEnd();
    const G = tableGrid(t), ri = G.rows.indexOf(row);
    if (ri < 0) return;
    mutate(() => tableRC('rowBelow', t, row.cells[0], { at: ri, count: 1, focusNew: true }));
    setTimeout(refresh, 60);
  }
  document.addEventListener('pointerdown', e => {
    if (e.button !== 0 || ui.readonly) return;
    if (e.target.closest && e.target.closest('.tbl-plus,.tbl-handle,.menu')) return;
    const canvas = $('#canvas');
    if (!canvas || !canvas.contains(e.target)) { if (rowEnd) clearRowEnd(); return; }
    const row = rowAt(e.clientX, e.clientY);
    if (row) { e.preventDefault(); setRowEnd(row); return; }
    if (rowEnd) clearRowEnd();
  }, true);
  const atEndOf = (r, el) => { if (!r.collapsed) return false; const t = document.createRange(); t.setStart(r.endContainer, r.endOffset); t.setEnd(el, el.childNodes.length); return !t.toString().length && !t.cloneContents().querySelector('img,table,hr'); };
  document.addEventListener('keydown', e => {
    if (!rowEnd) {
      // → at the very end of the last cell of a row goes to the end-of-row mark, as in Word
      if (e.key === 'ArrowRight' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const r = getRange(), cell = curCell();
        if (r && cell && inEditor(cell) && cell === lastCellOf(cell.parentElement) && atEndOf(r, cell)) { e.preventDefault(); setRowEnd(cell.parentElement); }
      }
      return;
    }
    if (['Shift', 'Control', 'Meta', 'Alt', 'CapsLock'].includes(e.key)) return;
    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); e.stopImmediatePropagation(); addRowAtEnd(); return; }
    if (e.key === 'ArrowRight') {
      e.preventDefault(); e.stopImmediatePropagation();
      const row = rowEnd; clearRowEnd();
      const G = tableGrid(row.closest('table')), nx = G.rows[G.rows.indexOf(row) + 1];
      if (nx && nx.cells[0]) caretInCell(nx.cells[0]);
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); clearRowEnd(); return; }
    clearRowEnd(); // anything else types into the last cell
  }, true);
  // soft keyboards send Enter as beforeinput
  editor.addEventListener('beforeinput', e => { if (rowEnd && (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak')) { e.preventDefault(); addRowAtEnd(); } }, true);
  document.addEventListener('selectionchange', () => {
    if (rowEnd && !ownSel) { const c = curCell(); if (!c || c !== lastCellOf(rowEnd)) clearRowEnd(); }
    clearTimeout(selT); selT = setTimeout(refresh, 80);
  });
  editor.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== editor) { clearRowEnd(); } }, 150));

  document.addEventListener('pointermove', onMove, { passive: true });
  $('#canvas') && $('#canvas').addEventListener('pointerleave', hideHover);

  return { refresh, get rowEnd() { return rowEnd; } };
})();
