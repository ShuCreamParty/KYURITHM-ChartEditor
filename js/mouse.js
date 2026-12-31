// マウスとキーボードでの編集

const DRAG_START_DISTANCE = 3; // これより動くまではクリックとして扱う(px)

let lastPointer = null; // 最後のマウス位置 { clientX, clientY }。スクロール中もここで計算し直す

// 押したノーツに合わせて選択を変える。戻り値は、動かさずに離したときに絞り込む選択（なければ null）
function selectByHit(hit, additive) {
  const wholeOf = note => note.type === 'slide'
    ? getTreeNotes(getRootNote(note)).map(n => ({ note: n, mode: 'all' }))
    : [{ note, mode: 'part', part: 'body' }];
  const current = selectedInfoList.find(s => s.note === hit.note);

  if (additive) {
    if (hit.note.type === 'slide') {
      const tree = wholeOf(hit.note);
      const inTree = s => tree.some(t => t.note === s.note);
      selectedInfoList = selectedInfoList.some(inTree)
        ? selectedInfoList.filter(s => !inTree(s))
        : [...selectedInfoList, ...tree];
    } else if (current) {
      selectedInfoList = selectedInfoList.filter(s => s !== current);
    } else {
      selectedInfoList = [...selectedInfoList, ...wholeOf(hit.note)];
    }
    normalizeSelections();
    return null;
  }

  // 選択中のノーツを押したら、選択を保ったまままとめて動かす
  if (current && selectedInfoList.length > 1 && (hit.note.type !== 'slide' || current.mode === 'all')) return wholeOf(hit.note);

  selectedInfoList = (hit.mode === 'all' || (current && current.mode === 'all'))
    ? wholeOf(hit.note)
    : [{ note: hit.note, mode: 'part', part: hit.part, midId: hit.midId }];
  return null;
}

// ===== マウス =====
// クリックで選択・ドラッグ開始。ツールを選んでいれば置く。空いた所では範囲選択
canvas.addEventListener('mousedown', (e) => {
  if (isPlaying || e.button !== 0) return;
  document.activeElement.blur(); // 入力中の BPM などを先に確定し、取り消しの順番を守る

  const { lane, tick, mouseX, mouseY } = getGridPos(e);
  const additive = e.ctrlKey || e.metaKey;
  lastPointer = { clientX: e.clientX, clientY: e.clientY };

  const loopPart = hitLoop(mouseX, mouseY);
  if (loopPart) {
    startLoopDrag(loopPart, lastPointer, mouseY);
    startEdgeScroll();
    return;
  }

  const hit = hitTest(mouseX, mouseY);

  if (hit) {
    const collapseTo = selectByHit(hit, additive);
    saveState();
    dragTarget = {
      primaryHit: hit,
      handle: hit.handle,
      startLane: lane,
      startTick: tick,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      collapseTo,
      items: createEditItems()
    };
    startEdgeScroll();
  } else if (currentTool) {
    const placed = placeNote(currentTool, lane, tick);
    if (placed && placed.type === 'slide') startSlideDrag(placed, lane);
  } else {
    if (!additive) selectedInfoList = [];
    selectionBox = { active: true, startX: mouseX, startWorldY: scrollY - mouseY, currentX: mouseX, currentY: mouseY, moved: false };
    startEdgeScroll();
  }
  draw();
});

// 置いたスライドの終点を、押したまま動かして決める。動かさずに離せば 1 マスの長さのまま
function startSlideDrag(note, lane) {
  const placedSelection = selectedInfoList;
  selectedInfoList = [{ note, mode: 'part', part: 'end' }];
  dragTarget = {
    primaryHit: { note, part: 'end' },
    handle: 'move',
    startLane: lane,
    startTick: note.endTick, // 終点がマウスの位置に来るようにする
    startX: lastPointer.clientX,
    startY: lastPointer.clientY,
    moved: false,
    collapseTo: placedSelection,
    isPlacing: true,
    items: createEditItems()
  };
  startEdgeScroll();
}

window.addEventListener('mousemove', (e) => {
  if (!dragTarget && !selectionBox.active && !loopDrag) return;
  lastPointer = { clientX: e.clientX, clientY: e.clientY };
  updatePointerDrag();
});

