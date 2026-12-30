// 編集中の状態・譜面情報・自動保存・楽曲の保存・設定

let undoStack = [];
let redoStack = [];
let clipboardNotes = [];
const MAX_HISTORY = 100;

let cmdHistory = [];
let cmdHistoryIndex = -1;
const MAX_COMMAND_HISTORY = 100;
const MAX_CONSOLE_LINES = 200;
let consoleLines = [];

let currentTool = null;
let notes = [];
let selectedInfoList = [];
let dragTarget = null;
let isPlaying = false;
let animFrameId = null;

let zoomY = 1.0;
let scrollY = 0;

let selectionBox = { active: false, startX: 0, startY: 0, currentX: 0, currentY: 0 };
let overlapErrorRects = [];
let errorListObjects = [];

let loadedAudioFileName = "";
let audioOffset = 0;

let chartMeta = createEmptyChartMeta();

function createEmptyChartMeta() {
  return { title: '', artist: '', difficulty: '', level: null, chartDesigner: '' };
}

function applyChartMeta(meta) {
  chartMeta = createEmptyChartMeta();
  if (!meta) return;
  // 旧版が title に入れていた仮の名前は楽曲名にしない
  const legacyPlaceholders = ['KYURITHM_Chart', 'KYURITHM_Chart_AutoSave', 'KYURITHM_Chart_Temp'];
  if (typeof meta.title === 'string' && !legacyPlaceholders.includes(meta.title)) {
    chartMeta.title = meta.title;
  }
  if (typeof meta.artist === 'string') chartMeta.artist = meta.artist;
  if (DIFFICULTIES.includes(meta.difficulty)) chartMeta.difficulty = meta.difficulty;
  const level = parseInt(meta.level);
  if (level >= MIN_LEVEL && level <= MAX_LEVEL) chartMeta.level = level;
  if (typeof meta.chartDesigner === 'string') chartMeta.chartDesigner = meta.chartDesigner;
}

let cachedBpmTimeline = null;
let playbackStartTick = 0;
let playbackLeadInTicks = 0;

// 譜面を変えたら呼ぶ。エラーも次の描画で調べ直す
function invalidateBpmCache() {
  cachedBpmTimeline = null;
  markChartChanged();
}

const shownToasts = new Map(); // 文 → 表示時間を延ばす関数

// 同じ文が出ている間は増やさず、表示時間だけ延ばす
function showNotification(message, duration = 3000) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  if (shownToasts.has(message)) {
    shownToasts.get(message)();
    return;
  }

  const toast = document.createElement('div');
  toast.className = 'toast-message';

  const textSpan = document.createElement('span');
  textSpan.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.className = 'toast-close-btn';
  closeBtn.type = 'button';
  closeBtn.textContent = '✕';

  let removed = false;
  let timer;
  const removeToast = (immediate = false) => {
    if (removed) return;
    removed = true;
    shownToasts.delete(message);
    clearTimeout(timer);
    if (immediate) {
      toast.remove();
      return;
    }
    toast.classList.remove('show');
    toast.addEventListener('transitionend', () => toast.remove(), { once: true });
  };

  closeBtn.addEventListener('click', () => removeToast(true));
  toast.appendChild(textSpan);
  toast.appendChild(closeBtn);
  container.appendChild(toast);

  requestAnimationFrame(() => toast.classList.add('show'));
  const extend = () => {
    clearTimeout(timer);
    timer = setTimeout(removeToast, duration);
  };
  extend();
  shownToasts.set(message, extend);
}

function updateAudioNameDisplays(fileName) {
  const sidebarText = document.getElementById('sidebarAudioName');
  if (sidebarText) {
    sidebarText.textContent = fileName || '楽曲を選択';
    sidebarText.title = fileName || '';
    sidebarText.classList.toggle('empty', !fileName);
  }
  const removeBtn = document.getElementById('btnRemoveAudio');
  if (removeBtn) removeBtn.disabled = !fileName;
}

function buildEditorMeta() {
  return {
    ...chartMeta,
    audioFileName: loadedAudioFileName,
    bpm: parseFloat(document.getElementById('bpmInput').value),
    offset: parseFloat(document.getElementById('audioOffsetInput').value),
    split: parseInt(document.getElementById('splitSelect').value)
  };
}

// ===== 自動保存 =====
// オートセーブ OFF のときは、保存（Ctrl+S）のときだけ書く
let autoSaveEnabled = true;
let hasUnsavedChanges = false;
let lastSaveFailed = false;

function renderSaveStatus() {
  const el = document.getElementById('saveStatus');
  const state = lastSaveFailed ? 'failed' : hasUnsavedChanges ? 'unsaved' : 'saved';
  el.className = `save-status ${state}`;
  el.textContent = { failed: '保存できません', unsaved: '未保存', saved: '保存済み' }[state];
  el.dataset.tooltip = state === 'failed' ? 'ブラウザに保存できない。「保存」でファイルに残す'
    : state === 'unsaved' ? 'オートセーブが OFF。「保存」で保存する' : 'ブラウザに保存済み';
}

