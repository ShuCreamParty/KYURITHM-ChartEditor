// ショートカットの一覧・エディタのキー操作を止める判定・ヘルプ
// ヘルプ・ボタンのツールチップ・パレットのキー表示は SHORTCUTS から作る。再生や編集のキー処理は mouse.js

// group: ヘルプの見出し。id: ボタンの data-shortcut と結ぶ名前
const SHORTCUTS = [
  { id: 'play', group: '再生', keys: ['Space'], desc: '再生 / 停止' },
  { id: 'restart', group: '再生', keys: ['Shift+Space'], desc: '最初から再生' },
  { id: 'loop', group: '再生', keys: ['L'], desc: 'ループ ON / OFF' },
  { id: 'loopStart', group: '再生', keys: ['['], desc: '今の位置をループの始点に' },
  { id: 'loopEnd', group: '再生', keys: [']'], desc: '今の位置をループの終点に' },
  { id: 'preview', group: '再生', keys: ['Esc'], desc: 'プレビューを閉じる' },
  { id: 'previewRestart', group: '再生', keys: ['Shift+R'], desc: 'もう一度最初から' },
  { id: 'previewPause', group: '再生', keys: ['Space'], desc: 'プレビューの一時停止・再開' },
  { id: 'tools', group: '編集', keys: ['1〜7'], desc: 'ツール' },
  { id: 'split', group: '編集', keys: [',', '.'], desc: '分割数を粗く / 細かく' },
  { id: 'escape', group: '編集', keys: ['Esc'], desc: 'ツールと選択を解除' },
  { id: 'undo', group: '編集', keys: ['Ctrl+Z'], desc: '元に戻す' },
  { id: 'redo', group: '編集', keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], desc: 'やり直し' },
  { id: 'copy', group: '編集', keys: ['Ctrl+C'], desc: 'コピー' },
  { id: 'cut', group: '編集', keys: ['Ctrl+X'], desc: '切り取り' },
  { id: 'paste', group: '編集', keys: ['Ctrl+V'], desc: '貼り付け' },
  { id: 'duplicate', group: '編集', keys: ['Ctrl+D'], desc: '次の小節へ複製' },
  { id: 'flip', group: '編集', keys: ['F'], desc: '左右反転' },
  { id: 'flipV', group: '編集', keys: ['Shift+F'], desc: '上下反転' },
  { id: 'nudge', group: '編集', keys: ['←', '→', '↑', '↓'], desc: '選択を 1 レーン / 1 マス動かす' },
  { id: 'nudgeWidth', group: '編集', keys: ['Shift+←', 'Shift+→'], desc: '選択の幅を変える' },
  { id: 'selectAll', group: '編集', keys: ['Ctrl+A'], desc: 'すべて選択' },
  { id: 'delete', group: '編集', keys: ['Delete', 'Backspace'], desc: '選択を削除' },
  { id: 'zoomIn', group: '表示', keys: ['Ctrl+;', 'Ctrl++'], desc: '拡大' },
  { id: 'zoomOut', group: '表示', keys: ['Ctrl+-'], desc: '縮小' },
  { id: 'zoomWheel', group: '表示', keys: ['Ctrl+ホイール'], desc: '拡大 / 縮小' },
  { id: 'save', group: 'ファイル', keys: ['Ctrl+S'], desc: '一時保存' },
  { id: 'export', group: 'ファイル', keys: ['Ctrl+Shift+S'], desc: '出力' },
  { id: 'command', group: 'そのほか', keys: ['/', 'Ctrl+K'], desc: 'コマンド入力へ' },
  { id: 'help', group: 'そのほか', keys: ['?'], desc: 'この一覧' },
];

// 数字キーで選ぶツール。パレットの並び順と同じ
const TOOL_KEYS = ['tap', 'hold', 'slide', 'mid', 'mid_nojudge', 'bpm', 'signature'];

function shortcutKeys(id) {
  const s = SHORTCUTS.find(x => x.id === id);
  return s ? s.keys : [];
}

function isOverlayOpen(id) {
  const el = document.getElementById(id);
  return !!el && el.style.display === 'flex';
}

// 入力欄・モーダル・プレビュー・キー登録の最中はエディタのキー操作を止める
function isEditorKeyBlocked() {
  const tag = document.activeElement ? document.activeElement.tagName : '';
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return true;
  if (isPreviewOpen() || isPreviewStartOpen() || isKeyCapturing()) return true;
  return ['modal-settings-overlay', 'modal-export-overlay', 'modal-help-overlay'].some(isOverlayOpen);
}

// ===== ヘルプ =====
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
function applyShortcutHints() {
  document.querySelectorAll('[data-shortcut]').forEach(el => {
    const keys = shortcutKeys(el.dataset.shortcut);
    const label = el.dataset.label || el.title || '';
    el.dataset.tooltip = keys.length ? `${label}（${keys.join(' / ')}）` : label;
    el.removeAttribute('title');
  });
  TOOL_KEYS.forEach((type, i) => {
    const btn = document.querySelector(`.palette-btn.btn-${type}`);
    if (!btn || btn.querySelector('kbd')) return;
    btn.insertAdjacentHTML('beforeend', `<kbd class="palette-kbd">${i + 1}</kbd>`);
  });
}

function clearToolAndSelection() {
  if (currentTool !== null) selectTool(currentTool); // 同じツールを選び直すと解除になる
  if (selectedInfoList.length > 0) {
    selectedInfoList = [];
    draw();
  }
}

// ===== キー =====
window.addEventListener('keydown', (e) => {
  if (isKeyCapturing()) return; // キー登録中は settings.js が受け取る

  if (e.key === 'Escape' && isContextMenuOpen()) {
    e.preventDefault();
    hideContextMenu();
    return;
  }

  if (isOverlayOpen('modal-help-overlay')) {
    if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); closeHelpModal(); }
    return;
  }

  // Ctrl+K はほかの入力欄にいても使える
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
  } else if (e.key === '[' || e.key === ']') {
    e.preventDefault();
    setLoopPoint(e.key === '[' ? 'start' : 'end');
  } else if (e.code === 'KeyL' && !e.shiftKey && !e.repeat) {
    e.preventDefault();
    toggleLoop();
  } else if (e.key === 'Escape') {
    clearToolAndSelection();
  } else if (!isPlaying && /^(Digit|Numpad)[1-7]$/.test(e.code)) {
    e.preventDefault();
    selectTool(TOOL_KEYS[Number(e.code.slice(-1)) - 1]);
  } else if (!isPlaying && !e.shiftKey && (e.code === 'Comma' || e.code === 'Period')) {
    e.preventDefault();
    stepSplit(e.code === 'Comma' ? -1 : 1);
  }
});

applyShortcutHints();
