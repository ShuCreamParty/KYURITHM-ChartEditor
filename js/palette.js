// パレットからのドラッグ＆ドロップ

// ドラッグ中に指先に出す、置かれるノーツの見た目（譜面上と同じ太さ・幅4レーン分。文字や板は付けない）
const PALETTE_DRAG_STYLE = {
  tap: { color: NOTE_COLORS.tap, shape: 'note' },
  hold: { color: NOTE_COLORS.hold, shape: 'hold' },
  slide: { color: NOTE_COLORS.slide, shape: 'note' },
  mid: { color: NOTE_COLORS.slideMid, shape: 'line' },
  mid_nojudge: { color: NOTE_COLORS.slideMidNoJudge, shape: 'dash' },
  bpm: { color: '#f97316', shape: 'line' },
  signature: { color: SIGNATURE_LINE_COLOR, shape: 'line' },
};
const PALETTE_DRAG_LANES = 4; // 置いたときの幅（drop の width と合わせる）

// 譜面の1レーンの幅（px。画面に表示されている大きさ）
function getDisplayedLaneWidth() {
  const rect = canvas.getBoundingClientRect();
  return (rect.width - LANE_OFFSET_X * 2) / TOTAL_LANES;
}

function createDragImage(type) {
  const style = PALETTE_DRAG_STYLE[type] || PALETTE_DRAG_STYLE.tap;
  const laneWidth = getDisplayedLaneWidth();
  const W = Math.max(8, Math.round(laneWidth * PALETTE_DRAG_LANES));
  const noteH = style.shape === 'hold' ? NOTE_STYLE.thickness * NOTE_STYLE.holdRatio : NOTE_STYLE.thickness;
  const H = Math.max(8, Math.ceil(noteH) + 2);
  const dpr = window.devicePixelRatio || 1;
  const c = document.createElement('canvas');
  c.width = W * dpr; c.height = H * dpr;
  c.style.width = `${W}px`; c.style.height = `${H}px`;
  const cx = c.getContext('2d');
  cx.scale(dpr, dpr);

  const mid = H / 2;
  if (style.shape === 'note' || style.shape === 'hold') {
    // 譜面と同じく、角を丸めて上が白・下が黒の縁
    const y = mid - noteH / 2;
    const r = noteH * NOTE_STYLE.cornerRadius, border = noteH * NOTE_STYLE.outlineWidth;
    const outline = cx.createLinearGradient(0, y, 0, y + noteH);
    outline.addColorStop(0, '#ffffff'); outline.addColorStop(1, '#000000');
    cx.fillStyle = outline; cx.beginPath(); cx.roundRect(0, y, W, noteH, r); cx.fill();
    cx.fillStyle = style.color; cx.beginPath(); cx.roundRect(border, y + border, W - border * 2, noteH - border * 2, Math.max(0, r - border)); cx.fill();
  } else if (style.shape === 'dash') {
    cx.strokeStyle = style.color; cx.lineWidth = 2; cx.setLineDash([6, 4]);
    cx.beginPath(); cx.moveTo(0, mid); cx.lineTo(W, mid); cx.stroke();
  } else {
    cx.fillStyle = style.color; cx.fillRect(0, mid - 2, W, 4);
  }
  return { canvas: c, hotX: laneWidth / 2, hotY: mid };
}

function onPaletteDragStart(e, type) {
  selectTool(type);
  e.dataTransfer.setData('text/plain', type);
  const image = createDragImage(type);
  const dragImgCanvas = image.canvas;
  document.body.appendChild(dragImgCanvas);
  dragImgCanvas.style.position = 'absolute';
  dragImgCanvas.style.top = '-1000px';
  // カーソルは左端のレーンの真ん中（置くとカーソルのあるレーンが左端になる）
  e.dataTransfer.setDragImage(dragImgCanvas, image.hotX, image.hotY);
  setTimeout(() => document.body.removeChild(dragImgCanvas), 0);
}

