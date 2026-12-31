// 譜面とミニマップの描画

// ===== 譜面 =====
function draw() {
  if (chartChanged) {
    chartChanged = false;
    syncBranchNodes();
    checkErrors();
  }
  ctx.clearRect(0, 0, viewWidth, viewHeight);

  const laneAreaWidth = viewWidth - (LANE_OFFSET_X * 2);
  const laneWidth = laneAreaWidth / TOTAL_LANES;
  const split = parseInt(document.getElementById('splitSelect').value);
  const totalBars = getTotalChartBars();
  const effHeight = getEffectiveBarHeight();

  // レーン。左右の 8 レーンは斜面
  for (let i = 0; i < TOTAL_LANES; i++) {
    const isSide = (i < 8 || i >= 24);
    ctx.fillStyle = isSide ? '#191a1e' : '#0e0f11';
    ctx.fillRect(LANE_OFFSET_X + i * laneWidth, 0, laneWidth, viewHeight);

    ctx.strokeStyle = (i % 4 === 0) ? 'rgba(255,255,255,0.26)' : 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(LANE_OFFSET_X + i * laneWidth, 0);
    ctx.lineTo(LANE_OFFSET_X + i * laneWidth, viewHeight);
    ctx.stroke();
  }

  // 斜面と底面の境目
  ctx.strokeStyle = '#5b6170';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(LANE_OFFSET_X + 8 * laneWidth, 0);
  ctx.lineTo(LANE_OFFSET_X + 8 * laneWidth, viewHeight);
  ctx.moveTo(LANE_OFFSET_X + 24 * laneWidth, 0);
  ctx.lineTo(LANE_OFFSET_X + 24 * laneWidth, viewHeight);
  ctx.stroke();

  // 小節線と分割線。分割線はどの小節も頭から 4/4 の 1 小節÷分割数 の刻みで引く
  // 間隔が狭すぎると塗りつぶしに見えるので、1 本おきに間引く。置く位置は間引いても分割数のまま
  let gridStep = BASE_TICKS / split;
  while ((gridStep / BASE_TICKS) * effHeight < MIN_GRID_LINE_GAP) gridStep *= 2;
  const topTick = ((viewHeight + 10 + scrollY) / effHeight) * BASE_TICKS;
  const bottomTick = ((scrollY - 10) / effHeight) * BASE_TICKS;
  forEachBar(Math.min(totalBars * BASE_TICKS, topTick), (barStart, barNumber, barLength, signature) => {
    if (barStart + barLength < bottomTick) return;
    const beatTicks = BASE_TICKS / signature.denominator;
    for (let tick = barStart; tick < barStart + barLength - 1e-6; tick += gridStep) {
      const y = viewHeight - ((tick / BASE_TICKS) * effHeight - scrollY);
      if (y < -10 || y > viewHeight + 10) continue;

      const isMainBar = (tick === barStart);

      // 拍の頭を見分けられるよう、拍より細かい線だけ薄くする
      const beatPos = (tick - barStart) / beatTicks;
      const isBeat = gridStep >= beatTicks || Math.abs(beatPos - Math.round(beatPos)) < 1e-6;

      ctx.strokeStyle = isMainBar ? 'rgba(255,255,255,0.85)' : isBeat ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.11)';
      ctx.lineWidth = isMainBar ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(LANE_OFFSET_X, y);
      ctx.lineTo(LANE_OFFSET_X + laneAreaWidth, y);
      ctx.stroke();

      if (isMainBar) {
        ctx.fillStyle = '#9ca3af';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${barNumber}`, LANE_OFFSET_X - 6, y + 4);
        ctx.textAlign = 'left';
      }
    }
  });

  // 楽曲の終わりより後を暗くする
  if (audioBuffer) {
    const audioEndTick = timeToTick(Math.max(0, getAudioDuration() - audioOffset));
    const endY = viewHeight - ((audioEndTick / BASE_TICKS) * effHeight - scrollY);

    if (endY >= 0 && endY <= viewHeight) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.fillRect(LANE_OFFSET_X, 0, laneAreaWidth, Math.min(viewHeight, endY));
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.3)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 5]);
      for (let hatchY = 0; hatchY < Math.min(viewHeight, endY); hatchY += 10) {
        ctx.beginPath();
        ctx.moveTo(LANE_OFFSET_X, hatchY);
        ctx.lineTo(LANE_OFFSET_X + laneAreaWidth, hatchY);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (endY >= 0 && endY <= viewHeight) {
      ctx.save();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.moveTo(LANE_OFFSET_X, endY);
      ctx.lineTo(LANE_OFFSET_X + laneAreaWidth, endY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(LANE_OFFSET_X, endY - 4);
      ctx.lineTo(LANE_OFFSET_X + laneAreaWidth, endY - 4);
      ctx.stroke();
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 11px monospace';
      ctx.fillText('END OF AUDIO', LANE_OFFSET_X + 6, endY - 8);
      ctx.restore();
    }
  }

  drawLoopRange(laneAreaWidth, effHeight);

  // BPM 変更線
  notes.filter(n => n.type === 'bpm').forEach(note => {
    const y = viewHeight - ((note.tick / BASE_TICKS) * effHeight - scrollY);
    if (y < -10 || y > viewHeight + 10) return;

    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 4]);
    ctx.beginPath();
    ctx.moveTo(LANE_OFFSET_X, y);
    ctx.lineTo(LANE_OFFSET_X + laneAreaWidth, y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#f97316';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(`BPM: ${note.bpm || parseFloat(document.getElementById('bpmInput').value)}`, LANE_OFFSET_X + 6, y - 4);

    if (selectedInfoList.some(s => s.note === note)) {
      ctx.strokeStyle = FRAME_COLOR;
      ctx.lineWidth = 2;
      ctx.strokeRect(LANE_OFFSET_X, y - 4, laneAreaWidth, 8);
    }
  });

  // 拍子変更線。文字は BPM 線と重ならないよう右端に出す
  notes.filter(n => n.type === 'signature').forEach(note => {
    const y = viewHeight - ((note.tick / BASE_TICKS) * effHeight - scrollY);
    if (y < -10 || y > viewHeight + 10) return;

    ctx.strokeStyle = SIGNATURE_LINE_COLOR;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(LANE_OFFSET_X, y);
    ctx.lineTo(LANE_OFFSET_X + laneAreaWidth, y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = SIGNATURE_LINE_COLOR;
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`拍子: ${note.numerator}/${note.denominator}`, LANE_OFFSET_X + laneAreaWidth - 6, y - 4);
    ctx.textAlign = 'left';

    if (selectedInfoList.some(s => s.note === note)) {
      ctx.strokeStyle = FRAME_COLOR;
      ctx.lineWidth = 2;
      ctx.strokeRect(LANE_OFFSET_X, y - 4, laneAreaWidth, 8);
    }
  });

  const renderOrder = ['slide', 'tap', 'hold'];
  const selectionByNote = new Map(selectedInfoList.map(s => [s.note, s]));
  // 画面に入るものだけ描く。太さと選択枠の分だけ広く取る
  const visibleMargin = (20 / effHeight) * BASE_TICKS;
  const visible = { slide: [], tap: [], hold: [] };
  notes.forEach(n => {
    if (!visible[n.type]) return;
    const from = n.type === 'slide' ? n.startTick : n.tick;
    const to = n.type === 'slide' ? n.endTick : n.tick;
    if (to < bottomTick - visibleMargin || from > topTick + visibleMargin) return;
    if (n.type === 'slide' && to <= from) return;
    visible[n.type].push(n);
  });

  ctx.save();
  renderOrder.forEach(type => {
    visible[type].forEach(note => {
      const selItem = selectionByNote.get(note);
      const isSel = !!selItem;
      // キャンバスの外へ運んでいる間は、元の位置のノーツを薄くする
      ctx.globalAlpha = dragGhost && isSel ? 0.25 : 1;

      if (type === 'tap') {
        const x = LANE_OFFSET_X + note.lane * laneWidth;
        const w = note.width * laneWidth;
        const y = viewHeight - ((note.tick / BASE_TICKS) * effHeight - scrollY);
        const h = NOTE_STYLE.thickness;

        drawNoteBody(x, y - h / 2, w, h, NOTE_COLORS.tap);
        if (isSel) drawHandleUI(x, y - h / 2, w, h);
      }
      else if (type === 'hold') {
        const x = LANE_OFFSET_X + note.lane * laneWidth;
        const w = note.width * laneWidth;
        const y = viewHeight - ((note.tick / BASE_TICKS) * effHeight - scrollY);
        const h = NOTE_STYLE.thickness * NOTE_STYLE.holdRatio;

        drawNoteBody(x, y - h / 2, w, h, NOTE_COLORS.hold);
        if (isSel) drawHandleUI(x, y - h / 2, w, h);
      }
      else if (type === 'slide') {
        const nodes = [
          { lane: note.startLane, width: note.startWidth, tick: note.startTick, noJudge: note.startNoJudge },
          ...(note.intermediates || []),
          { lane: note.endLane, width: note.endWidth, tick: note.endTick, noJudge: note.endNoJudge }
        ].sort((a, b) => a.tick - b.tick);

        const sectionCurves = note.sectionCurves || [];

        ctx.fillStyle = NOTE_COLORS.slideBody;
        ctx.beginPath();

        for (let i = 0; i < nodes.length - 1; i++) {
          const n0 = nodes[i], n1 = nodes[i + 1];
          const x0L = LANE_OFFSET_X + n0.lane * laneWidth;
          const y0 = viewHeight - ((n0.tick / BASE_TICKS) * effHeight - scrollY);
          const x1L = LANE_OFFSET_X + n1.lane * laneWidth;
          const y1 = viewHeight - ((n1.tick / BASE_TICKS) * effHeight - scrollY);
          const curveType = sectionCurves[i] || 'linear';

          if (i === 0) ctx.moveTo(x0L, y0);

          // 制御点の y を中点にすると getSlideStateAtTick と同じ曲がり方になる
          const yMid = (y0 + y1) / 2;
          if (curveType === 'linear') {
            ctx.lineTo(x1L, y1);
          } else if (curveType === 'in_curve') {
            ctx.quadraticCurveTo(x1L, yMid, x1L, y1);
          } else if (curveType === 'out_curve') {
            ctx.quadraticCurveTo(x0L, yMid, x1L, y1);
          }
        }

        for (let i = nodes.length - 2; i >= 0; i--) {
          const n0 = nodes[i], n1 = nodes[i + 1];
          const x0R = LANE_OFFSET_X + (n0.lane + n0.width) * laneWidth;
          const y0 = viewHeight - ((n0.tick / BASE_TICKS) * effHeight - scrollY);
          const x1R = LANE_OFFSET_X + (n1.lane + n1.width) * laneWidth;
          const y1 = viewHeight - ((n1.tick / BASE_TICKS) * effHeight - scrollY);
          const curveType = sectionCurves[i] || 'linear';

          if (i === nodes.length - 2) ctx.lineTo(x1R, y1);

          const yMid = (y0 + y1) / 2;
          if (curveType === 'linear') {
            ctx.lineTo(x0R, y0);
          } else if (curveType === 'in_curve') {
            ctx.quadraticCurveTo(x1R, yMid, x0R, y0);
          } else if (curveType === 'out_curve') {
            ctx.quadraticCurveTo(x0R, yMid, x0R, y0);
          }
        }

        ctx.closePath();
        ctx.fill();

        nodes.forEach((nd, idx) => {
          const nx = LANE_OFFSET_X + nd.lane * laneWidth;
          const nw = nd.width * laneWidth;
          const ny = viewHeight - ((nd.tick / BASE_TICKS) * effHeight - scrollY);
          const isMid = idx > 0 && idx < nodes.length - 1;

          const isBranchConnectEnd =
            (note.parentId && note.parentMidId) &&
            ((note.branchType === 'end' && idx === 0) || (note.branchType === 'start' && idx === nodes.length - 1));

          if (isBranchConnectEnd) return;

          const h = isMid ? NOTE_STYLE.thickness * NOTE_STYLE.slideMidRatio : NOTE_STYLE.thickness;

          if (nd.noJudge) {
            // 判定なしの中間と、なくした始点・終点はゲームでは出ない。編集できるよう破線で描く
            ctx.save();
            ctx.strokeStyle = NOTE_COLORS.slideMidNoJudge;
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            ctx.moveTo(nx, ny);
            ctx.lineTo(nx + nw, ny);
            ctx.stroke();
            ctx.restore();
          } else if (isMid) {
            drawNoteBody(nx, ny - h / 2, nw, h, NOTE_COLORS.slideMid, true);
          } else {
            drawNoteBody(nx, ny - h / 2, nw, h, NOTE_COLORS.slide);
          }

          if (isSel && selItem.mode === 'part') {
            if (idx === 0 && selItem.part === 'start') drawHandleUI(nx, ny - h / 2, nw, h);
            if (idx === nodes.length - 1 && selItem.part === 'end') drawHandleUI(nx, ny - h / 2, nw, h);
            if (isMid && selItem.part === 'mid' && selItem.midId === nd.id) drawHandleUI(nx, ny - h / 2, nw, h);
          }
        });
      }
    });
  });

  // スライド全体を選んだときの枠。分岐を含めた 1 つの枠にする
  ctx.globalAlpha = dragGhost ? 0.25 : 1;
  const framedRoots = new Set();
  selectedInfoList.forEach(s => {
    if (s.mode === 'all' && s.note.type === 'slide') framedRoots.add(s.note.parentId ? getRootNote(s.note) : s.note);
  });
  if (framedRoots.size > 0) {
    const childrenOf = new Map();
    notes.forEach(n => {
      if (!n.parentId) return;
      if (!childrenOf.has(n.parentId)) childrenOf.set(n.parentId, []);
      childrenOf.get(n.parentId).push(n);
    });
    const treeOf = n => [n, ...(childrenOf.get(n.id) || []).flatMap(treeOf)];
    framedRoots.forEach(root => drawAllFrame(treeOf(root)));
  }
  ctx.restore();

  if (redStripePattern) {
    ctx.fillStyle = redStripePattern;
    overlapErrorRects.forEach(r => {
      const y = viewHeight - ((r.tick / BASE_TICKS) * effHeight - scrollY);
      if (y < -10 || y > viewHeight + 10) return;
      ctx.fillRect(LANE_OFFSET_X + r.lane * laneWidth, y - 6, r.width * laneWidth, 12);
    });
  }

  // 判定ライン
  const judgeY = viewHeight - JUDGE_LINE_Y_OFFSET;
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(0, judgeY);
  ctx.lineTo(viewWidth, judgeY);
  ctx.stroke();

  ctx.fillStyle = '#f43f5e';
  ctx.font = 'bold 10px sans-serif';
  ctx.fillText('JUDGE', 8, judgeY - 6);

  // 範囲選択の枠
  if (selectionBox.active) {
    const { x: rx, y: ry, w: rw, h: rh } = getSelectionRect();

    ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(rx, ry, rw, rh);
  }

  drawPointerGuide(laneWidth, laneAreaWidth, effHeight);

  // 上のレーン番号
  ctx.fillStyle = '#17181b';
  ctx.fillRect(0, 0, viewWidth, HEADER_HEIGHT);
  ctx.strokeStyle = '#2c2e33';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, HEADER_HEIGHT);
  ctx.lineTo(viewWidth, HEADER_HEIGHT);
  ctx.stroke();

  ctx.fillStyle = '#9ca3af';
  ctx.font = 'bold 10px monospace';
  ctx.textAlign = 'center';
  for (let i = 0; i < TOTAL_LANES; i++) {
    ctx.fillText(`${i}`, LANE_OFFSET_X + (i + 0.5) * laneWidth, 16);
  }
  ctx.textAlign = 'left';

  drawMinimap();
}

// くり返し再生の範囲。左右の余白に帯、範囲の端に線を出す
// ノーツの見た目はゲームの NoteManager.ApplyNoteStyle と同じ。変えたらゲームも直す
// 角を丸め、内側に縁を付ける。縁は奥側が白、手前側が黒
// plain はスライドの中間ノーツ用で、丸めも縁もない
function drawNoteBody(x, y, w, h, color, plain = false) {
  ctx.save();
  if (plain) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
    return;
  }

  const radius = Math.min(h * NOTE_STYLE.cornerRadius, w / 2);
  const border = Math.min(h * NOTE_STYLE.outlineWidth, w / 2);
  const outline = ctx.createLinearGradient(0, y, 0, y + h);
  outline.addColorStop(0, '#ffffff');
  outline.addColorStop(1, '#000000');
  ctx.fillStyle = outline;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();

  if (w > border * 2 && h > border * 2) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x + border, y + border, w - border * 2, h - border * 2, Math.max(0, radius - border));
    ctx.fill();
  }
  ctx.restore();
}

function drawLoopRange(laneAreaWidth, effHeight) {
  if (!loopEnabled || !loopRange) return;
  const top = viewHeight - ((loopRange.end / BASE_TICKS) * effHeight - scrollY);
  const bottom = viewHeight - ((loopRange.start / BASE_TICKS) * effHeight - scrollY);
  if (bottom < 0 || top > viewHeight) return;
  ctx.save();
  ctx.fillStyle = 'rgba(76, 127, 200, 0.10)';
  ctx.fillRect(LANE_OFFSET_X, top, laneAreaWidth, bottom - top);
  ctx.fillStyle = LOOP_COLOR;
  ctx.fillRect(LANE_OFFSET_X - 4, top, 3, bottom - top);
  ctx.fillRect(LANE_OFFSET_X + laneAreaWidth + 1, top, 3, bottom - top);
  ctx.fillRect(LANE_OFFSET_X, top - 1, laneAreaWidth, 2);
  ctx.fillRect(LANE_OFFSET_X, bottom - 1, laneAreaWidth, 2);
  // 端のつまみ。上下にドラッグして範囲を変える（playback.js の hitLoopEdge）
  [top, bottom].forEach(y => {
    const x = LANE_OFFSET_X + laneAreaWidth + 6;
    ctx.fillStyle = LOOP_COLOR;
    ctx.beginPath();
    ctx.roundRect(x, y - 8, 30, 16, 4);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + 9, y - 3, 12, 1.5);
    ctx.fillRect(x + 9, y + 1.5, 12, 1.5);
  });
  ctx.restore();
}

// ===== ミニマップ =====
function drawMinimap() {
  const mW = minimapWidth;
  const mH = minimapHeight;
  mCtx.clearRect(0, 0, mW, mH);

  mCtx.fillStyle = '#0e0f11';
  mCtx.fillRect(0, 0, mW, mH);

  const totalChartTicks = getMinimapTotalTicks();
  const effHeight = getEffectiveBarHeight();
  const currentJudgeTick = ((JUDGE_LINE_Y_OFFSET + scrollY) / effHeight) * BASE_TICKS;

  const cameraRatio = Math.max(0, Math.min(1, currentJudgeTick / totalChartTicks));

  notes.forEach(n => {
    const tick = n.tick !== undefined ? n.tick : n.startTick;
    const endT = n.endTick !== undefined ? n.endTick : tick;
    const l = n.lane !== undefined ? n.lane : (n.startLane !== undefined ? n.startLane : 0);
    const w = n.width !== undefined ? n.width : (n.startWidth !== undefined ? n.startWidth : TOTAL_LANES);

    const ny = mH - (tick / totalChartTicks) * mH;
    const nh = Math.max(2, ((endT - tick) / totalChartTicks) * mH);
    const nx = (l / TOTAL_LANES) * mW;
    const nw = Math.max(2, (w / TOTAL_LANES) * mW);

    if (n.type === 'tap') mCtx.fillStyle = NOTE_COLORS.tap;
    else if (n.type === 'hold') mCtx.fillStyle = NOTE_COLORS.hold;
    else if (n.type === 'slide') mCtx.fillStyle = 'rgb(0, 255, 255)';
    else if (n.type === 'bpm') mCtx.fillStyle = '#f97316';
    else if (n.type === 'signature') mCtx.fillStyle = SIGNATURE_LINE_COLOR;

    mCtx.fillRect(nx, ny - nh, nw, Math.max(2, nh));
  });

  if (loopEnabled && loopRange) {
    const loopTop = mH - (loopRange.end / totalChartTicks) * mH;
    mCtx.fillStyle = LOOP_COLOR;
    mCtx.fillRect(0, loopTop, 2, Math.max(2, ((loopRange.end - loopRange.start) / totalChartTicks) * mH));
    mCtx.globalAlpha = 1;
  }

  // エラーの位置。ノーツの赤と見分けられるよう、右端まで線を引いて印を付ける
  mCtx.fillStyle = '#ff3b30';
  errorListObjects.forEach(err => {
    const y = mH - (err.tick / totalChartTicks) * mH;
    mCtx.fillRect(0, y - 1, mW, 1);
    mCtx.fillRect(mW - 7, y - 3, 7, 5);
  });

  const camBoxY = (1 - cameraRatio) * mH - 8;
  mCtx.strokeStyle = '#e4e6ea';
  mCtx.lineWidth = 1.5;
  mCtx.strokeRect(1, Math.max(0, Math.min(mH - 16, camBoxY)), mW - 2, 16);
}

// 縦幅は編集範囲ではなく、楽曲の長さか最後のノーツまでに合わせる
function getMinimapTotalTicks() {
  let maxTick = 0;
  notes.forEach(n => {
    const t = n.endTick !== undefined ? n.endTick : (n.tick !== undefined ? n.tick : n.startTick);
    if (t > maxTick) maxTick = t;
  });
  if (audioBuffer) {
    maxTick = Math.max(maxTick, timeToTick(Math.max(0, getAudioDuration() - audioOffset)));
  }
  return Math.max(BASE_TICKS * 4, maxTick + BASE_TICKS);
}

let isMinimapDragging = false;

function jumpToMinimapPosition(e) {
  const rect = minimapCanvas.getBoundingClientRect();
  const mouseY = e.clientY - rect.top;
  const clickRatio = Math.max(0, Math.min(1, 1 - (mouseY / rect.height)));
  jumpToTick(clickRatio * getMinimapTotalTicks());
}

function handleMinimapMouseDown(e) {
  if (isPlaying || e.button !== 0) return;
  e.preventDefault();
  isMinimapDragging = true;
  jumpToMinimapPosition(e);
}

window.addEventListener('mousemove', (e) => {
  if (isMinimapDragging) jumpToMinimapPosition(e);
});
window.addEventListener('mouseup', () => {
  isMinimapDragging = false;
});

// ===== 選択枠 =====
function drawHandleUI(x, y, w, h) {
  ctx.strokeStyle = FRAME_COLOR;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x - 2, y - 2, w + 4, h + 4);

  const radius = 6;
  const cy = y + h / 2;

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = FRAME_COLOR;
  ctx.lineWidth = 2;

  ctx.beginPath(); ctx.arc(x - 2, cy, radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(x + w + 2, cy, radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

function drawAllFrame(tree) {
  const laneAreaWidth = viewWidth - (LANE_OFFSET_X * 2);
  const laneWidth = laneAreaWidth / TOTAL_LANES;


  let allNodes = [];
  tree.forEach(tn => {
    if (tn.type === 'slide') {
      allNodes.push({ lane: tn.startLane, width: tn.startWidth, tick: tn.startTick });
      allNodes.push({ lane: tn.endLane, width: tn.endWidth, tick: tn.endTick });
      if (tn.intermediates) {
        tn.intermediates.forEach(m => allNodes.push({ lane: m.lane, width: m.width, tick: m.tick }));
      }
    } else {
      allNodes.push({ lane: tn.lane, width: tn.width, tick: tn.startTick !== undefined ? tn.startTick : tn.tick });
      if (tn.endTick !== undefined) {
        allNodes.push({ lane: tn.lane, width: tn.width, tick: tn.endTick });
      }
    }
  });

  if (allNodes.length === 0) return;

  const minL = Math.min(...allNodes.map(nd => nd.lane));
  const maxR = Math.max(...allNodes.map(nd => nd.lane + nd.width));
  const minTick = Math.min(...allNodes.map(nd => nd.tick));
  const maxTick = Math.max(...allNodes.map(nd => nd.tick));

  const effHeight = getEffectiveBarHeight();
  const sy = viewHeight - ((minTick / BASE_TICKS) * effHeight - scrollY);
  const ey = viewHeight - ((maxTick / BASE_TICKS) * effHeight - scrollY);

  const x = LANE_OFFSET_X + minL * laneWidth - 6;
  const w = (maxR - minL) * laneWidth + 12;
  const y = ey - 8;
  const h = (sy - ey) + 16;

  ctx.strokeStyle = FRAME_COLOR;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(x, y, w, h);
}
