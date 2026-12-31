// プレビュー: 編集中の譜面を、ゲームの WebGL 版でそのまま動かす
//
// ゲームは公開時に preview/ に入る。.github/workflows/pages.yml が Release の preview.zip を展開する。
// preview/manifest.json は Unity の「プレビューを書き出す」が作る:
//   { "version": ゲームの版, "chartFormat": 譜面形式の版, "totalBytes": 合計の大きさ,
//     "playbackSpeed": 再生速度を変えられるゲームなら true,
//     "loaderUrl", "dataUrl", "frameworkUrl", "codeUrl": preview/ から見た Unity のファイルの場所 }
//
// ゲームとのやりとり。変えたらゲーム側の PreviewBridge も直す
//   エディタ → ゲーム: unityInstance.SendMessage('PreviewBridge', 'StartPreview', JSON) ／ 'StopPreview' ／ 'PausePreview' ／ 'ResumePreview' ／ 'SetPreviewSpeed'（'25'〜'100'。流したまま変える）。JSON と速さ以外は ''
//     JSON = { chart: 書き出しと同じ譜面, audioUrl: 楽曲の blob URL, audioName: 楽曲のファイル名で、拡張子から音源の種類を決める,
//              startTick, leadInTicks, settings: settings.js の getPreviewGameSettings }
//     曲と小節線は startTick の leadInTicks 手前から流れ、ノーツは startTick より後ろだけ出る
//   ゲーム → エディタ: window.kyurithmPreview.onEvent(type, json)
//     ready: 指示を受け付けられる ／ position: { tick } いまの位置 ／ ended: 曲が終わった

const PREVIEW_BASE = 'preview/';
const PREVIEW_CHART_FORMAT = 2; // 譜面形式の版。譜面の形をゲームと一緒に変えたら上げる。manifest の chartFormat と比べる
const PREVIEW_LOADED_KEY = 'kyurithm_preview_loaded_version'; // 読み込み済みのゲームの版。初回と更新後だけ案内を出す
const PREVIEW_LEAD_IN_TICKS = BASE_TICKS * 2; // 開始位置の2小節手前から曲を流す（遅い速さでは1小節）

let previewManifest = null;     // 読めた manifest。なければ null
let previewManifestError = '';  // manifest が読めなかった理由。画面に出す
let unityInstance = null;       // 読み込んだゲーム。閉じても残し、次からはすぐ開く
let unityLoading = null;        // 読み込み中の Promise
let unityReady = false;         // ゲームの PreviewBridge が指示を受け付けられるか
let pendingPreviewRequest = null; // ready の前に開始したときの指示。ready で送る
let lastPreviewRequest = null;  // 「もう一度」用
let previewAudioUrl = null;
let previewLastTick = null;     // ゲームから届いたいまの位置。閉じたらエディタをここへ動かす
let previewOpen = false;
let previewPaused = false;

function isPreviewOpen() {
  return previewOpen;
}

function isPreviewStartOpen() {
  return document.getElementById('modal-preview-start-overlay').style.display === 'flex';
}

async function fetchPreviewManifest() {
  try {
    const res = await fetch(PREVIEW_BASE + 'manifest.json', { cache: 'no-cache' });
    if (res.status === 404) throw new Error('not-found');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    previewManifest = await res.json();
    previewManifestError = '';
  } catch (err) {
    previewManifest = null;
    previewManifestError = err.message === 'not-found'
      ? 'プレビュー用のゲームがまだ公開されていません。'
      : `プレビュー用のゲームの情報を読めませんでした: ${err.message}`;
  }
  return previewManifest;
}

// この版のゲームをこのブラウザでまだ読み込んでいないか。初回とゲームの更新後
function isFirstPreviewLoad() {
  if (unityInstance || !previewManifest) return false;
  return localStorage.getItem(PREVIEW_LOADED_KEY) !== String(previewManifest.version);
}

