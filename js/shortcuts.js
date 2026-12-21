// ショートカットの一覧・エディタのキー操作を止めるかの判定・一覧のヘルプ
// ヘルプの表・ボタンのツールチップ・パレットのキー表示はすべて SHORTCUTS から作る（ここだけ直せばそろう）。
// キーの処理そのものは、ここ（ツール・コマンド欄・ヘルプ・Esc）と mouse.js（再生・編集の Ctrl 系・削除）

// group: ヘルプでの見出し。id: ボタンの data-shortcut と結び付ける名前
const SHORTCUTS = [
  { id: 'play', group: '再生', keys: ['Space'], desc: '再生 / 停止（最後まで再生した後は最初から）' },
  { id: 'restart', group: '再生', keys: ['Shift+Space'], desc: '最初から再生（1 小節前から）' },
  { id: 'preview', group: '再生', keys: ['Esc'], desc: 'プレビューを閉じる（プレビュー中）' },
  { id: 'previewRestart', group: '再生', keys: ['Shift+R'], desc: 'プレビューをもう一度（プレビュー中）' },
  { id: 'tools', group: '編集', keys: ['1〜7'], desc: 'ツール（パレットの上から順）' },
  { id: 'escape', group: '編集', keys: ['Esc'], desc: 'ツールと選択を解除' },
  { id: 'undo', group: '編集', keys: ['Ctrl+Z'], desc: '元に戻す' },
  { id: 'redo', group: '編集', keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], desc: 'やり直し' },
  { id: 'copy', group: '編集', keys: ['Ctrl+C'], desc: 'コピー' },
  { id: 'cut', group: '編集', keys: ['Ctrl+X'], desc: '切り取り' },
  { id: 'paste', group: '編集', keys: ['Ctrl+V'], desc: '貼り付け' },
  { id: 'selectAll', group: '編集', keys: ['Ctrl+A'], desc: 'すべて選択' },
  { id: 'delete', group: '編集', keys: ['Delete', 'Backspace'], desc: '選択を削除' },
  { id: 'zoomIn', group: '表示', keys: ['Ctrl+;', 'Ctrl++'], desc: '拡大' },
  { id: 'zoomOut', group: '表示', keys: ['Ctrl+-'], desc: '縮小' },
  { id: 'zoomWheel', group: '表示', keys: ['Ctrl+ホイール'], desc: '拡大 / 縮小' },
  { id: 'save', group: 'ファイル', keys: ['Ctrl+S'], desc: '一時保存' },
  { id: 'export', group: 'ファイル', keys: ['Ctrl+Shift+S'], desc: '出力' },
  { id: 'command', group: 'そのほか', keys: ['/', 'Ctrl+K'], desc: 'コマンド入力へ（Esc で戻る）' },
  { id: 'help', group: 'そのほか', keys: ['?'], desc: 'この一覧' },
];

// 数字キーで選ぶツール（パレットの並び順と同じ）
const TOOL_KEYS = ['tap', 'hold', 'slide', 'mid', 'mid_nojudge', 'bpm', 'signature'];

function shortcutKeys(id) {
  const s = SHORTCUTS.find(x => x.id === id);
  return s ? s.keys : [];
}

function isOverlayOpen(id) {
  const el = document.getElementById(id);
  return !!el && el.style.display === 'flex';
}

// エディタのキー操作（単キー・Ctrl 系とも）を止めるべきか。入力欄・モーダル・プレビュー・キー登録の最中は止める
function isEditorKeyBlocked() {
  const tag = document.activeElement ? document.activeElement.tagName : '';
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return true;
  if (isPreviewOpen() || isPreviewStartOpen() || isKeyCapturing()) return true;
  return ['modal-settings-overlay', 'modal-export-overlay', 'modal-help-overlay'].some(isOverlayOpen);
}

// ===== ヘルプ（ショートカットとコマンドの一覧） =====
function kbdHtml(keys) {
  return keys.map(k => `<kbd>${k}</kbd>`).join(' ');
}

function renderHelp() {
  const groups = [...new Set(SHORTCUTS.map(s => s.group))];
  const shortcutHtml = groups.map(g => `<h4>${g}</h4><dl class="help-list">${SHORTCUTS.filter(s => s.group === g)
    .map(s => `<dt>${kbdHtml(s.keys)}</dt><dd>${s.desc}</dd>`).join('')}</dl>`).join('');
  const commandHtml = `<dl class="help-list help-commands">${COMMAND_DEFS.map(d =>
    `<dt><code>${d.name}</code>${d.args ? ` <span class="cmd-args">${d.args}</span>` : ''}</dt>
     <dd>${d.desc}${d.aliases.length ? `<span class="help-alias">${d.aliases.join(' / ')}</span>` : ''}</dd>`).join('')}</dl>`;
  document.getElementById('helpShortcuts').innerHTML = shortcutHtml;
  document.getElementById('helpCommands').innerHTML = commandHtml;
}

function openHelpModal() {
  if (isPreviewOpen()) return;
  renderHelp();
  document.getElementById('modal-help-overlay').style.display = 'flex';
}

function closeHelpModal() {
  document.getElementById('modal-help-overlay').style.display = 'none';
}

// ===== ボタンのツールチップとパレットのキー表示 =====
// data-shortcut="save" data-label="一時保存" → data-tooltip="一時保存（Ctrl+S）"
function applyShortcutHints() {
  document.querySelectorAll('[data-shortcut]').forEach(el => {
    const keys = shortcutKeys(el.dataset.shortcut);
    const label = el.dataset.label || el.title || '';
    el.dataset.tooltip = keys.length ? `${label}（${keys.join(' / ')}）` : label; // tooltip.js が出す
    el.removeAttribute('title');
  });
  TOOL_KEYS.forEach((type, i) => {
    const btn = document.querySelector(`.palette-btn.btn-${type}`);
    if (!btn || btn.querySelector('kbd')) return;
    btn.insertAdjacentHTML('beforeend', `<kbd class="palette-kbd">${i + 1}</kbd>`);
  });
}

function clearToolAndSelection() {
  if (currentTool !== null) selectTool(currentTool); // 同じツールをもう一度選ぶと解除になる
  if (selectedInfoList.length > 0) {
    selectedInfoList = [];
    draw();
  }
}

// ===== キー =====
window.addEventListener('keydown', (e) => {
  if (isKeyCapturing()) return; // キー登録中は settings.js だけが受け取る

  // ヘルプが開いているときは ? / Esc で閉じるだけ
  if (isOverlayOpen('modal-help-overlay')) {
    if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); closeHelpModal(); }
    return;
  }

  // コマンド入力へ（Ctrl+K はほかの入力欄にいても使える。/ は入力中は文字として打つ）
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyK') {
    if (isPreviewOpen() || isPreviewStartOpen()) return;
    e.preventDefault();
    focusCommandInput();
    return;
  }

  if (isEditorKeyBlocked()) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  if (e.key === '/') {
    e.preventDefault();
    focusCommandInput();
  } else if (e.key === '?') {
    e.preventDefault();
    openHelpModal();
  } else if (e.key === 'Escape') {
    clearToolAndSelection();
  } else if (!isPlaying && /^(Digit|Numpad)[1-7]$/.test(e.code)) {
    e.preventDefault();
    selectTool(TOOL_KEYS[Number(e.code.slice(-1)) - 1]);
  }
});

applyShortcutHints();
