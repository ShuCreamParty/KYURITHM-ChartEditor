// 設定画面のタブと、プレビュー（ゲームの WebGL 版）の設定

function selectSettingsTab(name) {
  document.querySelectorAll('.settings-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.settings-panel').forEach(p => p.classList.toggle('active', p.dataset.panel === name));
}

// ===== プレビューの設定 =====
// 項目・範囲・刻み・初期値はゲームの選曲画面の設定（MusicSelectManager）と PlayPreset.Beginner に合わせる。
// ゲームの設定を増やしたら、ここと、ゲーム側でプレビューの設定を受け取る所にも足す
//   kind: 'steps'（刻みボタン。steps は刻みの小さい順）/ 'choice'（選択肢 options: [値, 表示]）
//   group: 'basic'（開始前の画面と「プレビュー」タブ）/ 'input'（「プレビュー」タブのキー設定）/ 'view'（「プレビュー表示」タブ）
//   tip: 補足。画面には出さず、ラベル横の「?」のツールチップで見せる（必要な項目だけ）
//   ON/OFF だけの項目（options: ON_OFF）はトグルスイッチ、それ以外の選択肢はセグメントで出す
const PREVIEW_SETTINGS_KEY = 'kyurithm_preview_settings';
const ON_OFF = [[true, 'ON'], [false, 'OFF']];
const PREVIEW_SETTING_DEFS = [
  { key: 'mode', label: 'モード', group: 'basic', kind: 'choice', def: 'auto',
    options: [['auto', 'オート'], ['play', 'テストプレイ']], tip: 'テストプレイのキーは下の「キー」で変える。やり直しは Shift+R' },
  { key: 'startFrom', label: '開始位置', group: 'basic', kind: 'choice', def: 'current',
    options: [['current', '今の位置'], ['start', '曲の最初']], tip: '選んだ位置の2小節手前から始まる' },
  { key: 'hiSpeed', label: 'ノーツの速さ', group: 'basic', kind: 'steps', def: 5, min: 1, max: 10, steps: [0.1, 1], digits: 1 },
  { key: 'songOffsetMs', label: '楽曲タイミング', group: 'basic', kind: 'steps', def: 0, min: -200, max: 200, steps: [1, 10],
    unit: 'ms', sign: true, tip: '曲とノーツのずれを直す。音が遅れて聞こえるなら +' },
  { key: 'judgeOffsetMs', label: '判定タイミング', group: 'basic', kind: 'steps', def: 0, min: -100, max: 100, steps: [1, 10],
    unit: 'ms', sign: true, tip: '見た目はそのままで判定だけずらす。LATE が多いなら +' },
  { key: 'keyDivision', label: '分割', group: 'input', kind: 'choice', def: 8,
    options: [[4, '4'], [8, '8'], [16, '16']], tip: 'テストプレイで 32 レーンをいくつのキーに分けるか（1 キーで 32÷分割 レーン）' },

  { key: 'showFastLate', label: 'FAST/LATE', tip: '早押し・遅押しの表示', group: 'view', kind: 'choice', def: true, options: ON_OFF },
  { key: 'tapSoundVolume', label: 'タップ音（ゲーム）', tip: 'プレビューのゲームで叩いたときの音。エディタのヒット音とは別', group: 'view', kind: 'steps', def: 100, min: 0, max: 100, steps: [10], unit: '%' },
  { key: 'comboPosition', label: 'コンボ表示', group: 'view', kind: 'choice', def: 'Middle',
    options: [['Top', '上'], ['Middle', '中'], ['Bottom', '下'], ['Hidden', 'なし']] },
  { key: 'showBarLines', label: '小節線', group: 'view', kind: 'choice', def: true, options: ON_OFF },
  { key: 'backgroundBrightness', label: '背景の明るさ', group: 'view', kind: 'steps', def: 70, min: 50, max: 100, steps: [5], unit: '%' },
  { key: 'wall', label: '壁', tip: 'レーンの奥側を隠す。0% で全部見える〜100% で判定線付近まで隠れる', group: 'view', kind: 'steps', def: 0, min: 0, max: 100, steps: [5], unit: '%' },
  { key: 'laneOpacity', label: 'レーンの濃さ', group: 'view', kind: 'steps', def: 90, min: 0, max: 100, steps: [5], unit: '%' },
  { key: 'lineDivision', label: '分割線', group: 'view', kind: 'choice', def: 4,
    options: [[0, 'なし'], [8, '8'], [4, '4'], [2, '2'], [1, '1']] },
  { key: 'lineOpacity', label: '分割線の濃さ', group: 'view', kind: 'steps', def: 50, min: 0, max: 100, steps: [5], unit: '%' },
  { key: 'keyBeam', label: 'キービーム', tip: '押したときに光る長さ', group: 'view', kind: 'steps', def: 30, min: 0, max: 100, steps: [5], unit: '%' },
  { key: 'noteThickness', label: 'ノーツの太さ', group: 'view', kind: 'steps', def: 100, min: 10, max: 100, steps: [10], unit: '%' },
];


