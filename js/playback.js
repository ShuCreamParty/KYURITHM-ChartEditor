// 再生とノーツ音の予約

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

function playFromCurrent() {
  if (!canStartPlayback()) return;
  if (playbackEndedScrollY !== null && scrollY === playbackEndedScrollY) {
    playFromStart();
    return;
  }

  const effHeight = getEffectiveBarHeight();
  const currentJudgeTick = ((JUDGE_LINE_Y_OFFSET + scrollY) / effHeight) * BASE_TICKS;
  if (currentJudgeTick < 0) {
    startPlayback(0, Math.min(-currentJudgeTick, BASE_TICKS * 2)); // 曲頭より前なら、そこから前置きつきで再生。最大 2 小節前
  } else {
    startPlayback(currentJudgeTick);
  }
}

function playFromStart() {
  if (!canStartPlayback()) return;

  jumpToTick(0);
  startPlayback(0, BASE_TICKS); // 1 小節前から。曲頭までは先頭の BPM で画面だけ進む
}

let playbackEndTime = 0;

// エラーがあっても再生できる。楽曲がなければノーツ音だけ鳴らす
function startPlayback(startTick, leadInTicks = 0) {
  playbackEndedScrollY = null;
  const leadInSec = tickToTime(leadInTicks);
  playbackLeadInTicks = leadInTicks;
  const actx = getAudioContext();
  if (!actx) return;
  getNoteSoundBuffers(actx); // 鳴らすときに作ると遅れるので先に作る

  // 楽曲ファイル上の再生開始位置（秒）
  const seekTime = tickToTime(startTick) + audioOffset;
  const startAt = actx.currentTime + PLAYBACK_START_DELAY + leadInSec; // 前置きの分だけ曲を遅らせる
  // 楽曲ファイルの 0 秒にあたる AudioContext の時刻
  playbackStartCtxTime = startAt - seekTime;
  playbackStartTick = startTick;
  playbackEndTime = getPlaybackEndTime(startTick);

  if (audioBuffer) {
    musicSource = actx.createBufferSource();
    musicSource.buffer = audioBuffer;
    musicSource.connect(musicGain);
    if (seekTime >= 0) {
      musicSource.start(startAt, seekTime);
    } else {
      // 開始位置が曲頭より前なら、その分遅らせて曲頭から鳴らす
      musicSource.start(startAt - seekTime, 0);
    }
  } else if (loadedAudioFileName) {
    showNotification('楽曲を読み込んでいないため、ノーツ音だけ再生します');
  }

  hitEventQueue = buildHitEvents(startTick);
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
  isPlaying = false;
  playbackLeadInTicks = 0;
  document.body.classList.remove('playing-locked');

  document.getElementById('btnPlayCurrent').style.display = 'block';
  document.getElementById('btnPlayStart').style.display = 'block';
  document.getElementById('btnStop').style.display = 'none';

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
  scheduledHitNodes.forEach(osc => {
    try {
      osc.stop();
    } catch (err) {
      console.error('Failed to stop a hit sound.', err);
    }
  });
  if (animFrameId) cancelAnimationFrame(animFrameId);
}

function buildHitEvents(fromTick) {
  const events = [];
  const push = (tick, type) => {
    if (tick >= fromTick) events.push({ time: tickToTime(tick) + audioOffset, type });
  };
  // 区間の途中から再生したら、再生位置から鳴らす
  const pushSustain = (startTick, endTick) => {
    if (endTick <= fromTick) return;
    const from = Math.max(startTick, fromTick);
    const time = tickToTime(from) + audioOffset;
    events.push({ time, type: 'slide_sustain', duration: tickToTime(endTick) + audioOffset - time });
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
    const when = playbackStartCtxTime + ev.time;
    if (when > horizon) break;
    // タブが裏に回るなどで大きく遅れた分は鳴らさない。継続音は残りの区間だけ鳴らす
    if (ev.type === 'slide_sustain') {
      if (when + ev.duration > now) playSlideSustain(when, ev.duration);
    } else if (when >= now - 0.05) {
      playHitSound(ev.type, when);
    }
    hitEventIndex++;
  }
}

function updatePlayback() {
  if (!isPlaying) return;

  // 表示はスピーカーから聞こえている位置に合わせる
  const latency = audioCtx.outputLatency || 0;
  const songTime = audioCtx.currentTime - latency - playbackStartCtxTime;
  const chartTime = songTime - audioOffset;
  const currentPlayTick = chartTime >= 0
    ? Math.max(playbackStartTick, timeToTick(chartTime))
    : Math.max(-playbackLeadInTicks, chartTime * getBpmTimeline()[0].bpm * 8); // 前置き中は曲頭より前

  const effHeight = getEffectiveBarHeight();
  scrollY = clampScrollY((currentPlayTick / BASE_TICKS) * effHeight - JUDGE_LINE_Y_OFFSET);

  draw();

  if (songTime >= playbackEndTime) {
    stopPlay();
    playbackEndedScrollY = scrollY; // 次の再生は最初から
  } else {
    animFrameId = requestAnimationFrame(updatePlayback);
  }
}