// プレビューボタン
async function openPreview() {
  if (isPlaying) stopPlay();
  if (!canStartPlayback()) return;
  if (!audioBuffer) {
    alert("楽曲ファイルが設定されていません。\n右サイドバーの「楽曲を選択」から選んでください。");
    return;
  }
  if (errorListObjects.length > 0) {
    alert("譜面にエラーがあるためプレビューできません。\n右サイドバーのエラーリストをご確認ください。");
    return;
  }
  if (!audioSourceBlob) {
    alert("プレビューには楽曲ファイルが必要です。楽曲ファイルを読み直してください。");
    return;
  }
  if (!unityInstance) await fetchPreviewManifest();
  const firstLoad = isFirstPreviewLoad();
  // 初回の読み込みは時間がかかるので、設定で「表示しない」にしていても確認を出す
  if (previewSettings.askBeforeStart || firstLoad || !previewManifest) {
    showPreviewStart(firstLoad);
  } else {
    startPreview();
  }
}

function showPreviewStart(firstLoad) {
  const notice = document.getElementById('previewLoadNotice');
  const startBtn = document.getElementById('previewStartButton');
  const messages = [];
  if (!previewManifest && !unityInstance) {
    messages.push(`<div class="notice-error">${previewManifestError}<br>GitHub の Releases に preview.zip を上げると使えるようになります。</div>`);
  } else {
    if (firstLoad) {
      const mb = previewManifest.totalBytes ? `約 ${Math.ceil(previewManifest.totalBytes / 1048576)} MB の` : '';
      messages.push(`<div class="notice-info">初回は${mb}ゲームの読み込みに時間がかかります。</div>`);
    }
    if (previewManifest && !previewManifest.playbackSpeed && previewSettings.speedPercent !== 100) {
      messages.push('<div class="notice-warn">公開中のゲームはまだ再生速度を変えられないため、100% で流れます。</div>');
    }
    if (previewManifest && previewManifest.chartFormat !== PREVIEW_CHART_FORMAT) {
      messages.push(`<div class="notice-warn">ゲームの譜面形式（${previewManifest.chartFormat}）がエディタ（${PREVIEW_CHART_FORMAT}）と違います。正しく表示されないことがあります。</div>`);
    }
  }
  notice.innerHTML = messages.join('');
  startBtn.disabled = !previewManifest && !unityInstance;
  document.getElementById('previewSkipCheck').checked = !previewSettings.askBeforeStart;
  renderPreviewSettings();
  document.getElementById('modal-preview-start-overlay').style.display = 'flex';
}

function closePreviewStart() {
  document.getElementById('modal-preview-start-overlay').style.display = 'none';
}

function confirmPreviewStart() {
  if (document.getElementById('previewStartButton').disabled) return;
  setPreviewAskBeforeStart(!document.getElementById('previewSkipCheck').checked);
  closePreviewStart();
  startPreview();
}

// いまの判定線の tick。曲頭より手前なら 0
function getCurrentJudgeTick() {
  return Math.max(0, ((JUDGE_LINE_Y_OFFSET + scrollY) / getEffectiveBarHeight()) * BASE_TICKS);
}

// 遅い速さでは待ち時間が長くなるので、手前の小節を 1 つに減らす
function getPreviewLeadInTicks() {
  return previewSettings.speedPercent <= 50 ? BASE_TICKS : PREVIEW_LEAD_IN_TICKS;
}

function buildPreviewRequest() {
  if (previewAudioUrl) URL.revokeObjectURL(previewAudioUrl);
  previewAudioUrl = URL.createObjectURL(audioSourceBlob);
  return {
    chart: buildChartData(),
    audioUrl: previewAudioUrl,
    audioName: loadedAudioFileName,
    startTick: previewSettings.startFrom === 'start' ? 0 : Math.floor(getCurrentJudgeTick()),
    leadInTicks: getPreviewLeadInTicks(),
    settings: getPreviewGameSettings()
  };
}

function previewModeText() {
  return previewSettings.mode === 'play' ? `テストプレイ　${keyBindingSummary()}` : 'オート';
}