function getPreviewSettingDef(key) {
  return PREVIEW_SETTING_DEFS.find(d => d.key === key);
}

// 保存した値を読み、範囲外や選択肢にない値は初期値にする。askBeforeStart は開始前の画面を出すか
function loadPreviewSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(PREVIEW_SETTINGS_KEY) || '{}');
  } catch (err) {
    console.error('Failed to load preview settings.', err);
  }
  const result = { askBeforeStart: saved.askBeforeStart !== false };
  PREVIEW_SETTING_DEFS.forEach(d => {
    result[d.key] = normalizePreviewValue(d, saved[d.key]);
  });
  result.keyBindings = normalizeKeyBindings(saved.keyBindings);
  return result;
}

function savePreviewSettings() {
  try {
    localStorage.setItem(PREVIEW_SETTINGS_KEY, JSON.stringify(previewSettings));
  } catch (err) {
    console.error('Failed to save preview settings.', err);
  }
}

function normalizePreviewValue(def, value) {
  if (def.kind === 'choice') {
    return def.options.some(o => o[0] === value) ? value : def.def;
  }
  const num = Number(value);
  if (value === undefined || value === null || !Number.isFinite(num)) return def.def;
  const scale = Math.pow(10, def.digits || 0);
  return Math.min(def.max, Math.max(def.min, Math.round(num * scale) / scale));
}

function setPreviewSetting(key, value) {
  if (key === 'keyDivision') keyCaptureIndex = -1; // 枠の数が変わるので入力待ちをやめる
  previewSettings[key] = normalizePreviewValue(getPreviewSettingDef(key), value);
  savePreviewSettings();
  renderPreviewSettings();
}

function stepPreviewSetting(key, delta) {
  setPreviewSetting(key, previewSettings[key] + delta);
}

function setPreviewAskBeforeStart(on) {
  previewSettings.askBeforeStart = on;
  savePreviewSettings();
  renderPreviewSettings();
}

function resetPreviewSettings() {
  if (!confirm('プレビュー表示の設定を初期値に戻しますか？')) return;
  PREVIEW_SETTING_DEFS.filter(d => d.group === 'view').forEach(d => { previewSettings[d.key] = d.def; }); // キー設定は「初期キーに戻す」で別に戻す
  savePreviewSettings();
  renderPreviewSettings();
}

function formatPreviewValue(def, value) {
  if (def.kind === 'choice') return (def.options.find(o => o[0] === value) || ['', ''])[1];
  const text = value.toFixed(def.digits || 0);
  return `${def.sign && value > 0 ? '+' : ''}${text}${def.unit || ''}`;
}

// 1 項目分の HTML。large は開始前の画面と「プレビュー」タブ（刻みボタンを全部並べる）
function previewSettingHtml(def, large) {
  const value = previewSettings[def.key];
  const tip = def.tip ? `<span class="tip" data-tooltip="${def.tip}">?</span>` : '';
  let control;
  if (def.options === ON_OFF) {
    control = switchHtml(value, `setPreviewSetting('${def.key}', ${!value})`);
  } else if (def.kind === 'choice') {
    control = `<div class="segmented">${def.options.map(([v, text]) =>
      `<button type="button" class="${v === value ? 'active' : ''}"
        onclick='setPreviewSetting(${JSON.stringify(def.key)}, ${JSON.stringify(v)})'>${text}</button>`).join('')}</div>`;
  } else {
    const steps = large ? def.steps : def.steps.slice(0, 1);
    const button = (delta) => {
      const disabled = (delta < 0 && value <= def.min) || (delta > 0 && value >= def.max) ? 'disabled' : '';
      return `<button type="button" class="step-btn" ${disabled}
        onclick="stepPreviewSetting('${def.key}', ${delta})">${delta > 0 ? '+' : '−'}${large ? Math.abs(delta) : ''}</button>`;
    };
    control = `<div class="stepper">
      ${steps.slice().reverse().map(s => button(-s)).join('')}
      <div class="step-value">${formatPreviewValue(def, value)}</div>
      ${steps.map(s => button(s)).join('')}
    </div>`;
  }
  return `<div class="settings-row"><div class="settings-label">${def.label}${tip}</div>
    <div class="settings-control">${control}</div></div>`;
}

