// パレットからのドラッグ＆ドロップ

// ドラッグ中に指先に出す小さな札。パレットのボタンと同じ見た目（暗い板・左端にツールの色・名前）に、ノーツの形を添える
const PALETTE_DRAG_STYLE = {
  tap: { label: 'TAP', bar: 'rgb(230, 38, 51)', note: NOTE_COLORS.tap, shape: 'note' },
  hold: { label: 'HOLD', bar: 'rgb(255, 251, 0)', note: NOTE_COLORS.hold, shape: 'hold' },
  slide: { label: 'SLIDE', bar: 'rgb(0, 255, 255)', note: NOTE_COLORS.slide, shape: 'note' },
  mid: { label: 'MID', bar: '#e6edf3', note: NOTE_COLORS.slideMid, shape: 'line' },
  mid_nojudge: { label: 'MID(判定なし)', bar: '#e879f9', note: NOTE_COLORS.slideMidNoJudge, shape: 'dash' },
  bpm: { label: 'BPM線', bar: '#f97316', note: '#f97316', shape: 'line' },
  signature: { label: '拍子線', bar: SIGNATURE_LINE_COLOR, note: SIGNATURE_LINE_COLOR, shape: 'line' },
};

function createDragImage(type) {
  const style = PALETTE_DRAG_STYLE[type] || PALETTE_DRAG_STYLE.tap;
  const W = 150, H = 30, dpr = window.devicePixelRatio || 1;
  const c = document.createElement('canvas');
  c.width = W * dpr; c.height = H * dpr;
  c.style.width = `${W}px`; c.style.height = `${H}px`;
  const cx = c.getContext('2d');
  cx.scale(dpr, dpr);

  // 板（--bg-elevated と --accent-border）
  cx.fillStyle = '#181f2c';
  cx.strokeStyle = 'rgba(59, 130, 246, 0.6)';
  cx.lineWidth = 1;
  cx.beginPath(); cx.roundRect(0.5, 0.5, W - 1, H - 1, 6); cx.fill(); cx.stroke();
  // 左端のツールの色
  cx.save();
  cx.beginPath(); cx.roundRect(0.5, 0.5, W - 1, H - 1, 6); cx.clip();
  cx.fillStyle = style.bar;
  if (style.shape === 'dash') { for (let y = 0; y < H; y += 6) cx.fillRect(0, y, 4, 3); }
  else cx.fillRect(0, 0, 4, H);
  cx.restore();
  // 名前
  cx.fillStyle = '#e6edf3';
  cx.font = '600 11px "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif';
  cx.textBaseline = 'middle';
  cx.fillText(style.label, 12, H / 2 + 1);
  // ノーツの形（譜面と同じく、角を丸めて上が白・下が黒の縁）
  const nx = W - 50, nw = 40, mid = H / 2;
  if (style.shape === 'note' || style.shape === 'hold') {
    const h = style.shape === 'hold' ? NOTE_STYLE.thickness * NOTE_STYLE.holdRatio : NOTE_STYLE.thickness;
    const y = mid - h / 2;
    const r = h * NOTE_STYLE.cornerRadius, border = h * NOTE_STYLE.outlineWidth;
    const outline = cx.createLinearGradient(0, y, 0, y + h);
    outline.addColorStop(0, '#ffffff'); outline.addColorStop(1, '#000000');
    cx.fillStyle = outline; cx.beginPath(); cx.roundRect(nx, y, nw, h, r); cx.fill();
    cx.fillStyle = style.note; cx.beginPath(); cx.roundRect(nx + border, y + border, nw - border * 2, h - border * 2, Math.max(0, r - border)); cx.fill();
  } else if (style.shape === 'dash') {
    cx.strokeStyle = style.note; cx.lineWidth = 2; cx.setLineDash([6, 4]);
    cx.beginPath(); cx.moveTo(nx, mid); cx.lineTo(nx + nw, mid); cx.stroke();
  } else {
    cx.fillStyle = style.note; cx.fillRect(nx, mid - 2, nw, 4);
  }
  return c;
}

function onPaletteDragStart(e, type) {
  selectTool(type);
  e.dataTransfer.setData('text/plain', type);
  const dragImgCanvas = createDragImage(type);
  document.body.appendChild(dragImgCanvas);
  dragImgCanvas.style.position = 'absolute';
  dragImgCanvas.style.top = '-1000px';
  e.dataTransfer.setDragImage(dragImgCanvas, 20, 15);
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
