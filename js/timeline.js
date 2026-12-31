// BPM と tick・秒の変換、スライドの判定点、ノーツ数、拍子

// ===== BPM =====
// BPM 変更はノーツが来る秒だけを変え、流れる速さは変えない。ゲームと同じ扱い
function getBpmTimeline() {
  if (cachedBpmTimeline) return cachedBpmTimeline;

  const initialBpm = parseFloat(document.getElementById('bpmInput').value) || 120;
  const bpmNotes = notes
    .filter(n => n.type === 'bpm' && n.tick !== undefined && !isNaN(n.bpm))
    .sort((a, b) => a.tick - b.tick);

  let map = new Map();
  map.set(0, initialBpm);

  bpmNotes.forEach(n => {
    map.set(n.tick, parseFloat(n.bpm));
  });

  const sortedTicks = Array.from(map.keys()).sort((a, b) => a - b);
  cachedBpmTimeline = sortedTicks.map(t => ({ tick: t, bpm: map.get(t) }));
  return cachedBpmTimeline;
}

function timeToTick(sec) {
  if (sec <= 0) return 0;
  const timeline = getBpmTimeline();
  let accumulatedTime = 0;

  for (let i = 0; i < timeline.length; i++) {
    const currentEvent = timeline[i];
    const nextEvent = timeline[i + 1];
    const currentBpm = currentEvent.bpm;
    const ticksPerSec = currentBpm * 8;

    if (nextEvent) {
      const sectionTicks = nextEvent.tick - currentEvent.tick;
      const sectionSec = sectionTicks / ticksPerSec;

      if (sec <= accumulatedTime + sectionSec) {
        const remainingSec = sec - accumulatedTime;
        return currentEvent.tick + (remainingSec * ticksPerSec);
      }
      accumulatedTime += sectionSec;
    } else {
      const remainingSec = sec - accumulatedTime;
      return currentEvent.tick + (remainingSec * ticksPerSec);
    }
  }
  return 0;
}

function tickToTime(targetTick) {
  if (targetTick <= 0) return 0;
  const timeline = getBpmTimeline();
  let accumulatedTime = 0;

  for (let i = 0; i < timeline.length; i++) {
    const currentEvent = timeline[i];
    const nextEvent = timeline[i + 1];
    const currentBpm = currentEvent.bpm;
    const ticksPerSec = currentBpm * 8;

    const nextTick = nextEvent ? nextEvent.tick : Infinity;

    if (targetTick <= nextTick) {
      const deltaTicks = targetTick - currentEvent.tick;
      return accumulatedTime + (deltaTicks / ticksPerSec);
    } else {
      const sectionTicks = nextEvent.tick - currentEvent.tick;
      accumulatedTime += sectionTicks / ticksPerSec;
    }
  }
  return accumulatedTime;
}

function getBpmAtTick(tick) {
  const timeline = getBpmTimeline();
  let bpm = timeline[0].bpm;
  for (let i = 0; i < timeline.length && timeline[i].tick <= tick; i++) {
    bpm = timeline[i].bpm;
  }
  return bpm;
}

// ===== スライドの判定点とノーツ数 =====
// 以下はゲームの NoteManager.SlideCheckpointTicks と同じ決まり。変えたらゲームも直す

// 一定間隔判定の間隔。その位置の BPM で決まる
function getSlideJudgeInterval(bpm) {
  if (bpm < 120) return BASE_TICKS / 16;
  if (bpm < 240) return BASE_TICKS / 8;
  return BASE_TICKS / 4;
}

// 始点・中間・終点と一定間隔の判定点。間隔は始点と中間ごとに数え直す
// 判定なしの中間は判定点にせず、間隔も数え直さない
// なくした始点・終点は判定点にしない。間隔は、なくした始点からも同じように数える
// shared は分岐の接続点。親の中間として数えるのでコンボに含めない
function getSlideJudgePoints(n) {
  const isBranchStartConnect = (n.parentId && n.parentMidId && n.branchType === 'end');
  const isBranchEndConnect = (n.parentId && n.parentMidId && n.branchType === 'start');
  const nodes = [
    { tick: n.startTick, kind: 'start', shared: !!isBranchStartConnect, removed: !!n.startNoJudge },
    ...(n.intermediates || []).filter(m => !m.noJudge).map(m => ({ tick: m.tick, kind: 'mid', shared: false })),
    { tick: n.endTick, kind: 'end', shared: !!isBranchEndConnect, removed: !!n.endNoJudge }
  ].sort((a, b) => a.tick - b.tick);

  const points = [];
  for (let i = 0; i < nodes.length; i++) {
    points.push(nodes[i]);
    if (i === nodes.length - 1) break;
    const sectionEnd = nodes[i + 1].tick;
    let t = nodes[i].tick + getSlideJudgeInterval(getBpmAtTick(nodes[i].tick));
    while (t < sectionEnd - 1e-6) {
      points.push({ tick: t, kind: 'tick', shared: false });
      t += getSlideJudgeInterval(getBpmAtTick(t));
    }
  }
  return points.filter(p => !p.removed);
}

function countSlideCombo(n) {
  return getSlideJudgePoints(n).filter(p => !p.shared).length;
}

// 総ノーツ数は書き出すときに meta.totalNotes に入り、ゲームが自分の数え方と比べる
function getNoteCounts() {
  const counts = { tap: 0, hold: 0, slide: 0, slideObjects: 0, bpm: 0, signature: 0 };
  notes.forEach(n => {
    if (n.type === 'tap') counts.tap++;
    else if (n.type === 'hold') counts.hold++;
    else if (n.type === 'bpm') counts.bpm++;
    else if (n.type === 'signature') counts.signature++;
    else if (n.type === 'slide') {
      counts.slideObjects++;
      counts.slide += countSlideCombo(n);
    }
  });
  counts.total = counts.tap + counts.hold + counts.slide;
  return counts;
}

