// 再生・再生速度・くり返し再生とノーツ音の予約

// ===== 再生速度 =====
// 楽曲も同じ割合で遅くするので、音の高さも下がる
const PLAYBACK_SPEEDS = [25, 50, 75, 100];
let playbackRate = 1;

function setPlaybackSpeed(percent) {
  if (!PLAYBACK_SPEEDS.includes(percent)) return;
  const tick = isPlaying ? getPlayingTick() : null; // 速さを変える前の位置
  playbackRate = percent / 100;
  renderPlaybackOptions();
  if (tick !== null) restartPlaybackAt(tick);
}

// ===== くり返し再生 =====
// 小節単位。左の小節番号の欄をなぞる・範囲の線を動かす・小節番号を打つ、のどれでも決められる
const DEFAULT_LOOP_BARS = 4;
const LOOP_EDGE_RANGE = 9; // レーンの外で線をつかめる上下の範囲(px)
const LOOP_LINE_RANGE = 4; // レーンの上で線をつかめる上下の範囲(px)
const LOOP_COLUMN_WIDTH = LANE_OFFSET_X - 13; // 小節番号の欄。右の 13px はレーン 0 のノーツの端をつかむ所
let loopRange = null; // { start, end }（tick。どちらも小節の頭）
let loopEnabled = false;
let loopDrag = null; // 範囲を動かしている間 { part: 'start' / 'end' / 'new', anchorTick, startX, startY, moved }

function clearLoop() {
  loopRange = null;
  loopEnabled = false;
  loopDrag = null;
  renderPlaybackOptions();
}

// その位置の小節から count 小節後の頭
function getBarHeadAfter(tick, count) {
  let head = tick;
  for (let i = 0; i < count; i++) {
    const bar = getBarAtTick(head);
    head = bar.start + bar.length;
  }
  return head;
}

// 2 個以上選んでいればその小節、なければ今の位置から 4 小節。今の位置が前の範囲の中なら、前の範囲をそのまま使う
function chooseLoopRange(currentTick) {
  const selected = getSelectedWholeNotes();
  if (countWholeNotes(selected) >= 2) {
    return {
      start: getBarAtTick(Math.min(...selected.map(n => getNoteHead(n).tick))).start,
      end: getBarHeadAfter(getBarAtTick(Math.max(...selected.map(n => n.type === 'slide' ? n.endTick : n.tick))).start, 1)
    };
  }
  if (loopRange && currentTick >= loopRange.start && currentTick < loopRange.end) return loopRange;
  const start = getBarAtTick(currentTick).start;
  return { start, end: getBarHeadAfter(start, DEFAULT_LOOP_BARS) };
}

// 再生中も切り替えられる。OFF にすると、そのまま先へ進む
function toggleLoop() {
  const playingTick = isPlaying ? getPlayingTick() : null;
  if (!loopEnabled) loopRange = chooseLoopRange(Math.max(0, playingTick !== null ? playingTick : getCurrentJudgeTick()));
  loopEnabled = !loopEnabled;
  loopDrag = null;
  renderPlaybackOptions();
  if (playingTick !== null) restartPlaybackAt(playingTick);
  else draw();
}

function getTickAtY(mouseY) {
  return Math.max(0, ((viewHeight - mouseY + scrollY) / getEffectiveBarHeight()) * BASE_TICKS);
}

// 範囲の線の近くか。'start' / 'end' / null
function hitLoopEdge(mouseY, range) {
  if (!loopEnabled || !loopRange) return null;
  const distance = tick => Math.abs(mouseY - (viewHeight - ((tick / BASE_TICKS) * getEffectiveBarHeight() - scrollY)));
  const start = distance(loopRange.start), end = distance(loopRange.end);
  if (Math.min(start, end) > range) return null;
  return start < end ? 'start' : 'end';
}

// 押すとループの範囲を動かす所か。レーンの上では、ノーツもツールもないときだけ線をつかめる
function hitLoop(mouseX, mouseY) {
  if (mouseY < HEADER_HEIGHT) return null;
  const inColumn = mouseX < LOOP_COLUMN_WIDTH;
  if (inColumn || mouseX > viewWidth - LANE_OFFSET_X + 13) return hitLoopEdge(mouseY, LOOP_EDGE_RANGE) || (inColumn ? 'new' : null);
  return !currentTool && !hitTest(mouseX, mouseY) ? hitLoopEdge(mouseY, LOOP_LINE_RANGE) : null;
}

