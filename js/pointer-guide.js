// マウスの位置に出す案内。置く前のノーツを半透明で見せ、時刻とレーンを文字で添える

let hoverPointer = null; // キャンバスの上のマウス位置 { clientX, clientY }。外にいれば null
let guideFrame = 0;
let hoverLoopPart = null; // マウスがループの範囲を動かせる所にあるか

// マウスが動くたびではなく、1 フレームに 1 回だけ描く
function requestGuideDraw() {
  if (guideFrame) return;
  guideFrame = requestAnimationFrame(() => {
    guideFrame = 0;
    if (!isPlaying) draw();
  });
}

canvas.addEventListener('mousemove', (e) => {
  hoverPointer = { clientX: e.clientX, clientY: e.clientY };
  if (dragTarget || selectionBox.active || loopDrag) return; // ドラッグ中は mouse.js が描く
  const { mouseX, mouseY } = getGridPos(e);
  const part = isPlaying ? null : hitLoop(mouseX, mouseY);
  canvas.style.cursor = part ? 'ns-resize' : '';
  if (currentTool || part || hoverLoopPart) requestGuideDraw();
  hoverLoopPart = part;
});

function clearHover() {
  hoverPointer = null;
  hoverLoopPart = null;
  requestGuideDraw();
}

canvas.addEventListener('mouseleave', clearHover);

// パレットから引いている間は mousemove が来ないので、dragover で位置を受け取る
canvas.addEventListener('dragover', (e) => {
  if (!paletteDragging) return;
  hoverPointer = { clientX: e.clientX, clientY: e.clientY };
  requestGuideDraw();
});
canvas.addEventListener('dragleave', clearHover);
window.addEventListener('dragend', () => {
  paletteDragging = false;
  clearHover();
});

function formatLaneRange(lane, width) {
  return width === 1 ? `レーン ${lane}` : `レーン ${lane}〜${lane + width - 1}`;
}

function drawPointerGuide(laneWidth, laneAreaWidth, effHeight) {
  if (isPlaying || isContextMenuOpen()) return;
  if (dragTarget) {
    if (dragTarget.moved && !dragGhost) drawDragPosition();
    return;
  }
  if (loopDrag) {
    if (loopDrag.moved) drawGuideLabel(`ループ ${formatLoopRange()}`, getGridPos(lastPointer));
    return;
  }
  if (!hoverPointer || selectionBox.active) return;

  const pointer = getGridPos(hoverPointer);
  const { lane, tick, mouseX, mouseY } = pointer;
  if (!paletteDragging && hitLoop(mouseX, mouseY)) {
    if (mouseX < LOOP_COLUMN_WIDTH) drawLoopColumnHint(pointer);
    return;
  }
  if (!currentTool) return;
  if (mouseY < HEADER_HEIGHT || (!paletteDragging && hitTest(mouseX, mouseY))) return; // ノーツの上では、押すと選択になる
  const yOf = t => viewHeight - ((t / BASE_TICKS) * effHeight - scrollY);
  const y = yOf(tick);
  const isMid = currentTool === 'mid' || currentTool === 'mid_nojudge';
  const isLine = currentTool === 'bpm' || currentTool === 'signature';
  if (isMid && !findSlideForMid(lane, tick)) {
    drawGuideLabel('スライドの帯の上に置く', pointer);
    return;
  }

  const left = clampNumber(lane, 0, TOTAL_LANES - noteWidth);
  const x = LANE_OFFSET_X + left * laneWidth;
  const w = noteWidth * laneWidth;
  ctx.save();
  ctx.globalAlpha = 0.5;
  if (isLine || currentTool === 'mid_nojudge') {
    ctx.strokeStyle = isLine ? PALETTE_DRAG_STYLE[currentTool].color : NOTE_COLORS.slideMidNoJudge;
    ctx.lineWidth = 2.5;
    ctx.setLineDash(currentTool === 'signature' ? [2, 4] : [8, 4]);
    ctx.beginPath();
    ctx.moveTo(isLine ? LANE_OFFSET_X : x, y);
    ctx.lineTo(isLine ? LANE_OFFSET_X + laneAreaWidth : x + w, y);
    ctx.stroke();
  } else {
    const ratio = currentTool === 'hold' ? NOTE_STYLE.holdRatio : isMid ? NOTE_STYLE.slideMidRatio : 1;
    const h = NOTE_STYLE.thickness * ratio;
    const color = isMid ? NOTE_COLORS.slideMid : NOTE_COLORS[currentTool];
    drawNoteBody(x, y - h / 2, w, h, color, isMid);
  }
  ctx.restore();
  drawGuideLabel(isLine ? formatBarBeat(tick) : `${formatBarBeat(tick)} / ${formatLaneRange(left, noteWidth)}`, pointer);
}

// 小節番号の欄。その小節を光らせて、なぞれることを伝える
function drawLoopColumnHint(pointer) {
  const effHeight = getEffectiveBarHeight();
  const bar = getBarAtTick(getTickAtY(pointer.mouseY));
  const height = (bar.length / BASE_TICKS) * effHeight;
  const top = viewHeight - (((bar.start + bar.length) / BASE_TICKS) * effHeight - scrollY);
  ctx.save();
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = LOOP_COLOR;
  ctx.fillRect(0, top, LANE_OFFSET_X - 4, height);
  ctx.restore();
  if (hoverLoopPart === 'new') drawGuideLabel('上下になぞってループ範囲を決める', pointer);
}

// ドラッグ中は、つかんでいるノーツのいまの位置を出す
function drawDragPosition() {
  const item = createEditItems().find(i => i.note === dragTarget.primaryHit.note);
  if (!item) return;
  // 全体を選んでいても、つかんだ点（始点・中間・終点）の位置を出す
  const { part, midId } = dragTarget.primaryHit;
  const point = getItemPoint(part && part !== 'body' ? { ...item, mode: 'part', part, midId } : item);
  const lanes = point.lane === undefined ? '' : ` / ${formatLaneRange(point.lane, point.width)}`;
  drawGuideLabel(formatBarBeat(point.tick) + lanes, getGridPos(lastPointer));
}

// カーソルの右上に出す。画面の端では内側へ寄せ、上に入らなければカーソルの下へ
function drawGuideLabel(text, { mouseX, mouseY }) {
  ctx.save();
  ctx.font = '12px sans-serif';
  const w = ctx.measureText(text).width + 14, h = 22;
  const x = clampNumber(mouseX + 16, 2, viewWidth - w - 2);
  const above = mouseY - h - 14;
  const y = Math.min(above >= HEADER_HEIGHT + 2 ? above : mouseY + 24, viewHeight - h - 2);
  ctx.fillStyle = 'rgba(23, 24, 27, 0.92)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e5e7eb';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 7, y + h / 2 + 0.5);
  ctx.restore();
}
