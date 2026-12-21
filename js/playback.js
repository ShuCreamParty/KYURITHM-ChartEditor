// 再生・ノーツ音の予約

function canStartPlayback() {
  if (isAudioDecoding) {
    alert("楽曲ファイルを読み込み中です。\n読み込みが完了してから再生してください。");
    return false;
  }
  if (!audioBuffer) {
    alert("楽曲ファイルが設定されていません。\n右上の「Select song」から楽曲を選んでください（ドロップでも読み込めます）。");
    return false;
  }
  if (errorListObjects.length > 0) {
    alert("譜面にエラーがあるため再生できません。\n右サイドバーのエラーリストをご確認ください。");
    return false;
  }
  return true;
}

// 最後まで再生して自動で止まったときの表示位置。そこから動かさずにもう一度再生したら、最初から再生する
let playbackEndedScrollY = null;
const PLAYBACK_END_TAIL_SEC = 1.0; // 音が鳴り終わってから自動で止めるまで

// 楽曲の音が実際に鳴り終わる時刻（秒）。ファイルの最後に無音があると、ファイルの長さまで待つと「止まらない」ように見えるため
const audibleEndCache = new WeakMap();
function getAudibleEndSec() {
  if (!audioBuffer) return null;
  if (audibleEndCache.has(audioBuffer)) return audibleEndCache.get(audioBuffer);
  const THRESHOLD = 0.003; // これより小さい音は無音とみなす（約 -50dB）
  let lastIndex = 0;
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    const data = audioBuffer.getChannelData(ch);
    for (let i = data.length - 1; i > lastIndex; i--) {
      if (Math.abs(data[i]) > THRESHOLD) { lastIndex = i; break; }
    }
  }
  const sec = lastIndex > 0 ? lastIndex / audioBuffer.sampleRate : audioBuffer.duration;
  audibleEndCache.set(audioBuffer, sec);
  return sec;
}

// 再生を押したとき、最初から再生にするか（最後まで再生して止まったまま／判定線が曲の終わりより後ろ）
function shouldRestartFromTop(judgeTick) {
  if (playbackEndedScrollY !== null && Math.abs(scrollY - playbackEndedScrollY) < 2) return true;
  const end = getAudibleEndSec();
  return end !== null && judgeTick > 0 && tickToTime(judgeTick) + audioOffset >= end;
}

function playFromCurrent() {
  if (!canStartPlayback()) return;

  const effHeight = getEffectiveBarHeight();
  const currentJudgeTick = ((JUDGE_LINE_Y_OFFSET + scrollY) / effHeight) * BASE_TICKS;
  if (shouldRestartFromTop(currentJudgeTick)) {
    playFromStart();
  } else if (currentJudgeTick < 0) {
    startPlayback(0, Math.min(-currentJudgeTick, BASE_TICKS * 2)); // 曲頭より手前にスクロールしていたら、その位置から前置きつきで再生（2小節より前なら2小節前から）
  } else {
    startPlayback(currentJudgeTick);
  }
}

function playFromStart() {
  if (!canStartPlayback()) return;

  jumpToTick(0);
  startPlayback(0, BASE_TICKS); // 最初から再生するときは 1 小節手前から始める（曲頭より前は音を鳴らさず、先頭の BPM で画面だけ進む）
}

function startPlayback(startTick, leadInTicks = 0) {
  playbackEndedScrollY = null;
  const leadInSec = tickToTime(leadInTicks);
  playbackLeadInTicks = leadInTicks;
  const actx = getAudioContext();
  if (!actx) return;
  getNoteSoundBuffers(actx); // ノーツ音は再生を始める前に作っておく（鳴らす時刻に作ると遅れるため）

  // 楽曲ファイル上の再生開始位置 (秒)
  const seekTime = tickToTime(startTick) + audioOffset;
  const startAt = actx.currentTime + PLAYBACK_START_DELAY + leadInSec; // 前置きの分だけ曲の開始を遅らせる
  // 楽曲ファイルの 0 秒地点に相当する AudioContext 上の時刻
  playbackStartCtxTime = startAt - seekTime;
  playbackStartTick = startTick;

  musicSource = actx.createBufferSource();
  musicSource.buffer = audioBuffer;
  musicSource.connect(musicGain);
  if (seekTime >= 0) {
    musicSource.start(startAt, seekTime);
  } else {
    // オフセットが負で開始位置が曲頭より前になる場合は、その分だけ遅らせて曲頭から鳴らす
    musicSource.start(startAt - seekTime, 0);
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
  // 予約済みでまだ鳴っていない効果音も止める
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
  // 区間の途中から再生した場合は、再生開始位置から鳴らし始める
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

      if (!isBranchStartConnect) push(n.startTick, 'slide_start');
      if (n.intermediates) n.intermediates.forEach(m => { if (!m.noJudge) push(m.tick, 'slide_mid'); });//判定なしの中間は鳴らさない
      if (!isBranchEndConnect) push(n.endTick, 'slide_end');
      pushSustain(n.startTick, n.endTick);
    }
  });

  return events.sort((a, b) => a.time - b.time);
}

// 描画フレームを待たず、少し先までの効果音を AudioContext 上の正確な時刻で予約する
function scheduleHitSounds() {
  if (!isPlaying || !audioCtx) return;

  const now = audioCtx.currentTime;
  const horizon = now + HITSOUND_LOOKAHEAD;
  while (hitEventIndex < hitEventQueue.length) {
    const ev = hitEventQueue[hitEventIndex];
    const when = playbackStartCtxTime + ev.time;
    if (when > horizon) break;
    // タブが裏に回るなどして予約が大きく遅れた分は鳴らさない
    // (スライド中の持続音は、まだ区間が残っていれば残りの分だけ鳴らす)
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

  // 画面表示は実際にスピーカーから聞こえている位置に合わせる
  const latency = audioCtx.outputLatency || 0;
  const songTime = audioCtx.currentTime - latency - playbackStartCtxTime;
  const chartTime = songTime - audioOffset;
  const currentPlayTick = chartTime >= 0
    ? Math.max(playbackStartTick, timeToTick(chartTime))
    : Math.max(-playbackLeadInTicks, chartTime * getBpmTimeline()[0].bpm * 8); // 前置き中は曲頭より前の位置

  const effHeight = getEffectiveBarHeight();
  scrollY = clampScrollY((currentPlayTick / BASE_TICKS) * effHeight - JUDGE_LINE_Y_OFFSET);

  draw();

  if (songTime >= Math.min(getAudioDuration(), getAudibleEndSec() + PLAYBACK_END_TAIL_SEC)) {
    stopPlay();
    playbackEndedScrollY = scrollY; // 次の再生は最初から
  } else {
    animFrameId = requestAnimationFrame(updatePlayback);
  }
}