function triggerAutoSave() {
  if (!autoSaveEnabled) {
    hasUnsavedChanges = true;
    renderSaveStatus();
    return;
  }
  writeChartBackup();
}

function writeChartBackup() {
  syncBranchNodes();
  try {
    const payload = {
      meta: buildEditorMeta(),
      notes: notes
    };
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(payload));
    hasUnsavedChanges = false;
    lastSaveFailed = false;
  } catch (err) {
    console.error('Failed to save the chart backup.', err);
    if (!lastSaveFailed) showNotification('ブラウザに保存できませんでした。「保存」でファイルに残してください', 6000);
    hasUnsavedChanges = true;
    lastSaveFailed = true;
  }
  renderSaveStatus();
}

function loadAutoSavedData() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data && data.notes && Array.isArray(data.notes) && data.notes.length > 0) {
      notes = data.notes;
      if (data.meta) {
        if (data.meta.bpm) document.getElementById('bpmInput').value = data.meta.bpm;
        if (data.meta.offset !== undefined) document.getElementById('audioOffsetInput').value = data.meta.offset;
        if (data.meta.split) setSplit(data.meta.split);
        if (data.meta.audioFileName) {
          loadedAudioFileName = data.meta.audioFileName;
          updateAudioNameDisplays(loadedAudioFileName);
        }
      }
      applyChartMeta(data.meta);
      updateAudioConfig();
      invalidateBpmCache();
      showNotification("自動バックアップから復元しました");
    }
  } catch (err) {
    console.error('Failed to restore the chart backup.', err);
  }
}

// ===== 楽曲の保存 =====
// 楽曲は大きいので localStorage ではなく IndexedDB に置く
function openAudioDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB is not supported by this browser.'));
      return;
    }
    const req = indexedDB.open(AUDIO_DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(AUDIO_STORE_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withAudioStore(mode, run) {
  const db = await openAudioDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE_NAME, mode);
      const req = run(tx.objectStore(AUDIO_STORE_NAME));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function saveAudioBackup(file) {
  try {
    await withAudioStore('readwrite', store => store.put({ name: file.name, blob: file }, AUDIO_BACKUP_KEY));
  } catch (err) {
    console.error('Failed to save the audio backup.', err);
    showNotification("楽曲をブラウザに保存できませんでした");
  }
}

async function clearAudioBackup() {
  try {
    await withAudioStore('readwrite', store => store.delete(AUDIO_BACKUP_KEY));
  } catch (err) {
    console.error('Failed to clear the audio backup.', err);
  }
}

async function loadAudioBackup() {
  const seq = audioChangeSeq;
  let record;
  try {
    record = await withAudioStore('readonly', store => store.get(AUDIO_BACKUP_KEY));
  } catch (err) {
    console.error('Failed to read the audio backup.', err);
    return;
  }
  if (!record || !record.blob) return;
  // 待っている間に楽曲が読み込まれた・削除されたら、そちらを優先する
  if (seq !== audioChangeSeq || isAudioDecoding) return;

  const actx = getAudioContext();
  if (!actx) return;

  isAudioDecoding = true;
  try {
    const decoded = await actx.decodeAudioData(await record.blob.arrayBuffer());
    if (seq !== audioChangeSeq) return;
    audioBuffer = decoded;
    audioSourceBlob = record.blob;
    loadedAudioFileName = record.name;
    updateAudioNameDisplays(loadedAudioFileName);
    markChartChanged();
    triggerAutoSave();
    draw();
    showNotification(`保存していた楽曲を復元しました: ${record.name}`);
  } catch (err) {
    console.error('Failed to decode the audio backup.', err);
  } finally {
    if (seq === audioChangeSeq) isAudioDecoding = false;
  }
}

async function removeAudio() {
  if (isAudioDecoding) return;
  if (!audioBuffer && !loadedAudioFileName) {
    await clearAudioBackup();
    showNotification("削除する楽曲はありません");
    return;
  }
  if (!confirm("楽曲データを削除しますか？\n（譜面データは消えません）")) {
    return;
  }

  audioChangeSeq++;
  audioBuffer = null;
  audioSourceBlob = null;
  loadedAudioFileName = "";
  document.getElementById('audioFile').value = '';
  updateAudioNameDisplays("");
  await clearAudioBackup();
  markChartChanged();
  triggerAutoSave();
  draw();
  showNotification("楽曲を削除しました");
}

function openSettingsModal() {
  if (isPlaying) return;
  document.getElementById('modal-settings-overlay').style.display = 'flex';
}

function closeSettingsModal() {
  document.getElementById('modal-settings-overlay').style.display = 'none';
}

function resetChart() {
  if (!confirm("現在の譜面データ・楽曲を破棄して初期化しますか？")) {
    return;
  }

  notes = [];
  selectedInfoList = [];
  clipboardNotes = [];
  undoStack = [];
  redoStack = [];
  pendingUndoSnapshot = null;
  chartMeta = createEmptyChartMeta();

  audioChangeSeq++;
  audioBuffer = null;
  audioSourceBlob = null;
  loadedAudioFileName = "";

  document.getElementById('audioFile').value = '';
  document.getElementById('jsonFileInput').value = '';
  document.getElementById('bpmInput').value = 120;
  document.getElementById('audioOffsetInput').value = 0;
  setSplit(4);
  updateAudioNameDisplays("");

  try {
    localStorage.removeItem(AUTOSAVE_KEY);
  } catch (err) {
    console.error('Failed to clear localStorage backup.', err);
  }
  clearAudioBackup();
  clearLoop();
  hasUnsavedChanges = false;
  lastSaveFailed = false;
  renderSaveStatus();

  invalidateBpmCache();
  updateAudioConfig();
  closeSettingsModal();
  jumpToTick(0);
  showNotification("譜面を初期化しました");
  logConsole("譜面を初期化しました");
}

// ===== 設定 =====
function clampZoomPercent(value) {
  return Math.max(MIN_ZOOM_PERCENT, Math.min(MAX_ZOOM_PERCENT, Math.round(Number(value) || 100)));
}

// 譜面速度・音量・ノーツ幅・見ていた位置は譜面ではなく、このブラウザの設定として保存する
let savedViewTick = null; // 前に見ていた位置。main.js が画面の大きさを決めた後に戻す

function loadEditorPrefs() {
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    applyExperimental(prefs.experimental === true);
    applyAutoSave(prefs.autoSave !== false);
    applyReturnOnStop(prefs.returnOnStop === true);
    if (Number.isFinite(prefs.audioVolume)) syncAudioVolume(prefs.audioVolume);
    if (Number.isFinite(prefs.hitsoundVolume)) syncHitSoundVolume(prefs.hitsoundVolume);
    if (Number.isFinite(prefs.noteWidth)) setNoteWidth(prefs.noteWidth);
    if (Number.isFinite(prefs.viewTick)) savedViewTick = prefs.viewTick;
    if (prefs.hiSpeedPercent !== undefined) {
      const percent = clampZoomPercent(prefs.hiSpeedPercent);
      document.getElementById('hiSpeedInput').value = percent;
      zoomY = percent / 100;
      document.getElementById('zoomLabel').value = percent;
    }
  } catch (err) {
    console.error('Failed to load editor preferences.', err);
  }
}

function saveEditorPrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({
      hiSpeedPercent: clampZoomPercent(document.getElementById('hiSpeedInput').value),
      experimental: experimentalEnabled,
      autoSave: autoSaveEnabled,
      returnOnStop: returnOnStop,
      audioVolume: Number(document.getElementById('audioVolume').value),
      hitsoundVolume: Number(document.getElementById('hitsoundVolume').value),
      noteWidth: noteWidth,
      viewTick: getCurrentJudgeTick()
    }));
  } catch (err) {
    console.error('Failed to save editor preferences.', err);
  }
}

