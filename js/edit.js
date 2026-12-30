// 音量・元に戻す/やり直し・スライドの分岐

function updateAudioConfig() {
  const offsetMs = parseFloat(document.getElementById('audioOffsetInput').value) || 0;
  audioOffset = offsetMs / 1000;
  markChartChanged();
  draw();
}

function syncHitSoundVolume(value, preview = false) {
  const volume = Math.max(0, Math.min(200, Number(value) || 0));
  document.getElementById('hitsoundVolume').value = volume;
  document.getElementById('hitsoundVolumeNumber').value = volume;

  // スライダー操作中に連続で鳴らないよう、操作が止まってから一度だけ確認音を鳴らす
  if (preview && !isPlaying) {
    clearTimeout(hitPreviewTimer);
    hitPreviewTimer = setTimeout(() => playHitSound('tap'), 150);
  }
}

function syncAudioVolume(value) {
  const volume = Math.max(0, Math.min(100, Number(value) || 0));
  document.getElementById('audioVolume').value = volume;
  document.getElementById('audioVolumeNumber').value = volume;
  if (musicGain) musicGain.gain.value = volume / 100;
}

// 取り消しの記録。ノーツ・基本 BPM・オフセットをまとめて 1 件にする
// 分割数・拡大率・譜面速度は表示の設定なので記録しない
function chartSnapshot(overrides = {}) {
  return JSON.stringify({
    notes,
    bpm: document.getElementById('bpmInput').value,
    offset: document.getElementById('audioOffsetInput').value,
    ...overrides
  });
}

function applyChartSnapshot(raw) {
  const snap = JSON.parse(raw);
  notes = snap.notes;
  document.getElementById('bpmInput').value = snap.bpm;
  document.getElementById('audioOffsetInput').value = snap.offset;
  updateAudioConfig();
}

// 編集を始める前の状態。譜面が実際に変わったときだけ履歴に積む
let pendingUndoSnapshot = null;

function commitPendingUndo(current = chartSnapshot()) {
  const before = pendingUndoSnapshot;
  pendingUndoSnapshot = null;
  if (before === null || before === current) return;
  pushUndoSnapshot(before);
  triggerAutoSave();
}

// raw は変える直前の状態
function pushUndoSnapshot(raw) {
  commitPendingUndo(raw);
  if (undoStack.length >= MAX_HISTORY) undoStack.shift();
  undoStack.push(raw);
  redoStack = [];
}

// | でつないだコマンドを 1 件にまとめるため、実行中は個々の記録を止める。console.js が使う
let undoBatchDepth = 0;

function saveState() {
  syncBranchNodes();
  if (undoBatchDepth === 0) {
    const current = chartSnapshot();
    commitPendingUndo(current);
    pendingUndoSnapshot = current;
    // ドラッグは離すまで変わり続けるので、mouseup で積む
    queueMicrotask(() => { if (!dragTarget) commitPendingUndo(); });
  }
  invalidateBpmCache();
}

// サイドバーの BPM・オフセットを手で変えたとき。フォーカス時に覚えた変更前の値で記録する
function rememberChartValue(input) {
  input.dataset.before = input.value;
}

function commitChartValue(input, key) {
  const before = input.dataset.before;
  if (before !== undefined && before !== input.value) {
    syncBranchNodes();
    pushUndoSnapshot(chartSnapshot({ [key]: before }));
  }
  input.dataset.before = input.value;
  if (key === 'offset') updateAudioConfig();
  invalidateBpmCache();
  triggerAutoSave();
  draw();
}

const MAX_BRANCHES_PER_DIRECTION = 8;

function getRootNote(note) {
  let curr = note;
  while (curr && curr.parentId) {
    const parent = notes.find(n => n.id === curr.parentId);
    if (!parent) break;
    curr = parent;
  }
  return curr;
}

function getTreeNotes(node) {
  let result = [node];
  const children = notes.filter(n => n.parentId === node.id);
  children.forEach(child => {
    result = result.concat(getTreeNotes(child));
  });
  return result;
}

// 分岐の付き先（parentMidId）は中間の id か、親の始点・終点（'start' / 'end'）
// 始点からは終点分岐（奥へ伸びる）だけ、終点へは始点分岐（手前から合流する）だけを付けられる
// 接続点は親の点として判定する（親の点をなくしていれば判定なし）。ゲームの NoteManager.CreateSlide と合わせる
const BRANCH_EDGES = {
  start: { label: '始点', branchType: 'end' },
  end: { label: '終点', branchType: 'start' },
};

function isEdgeBranchAnchor(anchorId) {
  return anchorId === 'start' || anchorId === 'end';
}

// 分岐の付き先の位置（親の中間・始点・終点）。見つからなければ null
function getBranchAnchor(parentNote, anchorId) {
  if (anchorId === 'start') return { lane: parentNote.startLane, width: parentNote.startWidth, tick: parentNote.startTick };
  if (anchorId === 'end') return { lane: parentNote.endLane, width: parentNote.endWidth, tick: parentNote.endTick };
  return (parentNote.intermediates || []).find(m => m.id === anchorId) || null;
}

// 始点が親の点（中間・始点・終点）につながっている分岐か
function isBranchStartConnect(note) {
  return note.type === 'slide' && !!note.parentId && !!note.parentMidId && note.branchType === 'end';
}

// スライドが分岐の親か子なら true（分岐のあるスライドは上下反転できない）
function hasBranch(note) {
  return note.type === 'slide' && (!!note.parentId || notes.some(n => n.parentId === note.id));
}

