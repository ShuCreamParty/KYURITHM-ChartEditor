// パレットからのドラッグ＆ドロップ

function createDragImage(type) {
  const c = document.createElement('canvas');
  c.width = 60; c.height = 16;
  const cx = c.getContext('2d');
  if (type === 'tap') { cx.fillStyle = NOTE_COLORS.tap; cx.fillRect(0, 2, 60, 12); }
  else if (type === 'hold') { cx.fillStyle = NOTE_COLORS.hold; cx.fillRect(0, 4, 60, 7); }
  else if (type === 'slide') { cx.fillStyle = NOTE_COLORS.slide; cx.fillRect(0, 2, 60, 12); }
  else if (type === 'mid') { cx.fillStyle = NOTE_COLORS.slideMid; cx.fillRect(0, 6, 60, 4); }
  else if (type === 'mid_nojudge') { cx.strokeStyle = NOTE_COLORS.slideMidNoJudge; cx.lineWidth = 2; cx.setLineDash([6, 4]); cx.beginPath(); cx.moveTo(0, 8); cx.lineTo(60, 8); cx.stroke(); }
  else if (type === 'bpm') { cx.fillStyle = '#f97316'; cx.fillRect(0, 6, 60, 4); }
  else if (type === 'signature') { cx.fillStyle = SIGNATURE_LINE_COLOR; cx.fillRect(0, 6, 60, 4); }
  return c;
}

function onPaletteDragStart(e, type) {
  selectTool(type);
  e.dataTransfer.setData('text/plain', type);
  const dragImgCanvas = createDragImage(type);
  document.body.appendChild(dragImgCanvas);
  dragImgCanvas.style.position = 'absolute';
  dragImgCanvas.style.top = '-1000px';
  e.dataTransfer.setDragImage(dragImgCanvas, 30, 8);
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