function startLoopDrag(part, pointer, mouseY) {
  loopDrag = { part, anchorTick: getTickAtY(mouseY), startX: pointer.clientX, startY: pointer.clientY, moved: false };
}

// 線は近い小節の頭へ動かす。新しく決めるときは、なぞった小節を全部入れる。1 小節より短くはしない
function updateLoopDrag(mouseY) {
  const tick = getTickAtY(mouseY);
  const bar = getBarAtTick(tick);
  if (loopDrag.part === 'new') {
    const anchor = getBarAtTick(loopDrag.anchorTick);
    const first = bar.start < anchor.start ? bar : anchor, last = bar.start < anchor.start ? anchor : bar;
    loopRange = { start: first.start, end: last.start + last.length };
    loopEnabled = true;
  } else {
    const head = tick - bar.start < bar.length / 2 ? bar.start : bar.start + bar.length;
    if (loopDrag.part === 'start') loopRange = { start: Math.min(head, getBarAtTick(loopRange.end - 1).start), end: loopRange.end };
    else loopRange = { start: loopRange.start, end: Math.max(head, getBarHeadAfter(loopRange.start, 1)) };
  }
  renderPlaybackOptions();
  draw();
}

// 小節番号の入力。始めと終わりが逆になったら、もう一方を同じ小節にそろえる
function setLoopBar(edge, value) {
  const number = Math.round(Number(value));
  if (loopRange && value !== '' && Number.isFinite(number)) {
    const bar = clampNumber(number, 1, 9999);
    const { first, last } = getLoopBars();
    const from = edge === 'first' ? bar : Math.min(first, bar);
    const to = edge === 'last' ? bar : Math.max(last, bar);
    const playingTick = isPlaying ? getPlayingTick() : null;
    loopRange = { start: getBarStartTick(from), end: getBarStartTick(to + 1) };
    if (playingTick !== null) restartPlaybackAt(playingTick);
  }
  renderPlaybackOptions();
  draw();
}

['loopFirstBar', 'loopLastBar'].forEach(id => {
  const input = document.getElementById(id);
  input.addEventListener('focus', () => input.select());
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') input.blur(); });
});

function getLoopBars() {
  return { first: getBarAtTick(loopRange.start).number, last: getBarAtTick(loopRange.end - 1).number };
}

function formatLoopRange() {
  const { first, last } = getLoopBars();
  return first === last ? `${first} 小節` : `${first}〜${last} 小節`;
}

function renderPlaybackOptions() {
  document.getElementById('speedButtons').innerHTML = PLAYBACK_SPEEDS.map(p =>
    `<button type="button" class="${p / 100 === playbackRate ? 'active' : ''}" onclick="setPlaybackSpeed(${p})">${p}%</button>`).join('');
  document.getElementById('btnLoop').setAttribute('aria-checked', String(loopEnabled));
  document.getElementById('loopRangeInputs').hidden = !loopEnabled;
  if (!loopEnabled) return;
  const { first, last } = getLoopBars();
  document.getElementById('loopFirstBar').value = first;
  document.getElementById('loopLastBar').value = last;
}

// ===== 再生 =====

function canStartPlayback() {
  if (isAudioDecoding) {
    alert("楽曲ファイルを読み込み中です。\n読み込みが完了してから再生してください。");
    return false;
  }
  return true;
}

// 楽曲がないときは、最後のノーツの 1 小節後で止める
function getPlaybackEndTime(startTick) {
  if (audioBuffer) return getAudioDuration();
  const lastTick = notes.reduce((max, n) => Math.max(max, n.type === 'slide' ? n.endTick : n.tick), startTick);
  return tickToTime(lastTick + BASE_TICKS) + audioOffset;
}

// 最後まで再生して止まった位置。動かさずにもう一度再生したら最初から
let playbackEndedScrollY = null;

let playbackOriginScrollY = null; // 再生を始めたときの位置。停止で戻す設定のときに使う

function playFromCurrent() {
  if (!canStartPlayback()) return;
  if (playbackEndedScrollY !== null && scrollY === playbackEndedScrollY) {
    playFromStart();
    return;
  }

  playbackOriginScrollY = scrollY;
  const tick = ((JUDGE_LINE_Y_OFFSET + scrollY) / getEffectiveBarHeight()) * BASE_TICKS;
  startPlaybackFrom(tick);
}

