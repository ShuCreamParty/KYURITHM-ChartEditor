// パレットからのドラッグ＆ドロップと、ノーツを左サイドバーへ捨てる操作

// ===== パレットからのドラッグ =====
// ドラッグ中にカーソルに付ける、置かれるノーツの見た目。譜面上と同じ太さで幅 4 レーン分
const PALETTE_DRAG_STYLE = {
  tap: { color: NOTE_COLORS.tap, shape: 'note' },
  hold: { color: NOTE_COLORS.hold, shape: 'hold' },
  slide: { color: NOTE_COLORS.slide, shape: 'note' },
  mid: { color: NOTE_COLORS.slideMid, shape: 'line' },
  mid_nojudge: { color: NOTE_COLORS.slideMidNoJudge, shape: 'dash' },
  bpm: { color: '#f97316', shape: 'line' },
  signature: { color: SIGNATURE_LINE_COLOR, shape: 'line' },
};
const PALETTE_DRAG_LANES = 4; // drop で置く width と合わせる

// 画面に表示されている 1 レーンの幅(px)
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

// ===== パレットの絵 =====
// 置いたときの見た目が分かるよう、譜面と同じ色と形で描く
const PALETTE_ICON = { width: 44, height: 24, scale: 3 };

function drawPaletteIcon(type) {
  const { width: W, height: H, scale } = PALETTE_ICON;
  const c = document.createElement('canvas');
  c.className = 'palette-icon';
  c.width = W * scale; c.height = H * scale;
  const cx = c.getContext('2d');
  cx.scale(scale, scale);

  const body = (x, y, w, h, color) => {
    const r = h * NOTE_STYLE.cornerRadius, border = h * NOTE_STYLE.outlineWidth;
    const outline = cx.createLinearGradient(0, y, 0, y + h);
    outline.addColorStop(0, '#ffffff'); outline.addColorStop(1, '#000000');
    cx.fillStyle = outline; cx.beginPath(); cx.roundRect(x, y, w, h, r); cx.fill();
    cx.fillStyle = color; cx.beginPath(); cx.roundRect(x + border, y + border, w - border * 2, h - border * 2, Math.max(0, r - border)); cx.fill();
  };
  // 下の左端 x0 から上の左端 x1 へ伸びる帯
  const band = (x0, x1, w, bottom, top) => {
    cx.fillStyle = NOTE_COLORS.slideBody;
    cx.beginPath(); cx.moveTo(x0, bottom); cx.lineTo(x1, top); cx.lineTo(x1 + w, top); cx.lineTo(x0 + w, bottom); cx.fill();
  };
  const dashed = (x0, x1, color, dash, lineWidth) => {
    cx.strokeStyle = color; cx.lineWidth = lineWidth; cx.setLineDash(dash);
    cx.beginPath(); cx.moveTo(x0, H / 2); cx.lineTo(x1, H / 2); cx.stroke();
  };

  if (type === 'tap') {
    body(6, 7.5, 32, 9, NOTE_COLORS.tap);
  } else if (type === 'hold') {
    body(6, 9, 32, 6, NOTE_COLORS.hold);
  } else if (type === 'slide') {
    band(4, 20, 20, 18, 6);
    body(4, 15.5, 20, 5.5, NOTE_COLORS.slide);
    body(20, 3, 20, 5.5, NOTE_COLORS.slide);
  } else if (type === 'mid') {
    band(8, 13, 23, H, 0);
    cx.fillStyle = NOTE_COLORS.slideMid; cx.fillRect(10.5, 10.75, 23, 2.5);
  } else if (type === 'mid_nojudge') {
    band(8, 13, 23, H, 0);
    dashed(10.5, 33.5, NOTE_COLORS.slideMidNoJudge, [4.5, 3], 1.8);
  } else {
    dashed(0, W, PALETTE_DRAG_STYLE[type].color, type === 'bpm' ? [7, 4] : [2, 3], 2.2);
  }
  return c;
}

Object.keys(PALETTE_DRAG_STYLE).forEach(type => {
  document.querySelector(`.palette-btn.btn-${type}`).prepend(drawPaletteIcon(type));
});

function onPaletteDragStart(e, type) {
  selectTool(type);
  e.dataTransfer.setData('text/plain', type);
  const image = createDragImage(type);
  const dragImgCanvas = image.canvas;
  document.body.appendChild(dragImgCanvas);
  dragImgCanvas.style.position = 'absolute';
  dragImgCanvas.style.top = '-1000px';
  // カーソルを左端のレーンの真ん中に合わせ、置いたときカーソルのレーンが左端になるようにする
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
        if (type === 'mid_nojudge') newMid.noJudge = true; // 判定・音・ノーツ数なしの中間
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
let dragGhost = null; // キャンバスの外でカーソルに付けるノーツの見た目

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

// ドラッグ中のノーツの見た目。複数運んでいるときは数を添える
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

// ドラッグ中のノーツを消す。ドラッグ開始時に記録済みなので、ここでは取り消しの記録を足さない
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

// キャンバスの外へドラッグしたら、ノーツの見た目をカーソルに付けて運ぶ
// 左サイドバーの上では捨てる場所として光らせる
window.addEventListener('mousemove', (e) => {
  if (!dragTarget || isPlaying) {
    if (dragGhost || trashArea.classList.contains('trash-hover')) endTrashDrag();
    return;
  }
  setTrashHover(isOverTrash(e));
  if (isOverCanvas(e)) {
    removeDragGhost(); // キャンバスの上ではノーツそのものが動く
    return;
  }
  if (!dragGhost) {
    dragGhost = createDragGhost();
    draw(); // 元の位置のノーツを薄くする
  }
  dragGhost.style.left = `${e.clientX - Number(dragGhost.dataset.hotX)}px`;
  dragGhost.style.top = `${e.clientY - Number(dragGhost.dataset.hotY)}px`;
});