// ===== 拍子 =====
// 拍子変更線の位置から新しい小節が始まる。変わるのは小節線の位置だけ
// ゲームの NoteManager.BarStartTicks と同じ決まり。変えたらゲームも直す
const SIGNATURE_DENOMINATORS = [1, 2, 4, 8, 16, 32];
const SIGNATURE_LINE_COLOR = '#22c55e';
const MAX_SIGNATURE_NUMERATOR = 32;

function isLineNote(n) {
  return n.type === 'bpm' || n.type === 'signature';
}

function getSignatureTimeline() {
  const map = new Map([[0, { numerator: 4, denominator: 4 }]]);
  notes
    .filter(n => n.type === 'signature' && n.tick >= 0 && n.numerator > 0 && n.denominator > 0)
    .sort((a, b) => a.tick - b.tick)
    .forEach(n => map.set(n.tick, { numerator: n.numerator, denominator: n.denominator }));
  return Array.from(map.keys()).sort((a, b) => a - b).map(tick => {
    const s = map.get(tick);
    return { tick, numerator: s.numerator, denominator: s.denominator, barTicks: BASE_TICKS * s.numerator / s.denominator };
  });
}

function getSignatureAtTick(tick) {
  const timeline = getSignatureTimeline();
  let current = timeline[0];
  for (const s of timeline) {
    if (s.tick <= tick) current = s;
    else break;
  }
  return current;
}

// 小節ごとに cb(開始tick, 小節番号, 長さtick, 拍子) を呼ぶ。小節番号は 1 から
function forEachBar(toTick, cb) {
  const timeline = getSignatureTimeline();
  let number = 1;
  for (let i = 0; i < timeline.length; i++) {
    const s = timeline[i];
    const end = i + 1 < timeline.length ? timeline[i + 1].tick : Infinity;
    for (let start = s.tick; start < end && start <= toTick; start += s.barTicks) {
      if (cb(start, number, Math.min(s.barTicks, end - start), s) === false) return;
      number++;
    }
    if (end > toTick) return;
  }
}

function getBarAtTick(tick) {
  let found = null;
  forEachBar(Math.max(0, tick), (start, number, length, s) => {
    found = { start, number, length, numerator: s.numerator, denominator: s.denominator };
  });
  return found;
}

// 例: 12小節 3拍目 / 12小節 3拍目+1/4。拍は拍子の分母の音符で数え、拍の途中は拍を 1 とした分数にする
function formatBarBeat(tick) {
  const bar = getBarAtTick(tick);
  const beat = (tick - bar.start) / (BASE_TICKS / bar.denominator);
  let whole = Math.floor(beat + 1e-6);
  const rest = beat - whole;
  let fraction = '';
  if (rest > 1e-6) {
    const denominator = [2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 128].find(d => Math.abs(rest * d - Math.round(rest * d)) < 1e-6);
    fraction = denominator ? `+${Math.round(rest * denominator)}/${denominator}` : `+${rest.toFixed(2)}`;
  }
  return `${bar.number}小節 ${whole + 1}拍目${fraction}`;
}

// 小節番号から頭の tick。拍子変更を数える
function getBarStartTick(number) {
  let target = 0;
  forEachBar(Infinity, (start, n) => {
    target = start;
    return n < number;
  });
  return target;
}

// 小節の頭から step 刻みに合わせる。小節の長さが割り切れないときは次の小節の頭にも吸い付く
function snapTick(rawTick, step) {
  const bar = getBarAtTick(Math.max(0, rawTick));
  const barEnd = bar.start + bar.length;
  const snapped = Math.min(barEnd, bar.start + Math.round((rawTick - bar.start) / step) * step);
  return Math.max(0, Math.abs(barEnd - rawTick) < Math.abs(snapped - rawTick) ? barEnd : snapped);
}

function parseSignature(text) {
  const m = String(text).trim().match(/^(\d+)\s*\/\s*(\d+)$/);
  if (!m) return null;
  const numerator = parseInt(m[1]), denominator = parseInt(m[2]);
  if (numerator < 1 || numerator > MAX_SIGNATURE_NUMERATOR || !SIGNATURE_DENOMINATORS.includes(denominator)) return null;
  return { numerator, denominator };
}

// ===== スクロール範囲 =====
function getTotalChartBars() {
  let maxTick = 100 * BASE_TICKS;
  notes.forEach(n => {
    const t = n.endTick !== undefined ? n.endTick : (n.tick !== undefined ? n.tick : n.startTick);
    if (t > maxTick) maxTick = t;
  });
  if (audioBuffer) {
    const maxSec = Math.max(0, getAudioDuration() - audioOffset);
    const maxTickAudio = timeToTick(maxSec);
    if (maxTickAudio > maxTick) maxTick = maxTickAudio;
  }
  return Math.max(10, Math.ceil(maxTick / BASE_TICKS) + 2);
}

function getMaxScrollY() {
  const totalBars = getTotalChartBars();
  const effHeight = getEffectiveBarHeight();
  return (totalBars * effHeight) + 500;
}

function clampScrollY(val) {
  // 前置きつきの再生中は曲頭より前まで動ける
  const leadMin = -(Math.max(playbackLeadInTicks, BASE_TICKS * 2) / BASE_TICKS) * getEffectiveBarHeight() - JUDGE_LINE_Y_OFFSET;
  return Math.max(Math.min(-500, leadMin), Math.min(getMaxScrollY(), val));
}