async function startPreview() {
  const request = buildPreviewRequest();
  lastPreviewRequest = request;
  previewLastTick = null;
  setPreviewPaused(false);
  showPreviewOverlay();
  setPreviewStatus(previewModeText());
  try {
    await ensureUnity();
  } catch (err) {
    console.error('Failed to load the preview game.', err);
    showPreviewMessage(`ゲームを読み込めませんでした。<br><small>${String(err && err.message || err)}</small>`);
    return;
  }
  sendPreviewRequest(request);
}

function restartPreview() {
  if (!lastPreviewRequest) return;
  previewLastTick = null;
  setPreviewPaused(false);
  setPreviewStatus(previewModeText());
  lastPreviewRequest.settings.speedPercent = previewSettings.speedPercent; // 途中で変えた速さのまま始める
  lastPreviewRequest.leadInTicks = getPreviewLeadInTicks();
  sendPreviewRequest(lastPreviewRequest);
}

// ===== 再生速度 =====
function setPreviewSpeed(percent) {
  setPreviewSetting('speedPercent', percent);
  if (pendingPreviewRequest) pendingPreviewRequest.settings.speedPercent = percent; // まだ送っていない指示
  else if (unityInstance && unityReady) unityInstance.SendMessage('PreviewBridge', 'SetPreviewSpeed', String(percent));
  document.getElementById('previewCanvas').focus(); // テストプレイのキーをゲームに届ける
}

function renderPreviewSpeed() {
  const supported = !!(previewManifest && previewManifest.playbackSpeed);
  document.getElementById('previewSpeedButtons').innerHTML = getPreviewSettingDef('speedPercent').options.map(([v, text]) =>
    `<button type="button" class="${v === (supported ? previewSettings.speedPercent : 100) ? 'active' : ''}" ${supported ? '' : 'disabled'}
      onclick="setPreviewSpeed(${v})">${text}</button>`).join('');
}

// 一時停止と再開。ゲームはシーンを読み直すと動き出すので、始め直すときは止めていない状態に戻す
function togglePreviewPause() {
  if (!unityInstance || !unityReady || !lastPreviewRequest) return;
  setPreviewPaused(!previewPaused);
  unityInstance.SendMessage('PreviewBridge', previewPaused ? 'PausePreview' : 'ResumePreview', '');
}

function setPreviewPaused(paused) {
  previewPaused = paused;
  document.getElementById('previewPauseButton').textContent = paused ? '再開' : '一時停止';
  document.getElementById('preview-overlay').classList.toggle('paused', paused);
}

// テストプレイで Space をレーンに割り当てているときは、Space で止めない
function isPreviewPauseKey(e) {
  if (e.code !== 'Space' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return false;
  return !(previewSettings.mode === 'play' && currentKeyCodes().includes('Space'));
}

function sendPreviewRequest(request) {
  if (!unityInstance) return;
  if (!unityReady) {
    pendingPreviewRequest = request; // ゲームの準備ができたら送る
    showPreviewMessage('ゲームの準備をしています…');
    return;
  }
  hidePreviewMessage();
  unityInstance.SendMessage('PreviewBridge', 'StartPreview', JSON.stringify(request));
}

function closePreview() {
  if (!previewOpen) return;
  if (unityInstance && unityReady) unityInstance.SendMessage('PreviewBridge', 'StopPreview', '');
  pendingPreviewRequest = null;
  previewOpen = false;
  document.getElementById('preview-overlay').classList.remove('open');
  if (previewLastTick !== null) jumpToTick(clampToAudioEnd(Math.max(0, previewLastTick))); // ゲームで止めた位置へ
}

// 曲の終わりより先へは戻さない
function clampToAudioEnd(tick) {
  if (!audioBuffer) return tick;
  return Math.min(tick, timeToTick(Math.max(0, getAudioDuration() - audioOffset)));
}

// ===== ゲームの読み込み =====
function ensureUnity() {
  if (unityInstance) return Promise.resolve(unityInstance);
  if (unityLoading) return unityLoading;
  if (!previewManifest) return Promise.reject(new Error(previewManifestError || 'manifest がありません'));

  const m = previewManifest;
  setPreviewLoading(0);
  unityLoading = loadScript(PREVIEW_BASE + m.loaderUrl)
    .then(() => createUnityInstance(document.getElementById('previewCanvas'), {
      dataUrl: PREVIEW_BASE + m.dataUrl,
      frameworkUrl: PREVIEW_BASE + m.frameworkUrl,
      codeUrl: PREVIEW_BASE + m.codeUrl,
      streamingAssetsUrl: PREVIEW_BASE + 'StreamingAssets',
      companyName: 'KYURITHM',
      productName: 'KYURITHM Preview',
      productVersion: String(m.version)
    }, progress => setPreviewLoading(progress)))
    .then(instance => {
      unityInstance = instance;
      localStorage.setItem(PREVIEW_LOADED_KEY, String(m.version));
      document.getElementById('previewLoading').style.display = 'none';
      return instance;
    })
    .catch(err => {
      document.getElementById('previewLoading').style.display = 'none';
      throw err;
    })
    .finally(() => { unityLoading = null; });
  return unityLoading;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`${src} を読み込めませんでした`));
    document.body.appendChild(script);
  });
}