// ドラッグ中の移動・幅の変更・範囲選択を、いまのマウス位置とスクロールで計算し直す
function updatePointerDrag() {
  if (!lastPointer || isPlaying) return;

  if (loopDrag) {
    if (!loopDrag.moved && Math.hypot(lastPointer.clientX - loopDrag.startX, lastPointer.clientY - loopDrag.startY) < DRAG_START_DISTANCE) return;
    loopDrag.moved = true;
    updateLoopDrag(clampNumber(getGridPos(lastPointer).mouseY, HEADER_HEIGHT, viewHeight));
    return;
  }

  if (selectionBox.active) {
    const { mouseX, mouseY } = getGridPos(lastPointer);
    selectionBox.moved = true;
    selectionBox.currentX = clampNumber(mouseX, 0, viewWidth);
    selectionBox.currentY = clampNumber(mouseY, HEADER_HEIGHT, viewHeight);
    draw();
    return;
  }

  if (!dragTarget) return;
  if (!dragTarget.moved) {
    const distance = Math.hypot(lastPointer.clientX - dragTarget.startX, lastPointer.clientY - dragTarget.startY);
    if (distance < DRAG_START_DISTANCE) return;
    dragTarget.moved = true;
  }
  if (!isOverCanvas(lastPointer)) return; // キャンバスの外では palette.js が捨てる操作を受け持つ

  const { lane, tick } = getGridPos(lastPointer);
  const deltaLane = lane - dragTarget.startLane;
  if (dragTarget.handle === 'move') applyMove(dragTarget.items, deltaLane, tick - dragTarget.startTick);
  else applyResize(dragTarget.items, dragTarget.handle, deltaLane);
  draw();
}

// ===== 端での自動スクロール =====
// ドラッグや範囲選択で上下の端に近づいている間、マウスを止めていてもスクロールする
const EDGE_SCROLL_ZONE = 28;
const EDGE_SCROLL_MAX = 16;
let edgeScrollId = null;

function getEdgeScrollSpeed() {
  const y = lastPointer.clientY - canvas.getBoundingClientRect().top;
  const up = HEADER_HEIGHT + EDGE_SCROLL_ZONE - y;
  const down = y - (viewHeight - EDGE_SCROLL_ZONE);
  const depth = Math.max(up, down);
  if (depth <= 0) return 0;
  return Math.ceil(Math.min(1, depth / EDGE_SCROLL_ZONE) * EDGE_SCROLL_MAX) * (up > 0 ? 1 : -1);
}

function startEdgeScroll() {
  cancelAnimationFrame(edgeScrollId);
  edgeScrollId = requestAnimationFrame(stepEdgeScroll);
}

function stepEdgeScroll() {
  if (!dragTarget && !selectionBox.active && !loopDrag) return;
  const dragging = selectionBox.active || loopDrag || isOverCanvas(lastPointer);
  const moved = loopDrag ? loopDrag.moved : selectionBox.active ? selectionBox.moved : dragTarget.moved; // 端のノーツを押しただけでは動かさない
  const speed = dragging && moved && !isPlaying ? getEdgeScrollSpeed() : 0;
  if (speed !== 0) {
    scrollY = clampScrollY(scrollY + speed);
    updatePointerDrag();
  }
  edgeScrollId = requestAnimationFrame(stepEdgeScroll);
}

// 範囲選択の画面上の四角。始点は譜面の上に固定し、スクロールしても選んだ所からずれないようにする
function getSelectionRect() {
  const startY = scrollY - selectionBox.startWorldY;
  return {
    x: Math.min(selectionBox.startX, selectionBox.currentX),
    y: Math.min(startY, selectionBox.currentY),
    w: Math.abs(selectionBox.currentX - selectionBox.startX),
    h: Math.abs(selectionBox.currentY - startY)
  };
}

function selectNotesInRect(rect) {
  const laneWidth = (viewWidth - LANE_OFFSET_X * 2) / TOTAL_LANES;
  const effHeight = getEffectiveBarHeight();
  const touches = (lane, width, tick, halfHeight) => {
    const x = LANE_OFFSET_X + lane * laneWidth;
    const y = viewHeight - ((tick / BASE_TICKS) * effHeight - scrollY);
    return x <= rect.x + rect.w && x + width * laneWidth >= rect.x && y - halfHeight <= rect.y + rect.h && y + halfHeight >= rect.y;
  };

  const selected = new Set(selectedInfoList.map(s => s.note));
  const add = (note, mode) => {
    if (selected.has(note)) return;
    selected.add(note);
    selectedInfoList.push(mode === 'all' ? { note, mode } : { note, mode, part: 'body' });
  };
  notes.forEach(n => {
    if (n.type === 'slide') {
      const hit = touches(n.startLane, n.startWidth, n.startTick, 6)
        || touches(n.endLane, n.endWidth, n.endTick, 6)
        || (n.intermediates || []).some(m => touches(m.lane, m.width, m.tick, 3));
      if (hit) getTreeNotes(getRootNote(n)).forEach(t => add(t, 'all')); // 分岐だけ残らないよう全体を選ぶ
    } else if (isLineNote(n) ? touches(0, TOTAL_LANES, n.tick, 4) : touches(n.lane, n.width, n.tick, 5)) {
      add(n, 'part');
    }
  });
  normalizeSelections();
}