// ループ中は範囲の頭から
function playFromStart() {
  if (!canStartPlayback()) return;

  if (loopEnabled) {
    jumpToTick(loopRange.start);
    playbackOriginScrollY = scrollY;
    startPlayback(loopRange.start);
    return;
  }
  jumpToTick(0);
  playbackOriginScrollY = scrollY;
  startPlayback(0, BASE_TICKS); // 1 小節前から。曲頭までは先頭の BPM で画面だけ進む
}

// tick から再生する。ループ中に範囲の外なら範囲の頭から、曲頭より前なら前置きつき（最大 2 小節前）で始める
function startPlaybackFrom(tick) {
  if (loopEnabled && (tick < loopRange.start || tick >= loopRange.end)) startPlayback(loopRange.start);
  else if (tick < 0) startPlayback(0, Math.min(-tick, BASE_TICKS * 2));
  else startPlayback(tick);
}

// 速さやループを再生中に変えたとき、同じ位置から始め直す
function restartPlaybackAt(tick) {
  haltPlayback();
  startPlaybackFrom(tick);
}

let playbackEndTime = 0;
let playbackLoopStart = null; // ループ再生中なら、終わりに着いたとき戻る tick

// エラーがあっても再生できる。楽曲がなければノーツ音だけ鳴らす
function startPlayback(startTick, leadInTicks = 0) {
  playbackEndedScrollY = null;
  const leadInSec = tickToTime(leadInTicks) / playbackRate;
  playbackLeadInTicks = leadInTicks;
  const actx = getAudioContext();
  if (!actx) return;
  getNoteSoundBuffers(actx); // 鳴らすときに作ると遅れるので先に作る

  const loopEnd = loopEnabled ? loopRange.end : null;
  playbackLoopStart = loopEnabled ? loopRange.start : null;

  // 楽曲ファイル上の再生開始位置（秒）。楽曲の時刻を再生速度で割ると、実際にかかる時間になる
  const seekTime = tickToTime(startTick) + audioOffset;
  const startAt = actx.currentTime + PLAYBACK_START_DELAY + leadInSec; // 前置きの分だけ曲を遅らせる
  // 楽曲ファイルの 0 秒にあたる AudioContext の時刻
  playbackStartCtxTime = startAt - seekTime / playbackRate;
  playbackStartTick = startTick;
  playbackEndTime = loopEnd !== null ? tickToTime(loopEnd) + audioOffset : getPlaybackEndTime(startTick);

  if (audioBuffer) {
    // 開始位置が曲頭より前なら、その分遅らせて曲頭から鳴らす
    const offset = Math.max(0, seekTime);
    const when = startAt + Math.max(0, -seekTime) / playbackRate;
    const duration = playbackEndTime - offset; // ループの終わりでぴったり止める
    if (duration > 0) {
      musicSource = actx.createBufferSource();
      musicSource.buffer = audioBuffer;
      musicSource.playbackRate.value = playbackRate;
      musicSource.connect(musicGain);
      if (loopEnd !== null) musicSource.start(when, offset, duration);
      else musicSource.start(when, offset);
    }
  } else if (loadedAudioFileName) {
    showNotification('楽曲を読み込んでいないため、ノーツ音だけ再生します');
  }

  hitEventQueue = buildHitEvents(startTick, loopEnd !== null ? loopEnd : Infinity);
  hitEventIndex = 0;

  isPlaying = true;
  document.body.classList.add('playing-locked');

  document.getElementById('btnPlayCurrent').style.display = 'none';
  document.getElementById('btnPlayStart').style.display = 'none';
  document.getElementById('btnStop').style.display = 'block';

  scheduleHitSounds();
  hitScheduleTimer = setInterval(scheduleHitSounds, HITSOUND_SCHEDULE_INTERVAL_MS);
  animFrameId = requestAnimationFrame(updatePlayback);
}

function stopPlay() {
  haltPlayback();
  document.body.classList.remove('playing-locked');

  document.getElementById('btnPlayCurrent').style.display = 'block';
  document.getElementById('btnPlayStart').style.display = 'block';
  document.getElementById('btnStop').style.display = 'none';

  if (returnOnStop && playbackOriginScrollY !== null) {
    scrollY = clampScrollY(playbackOriginScrollY);
    draw();
  }
}

