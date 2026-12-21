// 設定画面のタブと、プレビュー（ゲームの WebGL 版）の設定

function selectSettingsTab(name) {
  document.querySelectorAll('.settings-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.settings-panel').forEach(p => p.classList.toggle('active', p.dataset.panel === name));
}

// ===== プレビューの設定 =====
// 項目・範囲・刻み・初期値はゲームの選曲画面の設定（MusicSelectManager）と PlayPreset.Beginner に合わせる。
// ゲームの設定を増やしたら、ここと、ゲーム側でプレビューの設定を受け取る所にも足す
//   kind: 'steps'（刻みボタン。steps は刻みの小さい順）/ 'choice'（選択肢 options: [値, 表示]）
//   group: 'basic'（開始前の画面と「プレビュー」タブ）/ 'view'（「プレビュー表示」タブ）
//   tip: 補足。画面には出さず、ラベル横の「?」のツールチップで見せる（必要な項目だけ）
//   ON/OFF だけの項目（options: ON_OFF）はトグルスイッチ、それ以外の選択肢はセグメントで出す
const PREVIEW_SETTINGS_KEY = 'kyurithm_preview_settings';
const ON_OFF = [[true, 'ON'], [false, 'OFF']];
const PREVIEW_SETTING_DEFS = [
  { key: 'mode', label: 'モード', group: 'basic', kind: 'choice', def: 'auto',
    options: [['auto', 'オート'], ['play', 'テストプレイ']], tip: 'テストプレイは A S D F J K L ; で左から4レーンずつ' },
  { key: 'startFrom', label: '開始位置', group: 'basic', kind: 'choice', def: 'current',
    options: [['current', '今の位置'], ['start', '曲の最初']], tip: '選んだ位置の2小節手前から始まる' },
  { key: 'hiSpeed', label: 'ノーツの速さ', group: 'basic', kind: 'steps', def: 5, min: 1, max: 10, steps: [0.1, 1], digits: 1 },
  { key: 'songOffsetMs', label: '楽曲タイミング', group: 'basic', kind: 'steps', def: 0, min: -200, max: 200, steps: [1, 10],
    unit: 'ms', sign: true, tip: '曲とノーツのずれを直す。音が遅れて聞こえるなら +' },
  { key: 'judgeOffsetMs', label: '判定タイミング', group: 'basic', kind: 'steps', def: 0, min: -100, max: 100, steps: [1, 10],
    unit: 'ms', sign: true, tip: '見た目はそのままで判定だけずらす。LATE が多いなら +' },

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

let previewSettings = loadPreviewSettings();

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
  PREVIEW_SETTING_DEFS.filter(d => d.group === 'view').forEach(d => { previewSettings[d.key] = d.def; });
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
  const tip = def.tip ? `<span class="tip" title="${def.tip}">?</span>` : '';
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

renderPreviewSettings();