window.addEventListener('mouseup', (e) => {
  if (loopDrag) {
    loopDrag = null;
    draw(); // 範囲の文字を消す
  }
  // 左サイドバーの上で離したら消す。ドラッグ開始時の記録で 1 回の取り消しで戻る
  if (dragTarget && !dragTarget.isPlacing && !isPlaying && isOverTrash(e)) {
    trashDraggedNotes();
    dragTarget = null;
    commitPendingUndo();
    return;
  }
  endTrashDrag();

  if (selectionBox.active) {
    selectionBox.active = false;
    selectNotesInRect(getSelectionRect());
    draw();
  }

  if (dragTarget) {
    if (dragTarget.moved && dragTarget.handle !== 'move') {
      rememberResizedWidth(selectedInfoList.find(s => s.note === dragTarget.primaryHit.note));
    } else if (!dragTarget.moved && dragTarget.collapseTo) {
      selectedInfoList = dragTarget.collapseTo; // まとめて選んだ中の 1 個をクリックしたら、それだけにする
      draw();
    }
  }

  notes.forEach(n => {
    if (n.type === 'slide' && n.intermediates) {
      n.intermediates.sort((a, b) => a.tick - b.tick);
    }
  });

  const hadDrag = !!dragTarget;
  dragTarget = null;
  commitPendingUndo();
  if (hadDrag) draw(); // 位置の文字を消す
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (isPlaying) return;
  closeLineEditor(true);
  hideContextMenu();
  if (e.ctrlKey) {
    changeZoom(e.deltaY * -0.001);
  } else {
    scrollY = clampScrollY(scrollY - e.deltaY);
    draw();
  }
  if (dragTarget || selectionBox.active || loopDrag) updatePointerDrag();
}, { passive: false });

// ===== キーボード =====
window.addEventListener('keydown', (e) => {
  // 入力欄・モーダル・プレビューなどの最中は止める。判定は shortcuts.js の isEditorKeyBlocked
  if (isEditorKeyBlocked()) return;

  if (e.code === 'Space' && e.shiftKey) { // Shift+Space: 再生中でも最初から再生し直す
    e.preventDefault();
    if (isPlaying) stopPlay();
    playFromStart();
    return;
  }

  if (e.code === 'Space') {
    e.preventDefault();
    if (isPlaying) {
      stopPlay();
    } else {
      playFromCurrent();
    }
    return;
  }

  if (isPlaying) return;
  if (dragTarget || selectionBox.active || loopDrag) { // ドラッグの途中で取り消しや削除をすると、つかんでいるノーツがなくなる
    if (e.ctrlKey || e.metaKey) e.preventDefault();
    return;
  }

  if (e.ctrlKey || e.metaKey) {
    if (e.key === 'z' || e.key === 'Z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (e.key === 'y' || e.key === 'Y') {
      e.preventDefault();
      redo();
    } else if (e.key === '+' || e.key === '=' || e.key === ';') {
      e.preventDefault();
      changeZoom(0.2);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      changeZoom(-0.2);
    } else if (e.key === 'c' || e.key === 'C') {
      e.preventDefault();
      copySelection();
    } else if (e.key === 'x' || e.key === 'X') {
      e.preventDefault();
      cutSelection();
    } else if (e.key === 'v' || e.key === 'V') {
      e.preventDefault();
      pasteNotes();
    } else if (e.key === 'd' || e.key === 'D') {
      e.preventDefault(); // ブラウザのブックマーク登録を出さない
      duplicateToNextBar();
    } else if (e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      selectedInfoList = notes.map(n => ({ note: n, mode: 'all' }));
      draw();
    } else if (e.code === 'KeyS') {
      e.preventDefault(); // ブラウザの「名前を付けて保存」を出さない
      if (e.shiftKey) exportData(); // Ctrl+Shift+S で書き出し
      else saveTempData();
    } else if (e.code === 'KeyO') {
      e.preventDefault(); // 旧ショートカット。一覧には出さず、互換のために残す
      exportData();
    }
  } else if (/^Arrow(Left|Right|Up|Down)$/.test(e.key) && !e.altKey) {
    if (selectedInfoList.length === 0) return;
    e.preventDefault();
    const side = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (e.shiftKey) {
      if (side !== 0) nudgeWidth(side);
    } else {
      nudgeSelection(side, e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0);
    }
  } else if (e.code === 'KeyF' && !e.altKey) {
    e.preventDefault();
    flipSelection(e.shiftKey);
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    if (selectedInfoList.length > 0) {
      deleteSelectedNotes();
      draw();
    }
  }
});
