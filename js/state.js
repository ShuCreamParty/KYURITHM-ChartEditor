// 編集中の状態・譜面情報・自動保存・楽曲の保存・設定

let undoStack = [];
let redoStack = [];
let clipboardNotes = [];
const MAX_HISTORY = 20;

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
  // 旧バージョンで title に入っていた仮の値は楽曲名として扱わない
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
let playbackLeadInTicks = 0; // 最初から再生するときの前置き（tick）

function invalidateBpmCache() {
  cachedBpmTimeline = null;
}

function showNotification(message, duration = 3000) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'toast-message';

  const textSpan = document.createElement('span');
  textSpan.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.className = 'toast-close-btn';
  closeBtn.type = 'button';
  closeBtn.textContent = '×';

  let removed = false;
  let timer;
  const removeToast = (immediate = false) => {
    if (removed) return;
    removed = true;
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
  timer = setTimeout(removeToast, duration);
}

function updateAudioNameDisplays(fileName) {
  const sidebarText = document.getElementById('sidebarAudioName');
  if (sidebarText) {
    sidebarText.textContent = fileName || 'Select song';
    sidebarText.title = fileName || '';
    sidebarText.classList.toggle('empty', !fileName);
  }
  const removeBtn = document.getElementById('btnRemoveAudio');
  if (removeBtn) removeBtn.disabled = !fileName; // 楽曲がないときは外せない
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

// オートセーブ（設定の「エディタ」タブ）。OFF のときは保存（Ctrl+S）を押したときだけブラウザに保存する
let autoSaveEnabled = true;
let hasUnsavedChanges = false; // オートセーブ OFF で、まだ保存していない変更があるか

function triggerAutoSave() {
  if (!autoSaveEnabled) {
    hasUnsavedChanges = true;
    return;
  }
  writeChartBackup();
}

function writeChartBackup() {
  syncBranchNodes();
  hasUnsavedChanges = false;
  try {
    const payload = {
      meta: buildEditorMeta(),
      notes: notes
    };
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(payload));
  } catch (err) {
    console.error('Failed to save the chart backup.', err);
  }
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
        if (data.meta.split) document.getElementById('splitSelect').value = data.meta.split;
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

// mode: 'readonly' | 'readwrite'。run(store) が返したリクエストの結果を返す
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
    showNotification("楽曲をブラウザに保存できませんでした（容量不足の可能性があります）");
  }
}

async function clearAudioBackup() {
  try {
    await withAudioStore('readwrite', store => store.delete(AUDIO_BACKUP_KEY));
  } catch (err) {
    console.error('Failed to clear the audio backup.', err);
  }
}

// ページを開いたときに、前回読み込んだ楽曲を復元する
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
  // 復元を待っている間に楽曲が読み込まれた・削除された場合はそちらを優先する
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
    triggerAutoSave();
    draw();
    showNotification(`保存していた楽曲を復元しました: ${record.name}`);
  } catch (err) {
    console.error('Failed to decode the audio backup.', err);
  } finally {
    // 途中で別の楽曲の読み込みが始まっていたら、読み込み中の状態はそちらに任せる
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
  if (!confirm("読み込んでいる楽曲と、ブラウザに保存した楽曲を削除しますか？\n（譜面データは消えません）")) {
    return;
  }

  audioChangeSeq++;
  audioBuffer = null;
  audioSourceBlob = null;
  loadedAudioFileName = "";
  document.getElementById('audioFile').value = '';
  updateAudioNameDisplays("");
  await clearAudioBackup();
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
  if (!confirm("現在の譜面データ・楽曲および自動バックアップを破棄して初期化しますか？")) {
    return;
  }

  notes = [];
  selectedInfoList = [];
  clipboardNotes = [];
  undoStack = [];
  redoStack = [];
  chartMeta = createEmptyChartMeta();

  audioChangeSeq++;
  audioBuffer = null;
  audioSourceBlob = null;
  loadedAudioFileName = "";

  document.getElementById('audioFile').value = '';
  document.getElementById('jsonFileInput').value = '';
  document.getElementById('bpmInput').value = 120;
  document.getElementById('audioOffsetInput').value = 0;
  document.getElementById('splitSelect').value = '4';
  updateAudioNameDisplays("");

  try {
    localStorage.removeItem(AUTOSAVE_KEY);
  } catch (err) {
    console.error('Failed to clear localStorage backup.', err);
  }
  clearAudioBackup();

  invalidateBpmCache();
  updateAudioConfig();
  closeSettingsModal();
  jumpToTick(0);
  showNotification("譜面を初期化しました");
  logConsole("譜面を初期化しました");
}

function clampZoomPercent(value) {
  return Math.max(MIN_ZOOM_PERCENT, Math.min(MAX_ZOOM_PERCENT, Math.round(Number(value) || 100)));
}

// 譜面速度は譜面データではなく、このブラウザの表示設定として保存する。
// ページを開いたときと設定を変えたときに、ズームをこの値(%)にそろえる。
function loadEditorPrefs() {
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    applyExperimental(prefs.experimental === true);
    applyAutoSave(prefs.autoSave !== false); // 保存したことがなければ ON（今までと同じ動き）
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
      autoSave: autoSaveEnabled
    }));
  } catch (err) {
    console.error('Failed to save editor preferences.', err);
  }
}

// 試験的機能の ON/OFF を切り替えて保存する
function setExperimental(on) {
  applyExperimental(on);
  saveEditorPrefs();
  draw();
  showNotification(`試験的機能を ${on ? 'ON' : 'OFF'} にしました`);
}

function setAutoSave(on) {
  applyAutoSave(on);
  saveEditorPrefs();
  if (on) writeChartBackup(); // ON に戻したら、今の譜面をすぐ保存する
  showNotification(`オートセーブを ${on ? 'ON' : 'OFF'} にしました`);
}

function applyAutoSave(on) {
  autoSaveEnabled = on;
  const btn = document.getElementById('autoSaveToggle');
  if (btn) btn.setAttribute('aria-checked', String(on));
}

// オートセーブ OFF で保存していない変更があるときは、ページを閉じる前に確かめる
window.addEventListener('beforeunload', (e) => {
  if (autoSaveEnabled || !hasUnsavedChanges) return;
  e.preventDefault();
  e.returnValue = '';
});

// 状態とボタンの表示だけを変える（保存しない）
function applyExperimental(on) {
  experimentalEnabled = on;
  document.body.classList.toggle('experimental-on', on);
  const btn = document.getElementById('experimentalToggle');
  if (btn) {
    btn.setAttribute('aria-checked', String(on)); // トグルスイッチの見た目は CSS が aria-checked で切り替える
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
