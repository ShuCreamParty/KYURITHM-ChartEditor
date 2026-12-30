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
const DEFAULT_LOOP_BARS = 4;
let loopRange = null; // { start, end }（tick）
let loopEnabled = false;

function clearLoop() {
  loopRange = null;
  loopEnabled = false;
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

// 範囲がないまま ON にしたら、選択中のノーツのある小節か、いまの位置から 4 小節にする
function createDefaultLoopRange() {
  const selected = selectedInfoList.map(s => s.note);
  const from = selected.length > 0 ? Math.min(...selected.map(n => getNoteHead(n).tick)) : getCurrentJudgeTick();
  const start = getBarAtTick(from).start;
  if (selected.length === 0) return { start, end: getBarHeadAfter(start, DEFAULT_LOOP_BARS) };
  return { start, end: getBarHeadAfter(Math.max(...selected.map(n => n.type === 'slide' ? n.endTick : n.tick)), 1) };
}

function toggleLoop() {
  const tick = isPlaying ? getPlayingTick() : null;
  if (!loopEnabled && !loopRange) loopRange = createDefaultLoopRange();
  loopEnabled = !loopEnabled;
  applyLoopChange(tick);
}

// いまの判定線の位置を範囲の始まり・終わりにする。前後が逆になるときは反対側を 1 小節分ずらす
function setLoopPoint(edge) {
  const playingTick = isPlaying ? getPlayingTick() : null;
  const tick = snapTick(Math.max(0, playingTick !== null ? playingTick : getCurrentJudgeTick()), getSnapStep());
  const range = loopRange || { start: 0, end: 0 };
  if (edge === 'start') {
    loopRange = { start: tick, end: range.end > tick ? range.end : getBarHeadAfter(tick, 1) };
  } else {
    if (tick <= 0) return;
    loopRange = { start: loopRange && range.start < tick ? range.start : Math.max(0, tick - BASE_TICKS), end: tick };
  }
  loopEnabled = true;
  applyLoopChange(playingTick);
}

function applyLoopChange(playingTick) {
  renderPlaybackOptions();
  if (playingTick !== null) restartPlaybackAt(playingTick);
  else draw();
}

function renderPlaybackOptions() {
  document.getElementById('speedButtons').innerHTML = PLAYBACK_SPEEDS.map(p =>
    `<button type="button" class="${p / 100 === playbackRate ? 'active' : ''}" onclick="setPlaybackSpeed(${p})">${p}%</button>`).join('');
  const btn = document.getElementById('btnLoop');
  btn.setAttribute('aria-pressed', String(loopEnabled));
  btn.dataset.tooltip = loopRange
    ? `ループ（L） ${formatBarBeat(loopRange.start)} 〜 ${formatBarBeat(loopRange.end)}`
    : 'ループ（L） 選択中のノーツか、今の位置から 4 小節';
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