// ゲーム側の .jslib から呼ばれる
window.kyurithmPreview = {
  onEvent(type, json) {
    let data = {};
    try { data = json ? JSON.parse(json) : {}; } catch (err) { console.warn('Bad preview event data.', json); }
    if (type === 'ready') {
      unityReady = true;
      if (pendingPreviewRequest && previewOpen) {
        const request = pendingPreviewRequest;
        pendingPreviewRequest = null;
        sendPreviewRequest(request);
      }
    } else if (type === 'position') {
      previewLastTick = data.tick;
      setPreviewBarNumber(data.tick);
    } else if (type === 'ended') {
      setPreviewStatus('曲が終わりました。Shift+R でもう一度、Esc で戻る');
    }
  }
};

// ===== 画面 =====
function showPreviewOverlay() {
  previewOpen = true;
  hidePreviewMessage();
  setPreviewBarNumber(null);
  renderPreviewSpeed();
  document.getElementById('preview-overlay').classList.add('open');
  document.getElementById('previewCanvas').focus();
}

function setPreviewStatus(text) {
  document.getElementById('previewStatus').textContent = text;
}

// いま判定線にある小節。曲頭より手前は 0, -1, … と数える
function setPreviewBarNumber(tick) {
  const el = document.getElementById('previewBarNumber');
  if (typeof tick !== 'number') { el.textContent = ''; return; }
  const bar = tick < 0 ? Math.floor(tick / BASE_TICKS) + 1 : getBarAtTick(tick).number;
  el.innerHTML = `<small>小節</small>${bar}`;
}

function setPreviewLoading(progress) {
  const percent = Math.round(progress * 100);
  document.getElementById('previewLoading').style.display = 'flex';
  document.getElementById('previewLoadingText').textContent = `ゲームを読み込み中… ${percent}%`;
  document.getElementById('previewProgressBar').style.width = `${percent}%`;
}

function showPreviewMessage(html) {
  const el = document.getElementById('previewMessage');
  el.innerHTML = html;
  el.style.display = 'flex';
}

function hidePreviewMessage() {
  document.getElementById('previewMessage').style.display = 'none';
}

// プレビュー中と開始前の画面のキー操作。ゲームにもキーを届けるため、伝わるのは止めない
window.addEventListener('keydown', (e) => {
  if (isPreviewStartOpen()) {
    if (e.key === 'Escape') closePreviewStart();
    else if (e.key === 'Enter') { e.preventDefault(); confirmPreviewStart(); }
    return;
  }
  if (!previewOpen) return;
  if (e.key === 'Escape') closePreview();
  // 16 分割では R がレーンのキーなので、Shift+R だけでやり直す
  else if (isPreviewRetryKey(e) && !e.repeat) restartPreview();
  else if (isPreviewPauseKey(e) && !e.repeat) { e.preventDefault(); togglePreviewPause(); }
});
