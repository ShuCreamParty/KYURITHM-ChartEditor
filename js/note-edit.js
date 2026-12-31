// ノーツの配置・移動・幅の変更・コピー・複製。マウス・キー・コマンド・右クリックで共通に使う

function newNoteId() {
  return Date.now() + Math.random();
}

// 分割数の 1 マスの tick
function getSnapStep() {
  return BASE_TICKS / (parseInt(document.getElementById('splitSelect').value) || 4);
}

function clampNumber(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// ===== 置くノーツの幅 =====
// 直前に置いた・幅を変えたノーツの幅を次に引き継ぐ
let noteWidth = 4;

function setNoteWidth(value) {
  const width = Math.round(Number(value));
  if (Number.isFinite(width) && width > 0) noteWidth = clampNumber(width, 1, TOTAL_LANES);
  document.getElementById('noteWidthInput').value = noteWidth;
}

// ===== 配置 =====
// 同じ位置に重なるノーツは増やさず、いまあるノーツを選ぶ（線と線の間を連打しても重ならない）
// 戻り値は置いたノーツ。置かなかったときは null
function placeNote(type, lane, tick) {
  if (type === 'mid' || type === 'mid_nojudge') {
    placeMid(lane, tick, type === 'mid_nojudge');
    return null;
  }

  const width = noteWidth;
  const left = clampNumber(lane, 0, TOTAL_LANES - width);
  let note;
  if (type === 'bpm') {
    note = { id: newNoteId(), type, tick, bpm: getBpmAtTick(tick) };
  } else if (type === 'signature') {
    note = createSignatureNote(tick);
  } else if (type === 'slide') {
    note = {
      id: newNoteId(), type,
      startLane: left, startWidth: width, startTick: tick,
      endLane: left, endWidth: width, endTick: tick + getSnapStep(),
      intermediates: [], sectionCurves: ['linear']
    };
  } else {
    note = { id: newNoteId(), type, lane: left, width, tick };
  }

  const existing = notes.find(n => notesConflict(n, note));
  if (existing) {
    selectedInfoList = [{ note: existing, mode: 'part', part: existing.type === 'slide' ? 'start' : 'body' }];
    if (!isLineNote(existing) && getNoteHead(existing).lane !== left) showNotification('同じ位置のノーツと重なるため置けません');
    draw();
    return null;
  }

  saveState();
  notes.push(note);
  invalidateBpmCache();
  selectedInfoList = [{ note, mode: 'part', part: type === 'slide' ? 'start' : 'body' }];
  draw();
  return note;
}

function placeMid(lane, tick, noJudge) {
  const left = clampNumber(lane, 0, TOTAL_LANES - noteWidth);
  const slide = findSlideForMid(lane, tick);
  if (!slide) {
    const onEdge = notes.some(n => n.type === 'slide' && (tick === n.startTick || tick === n.endTick) && isNearSlide(n, lane, tick));
    showNotification(onEdge ? 'スライドの始点・終点と同じ位置には MID を置けません' : 'MID はスライドの帯の上に置いてください');
    selectedInfoList = [];
    draw();
    return;
  }

  if (!slide.intermediates) slide.intermediates = [];
  const existing = slide.intermediates.find(m => m.tick === tick);
  if (existing) {
    if (existing.lane !== left) showNotification('同じ位置に中間ノーツがあります');
    selectedInfoList = [{ note: slide, mode: 'part', part: 'mid', midId: existing.id }];
    draw();
    return;
  }

  saveState();
  // 区間が 1 つ増えるので、割った区間の曲がり方を両方に引き継ぐ
  const nodeTicks = [slide.startTick, ...slide.intermediates.map(m => m.tick), slide.endTick].sort((a, b) => a - b);
  const curves = Array.from({ length: nodeTicks.length - 1 }, (_, i) => (slide.sectionCurves || [])[i] || 'linear');
  const index = Math.max(0, nodeTicks.findIndex((t, i) => tick > t && tick < nodeTicks[i + 1]));
  curves.splice(index, 0, curves[index]);
  slide.sectionCurves = curves;

  const mid = { id: newNoteId(), lane: left, width: noteWidth, tick };
  if (noJudge) mid.noJudge = true; // 判定・音・ノーツ数なしの中間
  slide.intermediates.push(mid);
  slide.intermediates.sort((a, b) => a.tick - b.tick);
  selectedInfoList = [{ note: slide, mode: 'part', part: 'mid', midId: mid.id }];
  draw();
}

// ===== 移動と幅の変更 =====
// 選択中のノーツと、動かす前の位置。ドラッグ中は毎回ここからのずれで計算する
function createEditItems() {
  return selectedInfoList.map(s => {
    const n = s.note;
    const init = n.type === 'slide'
      ? {
          start: { lane: n.startLane, width: n.startWidth, tick: n.startTick },
          end: { lane: n.endLane, width: n.endWidth, tick: n.endTick },
          mids: (n.intermediates || []).map(m => ({ id: m.id, lane: m.lane, width: m.width, tick: m.tick }))
        }
      : { lane: n.lane, width: n.width, tick: n.tick };
    return { note: n, mode: s.mode, part: s.part, midId: s.midId, init };
  });
}

// スライドの一部だけを動かす選択か。それ以外はノーツ全体を動かす
function isSlidePartItem(item) {
  return item.note.type === 'slide' && item.mode !== 'all';
}

// そのノーツ全体の点（動かす前）
function getItemPoints(item) {
  return item.note.type === 'slide' ? [item.init.start, ...item.init.mids, item.init.end] : [item.init];
}

// 選んでいる部分の点（動かす前）
function getItemPoint(item) {
  if (item.note.type !== 'slide') return item.init;
  if (isSlidePartItem(item)) {
    if (item.part === 'end') return item.init.end;
    if (item.part === 'mid') return item.init.mids.find(m => m.id === item.midId) || item.init.start;
  }
  return item.init.start;
}

function applyMove(items, deltaLane, deltaTick) {
  // 全体を動かすものは、どれかが端に着いたら全部止めて配置を保つ
  const points = items.filter(i => !isSlidePartItem(i)).flatMap(getItemPoints);
  let groupLane = deltaLane, groupTick = deltaTick;
  if (points.length > 0) {
    const laned = points.filter(p => p.lane !== undefined);
    if (laned.length > 0) {
      const minLane = Math.min(...laned.map(p => p.lane));
      const maxLane = Math.max(...laned.map(p => p.lane + p.width));
      groupLane = clampNumber(deltaLane, -minLane, TOTAL_LANES - maxLane);
    }
    groupTick = Math.max(-Math.min(...points.map(p => p.tick)), deltaTick);
  }

  items.forEach(item => {
    const n = item.note;
    if (n.type !== 'slide') {
      n.tick = item.init.tick + groupTick;
      if (!isLineNote(n)) n.lane = item.init.lane + groupLane;
    } else if (isSlidePartItem(item)) {
      moveSlidePart(item, deltaLane, deltaTick);
    } else {
      const { start, end, mids } = item.init;
      n.startLane = start.lane + groupLane;
      n.startTick = start.tick + groupTick;
      n.endLane = end.lane + groupLane;
      n.endTick = end.tick + groupTick;
      (n.intermediates || []).forEach(m => {
        const from = mids.find(x => x.id === m.id);
        if (!from) return;
        m.lane = from.lane + groupLane;
        m.tick = from.tick + groupTick;
      });
    }
  });
  invalidateBpmCache();
}

// 始点・中間・終点の 1 つを動かす。前後の点と、そこにつながる分岐の点は越えない
function moveSlidePart(item, deltaLane, deltaTick) {
  const n = item.note;
  const from = getItemPoint(item);
  const step = getSnapStep();
  const lane = clampNumber(from.lane + deltaLane, 0, TOTAL_LANES - from.width);
  const branches = notes.filter(b => b.parentId === n.id && b.parentMidId === (item.part === 'mid' ? item.midId : item.part));
  const others = item.init.mids.filter(m => m.id !== item.midId || item.part !== 'mid').map(m => m.tick);
  const nodes = [item.init.start.tick, ...others, item.init.end.tick];

  let min = 0, max = Infinity;
  if (item.part !== 'start') min = Math.max(...nodes.filter(t => t < from.tick), 0) + step;
  if (item.part !== 'end') max = Math.min(...nodes.filter(t => t > from.tick)) - step;
  branches.forEach(b => {
    const mids = (b.intermediates || []).map(m => m.tick);
    if (b.branchType === 'end') max = Math.min(max, ...mids.map(t => t - step), b.endTick - step);
    else min = Math.max(min, ...mids.map(t => t + step), b.startTick + step);
  });
  // 横だけ動かすときは時刻を変えない。間隔が 1 マスより狭いときも、今より近づけないだけで押し出さない
  const tick = deltaTick === 0 ? from.tick
    : clampNumber(from.tick + deltaTick, Math.min(min, from.tick), Math.max(max, from.tick));

  if (item.part === 'mid') {
    const mid = n.intermediates.find(m => m.id === item.midId);
    if (mid) Object.assign(mid, { lane, tick });
  } else if (item.part === 'end') {
    Object.assign(n, { endLane: lane, endTick: tick });
  } else {
    Object.assign(n, { startLane: lane, startTick: tick });
  }
}

// 左右どちらかの端だけを動かしたレーンと幅。反対の端は動かさない
function resizeSpan(span, handle, delta) {
  if (handle === 'right') {
    return { lane: span.lane, width: clampNumber(span.width + delta, 1, TOTAL_LANES - span.lane) };
  }
  const right = span.lane + span.width;
  const lane = clampNumber(span.lane + delta, 0, right - 1);
  return { lane, width: right - lane };
}

function applyResize(items, handle, delta) {
  items.forEach(item => {
    const n = item.note;
    if (isLineNote(n)) return;
    if (n.type !== 'slide') {
      Object.assign(n, resizeSpan(item.init, handle, delta));
      return;
    }
    const all = !isSlidePartItem(item);
    if (all || item.part === 'start') {
      const s = resizeSpan(item.init.start, handle, delta);
      n.startLane = s.lane; n.startWidth = s.width;
    }
    if (all || item.part === 'end') {
      const s = resizeSpan(item.init.end, handle, delta);
      n.endLane = s.lane; n.endWidth = s.width;
    }
    (n.intermediates || []).forEach(m => {
      const from = item.init.mids.find(x => x.id === m.id);
      if (from && (all || (item.part === 'mid' && item.midId === m.id))) Object.assign(m, resizeSpan(from, handle, delta));
    });
  });
  invalidateBpmCache();
}

// 幅を変えたあと、その幅を次に置くノーツへ引き継ぐ
function rememberResizedWidth(selection) {
  if (!selection || isLineNote(selection.note)) return;
  setNoteWidth(getItemPoint(createEditItems().find(i => i.note === selection.note)).width);
}

// ===== 矢印キー =====
// 続けて押した分は 1 回の取り消しで戻るようにまとめる
let nudgeTimer = null;

function beginNudge() {
  if (pendingUndoSnapshot === null) {
    syncBranchNodes();
    pendingUndoSnapshot = chartSnapshot();
  }
  clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(() => { if (!dragTarget) commitPendingUndo(); }, 500);
}

// tickDirection: 1 で後ろの時刻（画面の上）、-1 で前の時刻へ 1 マス
function nudgeSelection(deltaLane, tickDirection) {
  if (selectedInfoList.length === 0 || dragTarget) return;
  beginNudge();
  const items = createEditItems();
  const base = Math.min(...items.map(i => getItemPoint(i).tick));
  let deltaTick = 0;
  if (tickDirection !== 0) {
    const step = getSnapStep();
    // 線からずれているノーツは、まず近くの線に乗せる
    deltaTick = snapTick(Math.max(0, base + tickDirection * step), step) - base;
    if (Math.sign(deltaTick) !== tickDirection) deltaTick = tickDirection * step;
  }
  applyMove(items, deltaLane, deltaTick);
  if (tickDirection !== 0) scrollToShowTick(Math.min(...createEditItems().map(i => getItemPoint(i).tick)));
  draw();
}

function nudgeWidth(delta) {
  if (selectedInfoList.length === 0 || dragTarget) return;
  beginNudge();
  applyResize(createEditItems(), 'right', delta);
  rememberResizedWidth(selectedInfoList[0]);
  draw();
}

// その時刻が画面の外なら、見える所までスクロールする
function scrollToShowTick(tick) {
  const margin = 40;
  const y = viewHeight - ((tick / BASE_TICKS) * getEffectiveBarHeight() - scrollY);
  if (y < HEADER_HEIGHT + margin) scrollY = clampScrollY(scrollY + (HEADER_HEIGHT + margin - y));
  else if (y > viewHeight - margin) scrollY = clampScrollY(scrollY - (y - (viewHeight - margin)));
}

// ===== コピー・切り取り・複製 =====
// 選択中のノーツ。スライドは一部だけ選んでいても、分岐を含めた全体にする
function getSelectedWholeNotes() {
  const set = new Set();
  selectedInfoList.forEach(s => {
    if (s.note.type === 'slide') getTreeNotes(getRootNote(s.note)).forEach(n => set.add(n));
    else set.add(s.note);
  });
  return [...set];
}

// 分岐は親とまとめて 1 個と数える
function countWholeNotes(list) {
  const ids = new Set(list.map(n => n.id));
  return list.filter(n => !(n.parentId && ids.has(n.parentId))).length;
}

function copySelection() {
  const list = getSelectedWholeNotes();
  if (list.length === 0) return;
  clipboardNotes = JSON.parse(JSON.stringify(list));
  showNotification(`${countWholeNotes(list)} 個コピーしました`, 1500);
}

function cutSelection() {
  const list = getSelectedWholeNotes();
  if (list.length === 0) return;
  saveState();
  clipboardNotes = JSON.parse(JSON.stringify(list));
  const removed = new Set(list);
  notes = notes.filter(n => !removed.has(n));
  selectedInfoList = [];
  invalidateBpmCache();
  draw();
  showNotification(`${countWholeNotes(list)} 個切り取りました`, 1500);
}

// 時刻をずらした写しを足して選ぶ。id は振り直し、一緒に写した分岐だけ親子をつなぎ直す
function addNoteCopies(list, deltaTick) {
  const noteIds = new Map(), midIds = new Map();
  list.forEach(n => {
    noteIds.set(n.id, newNoteId());
    (n.intermediates || []).forEach(m => midIds.set(m.id, newNoteId()));
  });
  const minTick = Math.min(...list.map(n => getNoteHead(n).tick));
  const delta = Math.max(-minTick, deltaTick);

  const copies = JSON.parse(JSON.stringify(list)).map(copy => {
    copy.id = noteIds.get(copy.id);
    ['tick', 'startTick', 'endTick'].forEach(key => { if (copy[key] !== undefined) copy[key] += delta; });
    (copy.intermediates || []).forEach(m => {
      m.id = midIds.get(m.id);
      m.tick += delta;
    });
    if (copy.parentId && noteIds.has(copy.parentId)) {
      copy.parentId = noteIds.get(copy.parentId);
      if (!isEdgeBranchAnchor(copy.parentMidId)) copy.parentMidId = midIds.get(copy.parentMidId) || null;
    } else {
      delete copy.parentId;
      delete copy.parentMidId;
      delete copy.branchType;
    }
    return copy;
  });

  notes.push(...copies);
  invalidateBpmCache();
  selectedInfoList = copies.map(note => ({ note, mode: 'all' }));
  draw();
}

// 判定線の位置に貼り付ける
function pasteNotes() {
  if (clipboardNotes.length === 0) return;
  saveState();
  const judgeTick = ((JUDGE_LINE_Y_OFFSET + scrollY) / getEffectiveBarHeight()) * BASE_TICKS;
  const baseTick = Math.min(...clipboardNotes.map(n => getNoteHead(n).tick));
  addNoteCopies(clipboardNotes, snapTick(judgeTick, getSnapStep()) - baseTick);
}

// 選択のすぐ後ろの小節へ複製する。続けて押すと後ろへ並ぶ
function duplicateToNextBar() {
  const list = getSelectedWholeNotes();
  if (list.length === 0) return;
  const first = Math.min(...list.map(n => getNoteHead(n).tick));
  const last = Math.max(...list.map(n => n.type === 'slide' ? n.endTick : n.tick));
  const signature = getSignatureAtTick(first);
  const bars = Math.floor((last - first) / signature.barTicks) + 1;
  saveState();
  addNoteCopies(list, bars * signature.barTicks);
  scrollToShowTick(first + bars * signature.barTicks);
  draw();
}

function flipSelection(vertical) {
  if (selectedInfoList.length === 0) return;
  ctxMenuAction(vertical ? 'flipV' : 'flip');
}