// 音と描画の更新だけを止める。keepTails ならすでに鳴り始めたノーツ音は最後まで鳴らす
function haltPlayback(keepTails = false) {
  isPlaying = false;
  playbackLeadInTicks = 0;
  clearInterval(hitScheduleTimer);
  hitScheduleTimer = null;
  if (musicSource) {
    try {
      musicSource.stop();
    } catch (err) {
      console.error('Failed to stop the music source.', err);
    }
    musicSource.disconnect();
    musicSource = null;
  }
  // 予約済みでまだ鳴っていない音も止める
  if (!keepTails) scheduledHitNodes.forEach(osc => {
    try {
      osc.stop();
    } catch (err) {
      console.error('Failed to stop a hit sound.', err);
    }
  });
  if (animFrameId) cancelAnimationFrame(animFrameId);
}

// fromTick から untilTick の手前までに鳴らす音
function buildHitEvents(fromTick, untilTick = Infinity) {
  const events = [];
  const push = (tick, type) => {
    if (tick >= fromTick && tick < untilTick) events.push({ time: tickToTime(tick) + audioOffset, type });
  };
  // 区間の途中から再生したら、再生位置から鳴らす
  const pushSustain = (startTick, endTick) => {
    if (endTick <= fromTick || startTick >= untilTick) return;
    const from = Math.max(startTick, fromTick);
    const time = tickToTime(from) + audioOffset;
    events.push({ time, type: 'slide_sustain', duration: tickToTime(Math.min(endTick, untilTick)) + audioOffset - time });
  };

  notes.forEach(n => {
    if (n.type === 'tap' || n.type === 'hold') {
      push(n.tick, n.type);
    } else if (n.type === 'slide') {
      const isBranchStartConnect = (n.parentId && n.parentMidId && n.branchType === 'end');
      const isBranchEndConnect = (n.parentId && n.parentMidId && n.branchType === 'start');

      if (!isBranchStartConnect && !n.startNoJudge) push(n.startTick, 'slide_start');
      if (n.intermediates) n.intermediates.forEach(m => { if (!m.noJudge) push(m.tick, 'slide_mid'); }); // 判定なしの中間は鳴らさない
      if (!isBranchEndConnect && !n.endNoJudge) push(n.endTick, 'slide_end');
      pushSustain(n.startTick, n.endTick);
    }
  });

  return events.sort((a, b) => a.time - b.time);
}

// 描画フレームを待たず、少し先までの音を AudioContext の時刻で予約する
function scheduleHitSounds() {
  if (!isPlaying || !audioCtx) return;

  const now = audioCtx.currentTime;
  const horizon = now + HITSOUND_LOOKAHEAD;
  while (hitEventIndex < hitEventQueue.length) {
    const ev = hitEventQueue[hitEventIndex];
    const when = playbackStartCtxTime + ev.time / playbackRate;
    if (when > horizon) break;
    // タブが裏に回るなどで大きく遅れた分は鳴らさない。継続音は残りの区間だけ鳴らす
    if (ev.type === 'slide_sustain') {
      const duration = ev.duration / playbackRate;
      if (when + duration > now) playSlideSustain(when, duration);
    } else if (when >= now - 0.05) {
      playHitSound(ev.type, when);
    }
    hitEventIndex++;
  }
}

// いまスピーカーから聞こえている、楽曲ファイル上の時刻（秒）
function getPlayingSongTime() {
  const latency = audioCtx.outputLatency || 0;
  return (audioCtx.currentTime - latency - playbackStartCtxTime) * playbackRate;
}

function getPlayingTick() {
  const chartTime = getPlayingSongTime() - audioOffset;
  return chartTime >= 0
    ? Math.max(playbackStartTick, timeToTick(chartTime))
    : Math.max(-playbackLeadInTicks, chartTime * getBpmTimeline()[0].bpm * 8); // 前置き中は曲頭より前
}

function updatePlayback() {
  if (!isPlaying) return;

  const songTime = getPlayingSongTime();
  const currentPlayTick = getPlayingTick();

  const effHeight = getEffectiveBarHeight();
  scrollY = clampScrollY((currentPlayTick / BASE_TICKS) * effHeight - JUDGE_LINE_Y_OFFSET);

  draw();

  if (songTime >= playbackEndTime && playbackLoopStart !== null) {
    haltPlayback(true);
    startPlayback(playbackLoopStart);
  } else if (songTime >= playbackEndTime) {
    stopPlay();
    playbackEndedScrollY = returnOnStop ? null : scrollY; // 次の再生は最初から
  } else {
    animFrameId = requestAnimationFrame(updatePlayback);
  }
}