// 設定画面と開始前の画面の、プレビューの設定をまとめて描き直す（どこで変えても全部そろう）
function renderPreviewSettings() {
  const basic = PREVIEW_SETTING_DEFS.filter(d => d.group === 'basic');
  const view = PREVIEW_SETTING_DEFS.filter(d => d.group === 'view');
  const basicHtml = basic.map(d => previewSettingHtml(d, true)).join('');
  document.getElementById('previewBasicSettings').innerHTML = basicHtml;
  document.getElementById('previewPopupSettings').innerHTML = basicHtml;
  document.getElementById('previewDisplaySettings').innerHTML = view.map(d => previewSettingHtml(d, true)).join('');
  const input = PREVIEW_SETTING_DEFS.filter(d => d.group === 'input');
  document.getElementById('previewInputSettings').innerHTML = input.map(d => previewSettingHtml(d, true)).join('') + keyBindingRowHtml();
  const ask = previewSettings.askBeforeStart;
  document.getElementById('previewAskToggle').innerHTML = switchHtml(ask, `setPreviewAskBeforeStart(${!ask})`);
}

// トグルスイッチ（ON/OFF だけの設定）。見た目は CSS の .switch[aria-checked]
function switchHtml(on, onclick) {
  return `<button type="button" class="switch" role="switch" aria-checked="${on}" onclick="${onclick}"><span class="switch-knob"></span></button>`;
}

// 設定画面は Esc で閉じる
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.getElementById('modal-settings-overlay').style.display === 'flex') closeSettingsModal();
});