function setExperimental(on) {
  applyExperimental(on);
  saveEditorPrefs();
  draw();
  showNotification(`試験的機能を ${on ? 'ON' : 'OFF'} にしました`);
}

function setAutoSave(on) {
  applyAutoSave(on);
  saveEditorPrefs();
  if (on) writeChartBackup();
  showNotification(`オートセーブを ${on ? 'ON' : 'OFF'} にしました`);
}

function applyAutoSave(on) {
  autoSaveEnabled = on;
  const btn = document.getElementById('autoSaveToggle');
  if (btn) btn.setAttribute('aria-checked', String(on));
}

// 停止したら、再生を始めた位置に戻すか
let returnOnStop = false;

function applyReturnOnStop(on) {
  returnOnStop = on;
  document.getElementById('returnOnStopToggle').setAttribute('aria-checked', String(on));
}

function setReturnOnStop(on) {
  applyReturnOnStop(on);
  saveEditorPrefs();
}

window.addEventListener('pagehide', saveEditorPrefs); // 見ていた位置を残す

// 音量はつまみを離したときに保存する。フォーカスも外し、Space での再生・停止に戻す
['audioVolume', 'audioVolumeNumber', 'hitsoundVolume', 'hitsoundVolumeNumber'].forEach(id => {
  const input = document.getElementById(id);
  input.addEventListener('change', saveEditorPrefs);
  if (input.type === 'range') input.addEventListener('pointerup', () => input.blur());
  else input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
});

window.addEventListener('beforeunload', (e) => {
  commitPendingUndo(); // 矢印キーで動かした直後の分も保存する
  if (!hasUnsavedChanges) return;
  e.preventDefault();
  e.returnValue = '';
});

function applyExperimental(on) {
  experimentalEnabled = on;
  document.body.classList.toggle('experimental-on', on);
  const btn = document.getElementById('experimentalToggle');
  if (btn) {
    btn.setAttribute('aria-checked', String(on));
  }
}

function setHiSpeed(value) {
  const percent = clampZoomPercent(value);
  document.getElementById('hiSpeedInput').value = percent;
  saveEditorPrefs();
  setZoomPercent(percent);
}

function getEffectiveBarHeight() {
  return BAR_HEIGHT * zoomY;
}