const container = document.getElementById('editor-container');
container.addEventListener('dragover', (e) => e.preventDefault());
container.addEventListener('drop', (e) => {
  e.preventDefault();
  if (isPlaying) return;

  const type = e.dataTransfer.getData('text/plain');
  if (!type) return;

  const { lane, tick } = getGridPos(e);
  const width = 4;
  const split = parseInt(document.getElementById('splitSelect').value);
  const minSpan = (BASE_TICKS / split);

  saveState();

  if (type === 'mid' || type === 'mid_nojudge') {
    const targetSlide = findSlideForMid(lane, tick);
    if (targetSlide) {
      const invalidTicks = [targetSlide.startTick, targetSlide.endTick, ...(targetSlide.intermediates || []).map(m => m.tick)];
      if (!invalidTicks.includes(tick)) {
        if (!targetSlide.intermediates) targetSlide.intermediates = [];
        if (!targetSlide.sectionCurves) targetSlide.sectionCurves = [];

        const currentNodes = [
          { tick: targetSlide.startTick },
          ...targetSlide.intermediates,
          { tick: targetSlide.endTick }
        ].sort((a, b) => a.tick - b.tick);
        const currentSectionCount = currentNodes.length - 1;
        while (targetSlide.sectionCurves.length < currentSectionCount) {
          targetSlide.sectionCurves.push('linear');
        }
        targetSlide.sectionCurves.length = currentSectionCount;

        let insertSectionIdx = 0;
        for (let i = 0; i < currentNodes.length - 1; i++) {
          if (tick > currentNodes[i].tick && tick < currentNodes[i + 1].tick) {
            insertSectionIdx = i;
            break;
          }
        }
        const currentCurve = targetSlide.sectionCurves[insertSectionIdx] || 'linear';
        targetSlide.sectionCurves.splice(insertSectionIdx, 0, currentCurve);

        const newMid = { id: Date.now() + Math.random(), lane, width, tick };
        if (type === 'mid_nojudge') newMid.noJudge = true;//判定・音・ノーツ数なしの中間
        targetSlide.intermediates.push(newMid);
        targetSlide.intermediates.sort((a, b) => a.tick - b.tick);
        selectedInfoList = [{ note: targetSlide, mode: 'part', part: 'mid', midId: newMid.id }];
        draw();
      } else {
        selectedInfoList = [];
      }
    } else {
      selectedInfoList = [];
    }
    return;
  }

  if (type === 'bpm') {
    const newNote = { id: Date.now() + Math.random(), type: 'bpm', tick, bpm: getBpmAtTick(tick) };
    notes.push(newNote);
    invalidateBpmCache();
    selectedInfoList = [{ note: newNote, mode: 'part', part: 'start' }];
    draw();
    return;
  }

  if (type === 'signature') {
    const newNote = createSignatureNote(tick);
    notes.push(newNote);
    selectedInfoList = [{ note: newNote, mode: 'part', part: 'start' }];
    draw();
    return;
  }

  let newNote;
  const clampedL = Math.max(0, Math.min(TOTAL_LANES - width, lane));
  if (type === 'tap' || type === 'hold') {
    newNote = { id: Date.now() + Math.random(), type, lane: clampedL, width, tick };
  } else if (type === 'slide') {
    newNote = {
      id: Date.now() + Math.random(), type: 'slide',
      startLane: clampedL, startWidth: width, startTick: tick,
      endLane: clampedL, endWidth: width, endTick: tick + minSpan,
      intermediates: [], sectionCurves: ['linear']
    };
  }

  if (newNote) {
    notes.push(newNote);
    selectedInfoList = [{ note: newNote, mode: 'part', part: 'start' }];
    draw();
  }
});

// ===== 譜面上のノーツを左サイドバーへドラッグして捨てる =====
const trashArea = document.getElementById('sidebar-left');
let dragGhost = null; // キャンバスの外にいる間、カーソルについてくるノーツの見た目

function isOverTrash(e) {
  const r = trashArea.getBoundingClientRect();
  return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
}

function isOverCanvas(e) {
  const r = canvas.getBoundingClientRect();
  return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
}

function setTrashHover(on) {
  trashArea.classList.toggle('trash-hover', on);
}

// ドラッグしているノーツの見た目（TAP・HOLD・スライド・中間・線）。何個かまとめて運んでいるときは数を添える
function createDragGhost() {
  const hit = dragTarget.primaryHit;
  const note = hit.note;
  let type = note.type;
  if (type === 'slide' && hit.part === 'mid') {
    const mid = (note.intermediates || []).find(m => m.id === hit.midId);
    type = mid && mid.noJudge ? 'mid_nojudge' : 'mid';
  }
  const image = createDragImage(type);
  const ghost = document.createElement('div');
  ghost.className = 'drag-ghost';
  ghost.appendChild(image.canvas);
  const count = dragTarget.items.length;
  if (count > 1) {
    const badge = document.createElement('span');
    badge.className = 'drag-ghost-count';
    badge.textContent = `×${count}`;
    ghost.appendChild(badge);
  }
  ghost.dataset.hotX = image.hotX;
  ghost.dataset.hotY = image.hotY;
  document.body.appendChild(ghost);
  return ghost;
}

function removeDragGhost() {
  if (!dragGhost) return;
  dragGhost.remove();
  dragGhost = null;
  draw(); // 薄くしていた元のノーツを戻す
}

function endTrashDrag() {
  setTrashHover(false);
  removeDragGhost();
}

// ドラッグ中のノーツを消す。ドラッグを始めたとき（mousedown）に記録した状態へ Undo で戻れるので、ここでは記録を足さない
function trashDraggedNotes() {
  endTrashDrag();
  undoBatchDepth++;
  try {
    deleteSelectedNotes();
  } finally {
    undoBatchDepth--;
  }
  queueMicrotask(triggerAutoSave);
  draw();
}

// ノーツをドラッグしてキャンバスの外へ出たら、ノーツの見た目をカーソルにつけて運ぶ
// 左サイドバーの上に来たら「捨てる場所」として光らせる
window.addEventListener('mousemove', (e) => {
  if (!dragTarget || isPlaying) {
    if (dragGhost || trashArea.classList.contains('trash-hover')) endTrashDrag();
    return;
  }
  setTrashHover(isOverTrash(e));
  if (isOverCanvas(e)) {
    removeDragGhost(); // キャンバスの上では、ノーツそのものが動く
    return;
  }
  if (!dragGhost) {
    dragGhost = createDragGhost();
    draw(); // 元の位置のノーツを薄くする
  }
  dragGhost.style.left = `${e.clientX - Number(dragGhost.dataset.hotX)}px`;
  dragGhost.style.top = `${e.clientY - Number(dragGhost.dataset.hotY)}px`;
});