function getBranchCountForMid(parentId, midId, branchType) {
  return notes.filter(n => n.parentId === parentId && n.parentMidId === midId && n.branchType === branchType).length;
}

function syncBranchNodes() {
  notes.forEach(n => {
    if (n.type === 'slide' && n.parentId && n.parentMidId) {
      const parentNote = notes.find(p => p.id === n.parentId);
      if (parentNote) {
        const parentMid = getBranchAnchor(parentNote, n.parentMidId);
        if (parentMid) {
          if (n.branchType === 'end') {
            n.startLane = parentMid.lane;
            n.startWidth = parentMid.width;
            n.startTick = parentMid.tick;
          } else if (n.branchType === 'start') {
            n.endLane = parentMid.lane;
            n.endWidth = parentMid.width;
            n.endTick = parentMid.tick;
          }
        }
      }
    }
  });
}

// レーンがその時刻のスライドの帯の近くにあるか
function isNearSlide(n, lane, tick) {
  const state = getSlideStateAtTick(n, tick);
  return lane >= state.lane - 3 && lane <= state.lane + state.width + 3;
}

function findSlideForMid(lane, tick) {
  return notes.find(n => {
    if (n.type !== 'slide') return false;
    if (tick <= n.startTick || tick >= n.endTick) return false;
    return isNearSlide(n, lane, tick);
  });
}

// midId: 付き先（中間の id か 'start' / 'end'）
function addBranch(parentSlide, midId, branchType) {
  if (!parentSlide) return;
  const mid = getBranchAnchor(parentSlide, midId);
  if (!mid) return;
  if (isEdgeBranchAnchor(midId) && BRANCH_EDGES[midId].branchType !== branchType) return; // 始点から手前・終点から奥へは伸ばせない
  const anchorLabel = isEdgeBranchAnchor(midId) ? BRANCH_EDGES[midId].label : '中間ノーツ';

  const currentCount = getBranchCountForMid(parentSlide.id, midId, branchType);
  if (currentCount >= MAX_BRANCHES_PER_DIRECTION) {
    alert(`1つの${anchorLabel}に追加できる${branchType === 'end' ? '終点' : '始点'}分岐は最大${MAX_BRANCHES_PER_DIRECTION}個までです。`);
    return;
  }

  const split = parseInt(document.getElementById('splitSelect').value);
  const minSpan = (BASE_TICKS / split);
  const offsetLane = (currentCount + 1) * 2;

  if (branchType === 'start' && mid.tick < minSpan) {
    alert(`${anchorLabel}の時刻が早すぎるため、始点分岐を追加できません。最低でも ${minSpan} ticks の手前余白が必要です。`);
    return;
  }

  saveState();

  let newBranch;
  if (branchType === 'end') {
    const targetEndLane = Math.min(TOTAL_LANES - mid.width, Math.max(0, mid.lane + offsetLane));
    newBranch = {
      id: Date.now() + Math.random(),
      type: 'slide',
      parentId: parentSlide.id,
      parentMidId: midId,
      branchType: 'end',
      startLane: mid.lane,
      startWidth: mid.width,
      startTick: mid.tick,
      endLane: targetEndLane,
      endWidth: mid.width,
      endTick: mid.tick + minSpan,
      intermediates: [],
      sectionCurves: ['linear']
    };
  } else if (branchType === 'start') {
    const targetStartLane = Math.max(0, Math.min(TOTAL_LANES - mid.width, mid.lane - offsetLane));
    const targetStartTick = mid.tick - minSpan;
    newBranch = {
      id: Date.now() + Math.random(),
      type: 'slide',
      parentId: parentSlide.id,
      parentMidId: midId,
      branchType: 'start',
      startLane: targetStartLane,
      startWidth: mid.width,
      startTick: targetStartTick,
      endLane: mid.lane,
      endWidth: mid.width,
      endTick: mid.tick,
      intermediates: [],
      sectionCurves: ['linear']
    };
  }

  if (newBranch) {
    notes.push(newBranch);
    selectedInfoList = [{
      note: newBranch,
      mode: 'part',
      part: branchType === 'end' ? 'end' : 'start'
    }];
    draw();
  }
}

function undo() {
  commitPendingUndo();
  if (undoStack.length === 0) return;
  redoStack.push(chartSnapshot());
  applyChartSnapshot(undoStack.pop());
  invalidateBpmCache();
  triggerAutoSave();
  selectedInfoList = [];
  draw();
}

function redo() {
  commitPendingUndo();
  if (redoStack.length === 0) return;
  undoStack.push(chartSnapshot());
  applyChartSnapshot(redoStack.pop());
  invalidateBpmCache();
  triggerAutoSave();
  selectedInfoList = [];
  draw();
}

let redStripePattern = null;

function initRedPattern() {
  const p = document.createElement('canvas');
  p.width = 16; p.height = 16;
  const pctx = p.getContext('2d');
  pctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
  pctx.fillRect(0, 0, 16, 16);
  pctx.strokeStyle = 'rgba(239, 68, 68, 0.95)';
  pctx.lineWidth = 3;
  pctx.beginPath();
  pctx.moveTo(-4, 20); pctx.lineTo(20, -4);
  pctx.moveTo(4, 28); pctx.lineTo(28, 4);
  pctx.stroke();
  redStripePattern = ctx.createPattern(p, 'repeat');
}