// ===== テストプレイのキー割り当て =====
// 32 レーンを分割数で均等に分け、左から順に 1 キーずつ受け持つ（ゲームの InputManager の testKeys / lanesPerKey と同じ考え方）。
// キーは KeyboardEvent.code（キーボードの配列に左右されない名前。例: KeyA / Semicolon）で持つ。分割数ごとに保存する
const DEFAULT_KEY_BINDINGS = {
  4: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
  8: ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'],
  // 16 は上下 2 段を 1 本の指で受け持つ並び（各列の上の段が左のレーン）
  16: ['KeyQ', 'KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyR', 'KeyF',
       'KeyU', 'KeyJ', 'KeyI', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon'],
};
// 割り当てられないキー: Esc（取り消し）と F キー（ゲームの運営用キー F1/F5/F8/F9/F12 と重なる）
const RESERVED_KEY_CODE = /^(Escape|F\d+)$/;
const KEY_LABELS = {
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']',
  Minus: '-', Equal: '=', Backquote: '`', Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'BS',
  ShiftLeft: 'LShift', ShiftRight: 'RShift', ControlLeft: 'LCtrl', ControlRight: 'RCtrl', AltLeft: 'LAlt', AltRight: 'RAlt',
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
};

let keyCaptureIndex = -1; // 入力待ちのキー枠（-1 なら待っていない）

function normalizeKeyBindings(saved) {
  const result = {};
  Object.keys(DEFAULT_KEY_BINDINGS).forEach(division => {
    const list = saved && Array.isArray(saved[division]) ? saved[division] : null;
    const valid = list && list.length === Number(division) && list.every(c => typeof c === 'string' && c)
      && new Set(list).size === list.length; // 数が合わない・重複があるなら初期値に
    result[division] = valid ? list.slice() : DEFAULT_KEY_BINDINGS[division].slice();
  });
  return result;
}

function currentKeyCodes() {
  return previewSettings.keyBindings[previewSettings.keyDivision];
}

function keyLabel(code) {
  if (KEY_LABELS[code]) return KEY_LABELS[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return 'N' + code.slice(6);
  return code;
}

// キー k が受け持つレーン（0 始まり）。分割数は TOTAL_LANES を割り切れるものだけ（4 / 8 / 16）
function keyLaneRange(k, division) {
  const per = TOTAL_LANES / division;
  return { firstLane: k * per, laneCount: per };
}

function keyBindingRowHtml() {
  const division = previewSettings.keyDivision;
  const caps = currentKeyCodes().map((code, k) => {
    const { firstLane, laneCount } = keyLaneRange(k, division);
    const waiting = k === keyCaptureIndex;
    const split = k === division / 2 ? ' keycap-split' : ''; // 左手と右手の境目
    return `<button type="button" class="keycap${waiting ? ' waiting' : ''}${split}" onclick="startKeyCapture(${k})"
      title="レーン ${firstLane}〜${firstLane + laneCount - 1}（押して次のキーで変更、Esc で取り消し）">${waiting ? '…' : keyLabel(code)}</button>`;
  }).join('');
  // キーキャップは項目名の下に全幅で並べる（16 個でも押しやすい大きさにする）
  return `<div class="settings-row settings-row-wide">
    <div class="settings-row-head"><div class="settings-label">キー<span class="tip" data-tooltip="枠を押してから割り当てたいキーを押す。ほかの枠と同じキーなら入れ替わる">?</span></div>
    <button type="button" class="btn-outline btn-small" onclick="resetKeyBindings()" title="この分割数のキーを初期値に戻す">初期キーに戻す</button></div>
    <div class="keycap-row">${caps}</div></div>`;
}

function startKeyCapture(index) {
  keyCaptureIndex = keyCaptureIndex === index ? -1 : index; // 同じ枠をもう一度押すと取り消し
  renderPreviewSettings();
}

function cancelKeyCapture() {
  if (keyCaptureIndex < 0) return;
  keyCaptureIndex = -1;
  renderPreviewSettings();
}

// 枠 index に code を割り当てる。ほかの枠で使っていたら、その枠とキーを入れ替える（重複を作らない）
function assignKey(index, code) {
  const codes = currentKeyCodes();
  const other = codes.indexOf(code);
  if (other >= 0 && other !== index) codes[other] = codes[index];
  codes[index] = code;
  keyCaptureIndex = -1;
  savePreviewSettings();
  renderPreviewSettings();
}

function resetKeyBindings() {
  keyCaptureIndex = -1;
  previewSettings.keyBindings[previewSettings.keyDivision] = DEFAULT_KEY_BINDINGS[previewSettings.keyDivision].slice();
  savePreviewSettings();
  renderPreviewSettings();
}

function isKeyCapturing() {
  return keyCaptureIndex >= 0;
}

// 入力待ちのあいだは、押したキーをここだけで受け取る（エディタのショートカットや Esc で設定を閉じる処理に渡さない）。
// capture: true で、ほかの keydown より先に受け取る
window.addEventListener('keydown', (e) => {
  if (!isKeyCapturing()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.repeat) return;
  if (e.code === 'Escape') { cancelKeyCapture(); return; }
  if (RESERVED_KEY_CODE.test(e.code) || !e.code) {
    showNotification(`${e.code || e.key} は割り当てられません`);
    return;
  }
  assignKey(keyCaptureIndex, e.code);
}, true);

// ゲーム（PreviewBridge）に渡すプレビューの設定。保存の形（previewSettings）とは分けて、ゲームが読みやすい形にまとめる
// プレビューのやり直しキー。エディタ（preview.js）とゲーム（settings.retryKey）で同じものを使う
const PREVIEW_RETRY_KEY = { code: 'KeyR', shift: true };

function isPreviewRetryKey(e) {
  return e.code === PREVIEW_RETRY_KEY.code && e.shiftKey === PREVIEW_RETRY_KEY.shift && !e.ctrlKey && !e.altKey && !e.metaKey;
}

function getPreviewGameSettings() {
  const s = previewSettings;
  const division = s.keyDivision;
  const display = {};
  PREVIEW_SETTING_DEFS.filter(d => d.group === 'view').forEach(d => { display[d.key] = s[d.key]; });
  return {
    mode: s.mode,                 // 'auto' | 'play'
    hiSpeed: s.hiSpeed,
    songOffsetMs: s.songOffsetMs,
    judgeOffsetMs: s.judgeOffsetMs,
    display,                      // 表示の設定（PlaySession の各項目に入れる）
    input: {                      // テストプレイのキー。keys[k] がレーン firstLane から laneCount 本を受け持つ
      laneCount: TOTAL_LANES,
      division,
      keys: s.keyBindings[division].map((code, k) => ({ code, ...keyLaneRange(k, division) })),
      retryKey: { ...PREVIEW_RETRY_KEY } // やり直しのキー（Shift が押されているときは、レーンのキーとして扱わない）
    }
  };
}

// テストプレイ中の案内に出すキーの並び（例: A S D F J K L ;）
function keyBindingSummary() {
  return currentKeyCodes().map(keyLabel).join(' ');
}

// ここで読み込む（上の定数を全部定義してから）
let previewSettings = loadPreviewSettings();
renderPreviewSettings();
