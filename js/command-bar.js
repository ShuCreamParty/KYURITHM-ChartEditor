// 左下のコマンド欄: 1 行の入力・候補の表示・入力の履歴・1 行の結果表示・出力の履歴（開いたときだけ）
// コマンドの中身は console.js（COMMAND_DEFS / executePipelineCommands）

let commandSuggestions = []; // いま出している候補（COMMAND_DEFS の要素）
let commandSuggestIndex = -1; // 強調している候補（-1 なら候補なし）
let commandSuggestPicked = false; // 矢印で候補を選んだか（Enter で補完するか実行するかを分ける）

function getCommandInput() {
  return document.getElementById('cmdInput');
}

function focusCommandInput() {
  const input = getCommandInput();
  input.focus();
  input.select();
}

// 入力欄から出てキャンバスの操作に戻る
function leaveCommandInput() {
  hideCommandSuggest();
  getCommandInput().blur();
}

// 1 行の結果表示。複数行の出力（SPEC など）は出力の履歴を開いて見せる
function showCommandStatus(msg) {
  const el = document.getElementById('cmdStatus');
  const lines = msg.split('\n');
  el.textContent = lines.length > 1 ? `${lines[0]}（下に全文）` : lines[0];
  el.dataset.tooltip = el.scrollWidth > el.clientWidth || lines.length > 1 ? msg.slice(0, 400) : ''; // 切れて見えるときだけ、ホバーで全文
  el.classList.toggle('error', /^Error/.test(msg));
  if (lines.length > 1) setCommandLogOpen(true);
}

function setCommandLogOpen(open) {
  document.getElementById('console-panel').classList.toggle('log-open', open);
  document.getElementById('cmdLogToggle').textContent = open ? '▴' : '▾'; // 履歴は入力欄の下に開く
  const terminal = document.getElementById('cmdTerminal');
  terminal.scrollTop = terminal.scrollHeight;
}

function toggleCommandLog() {
  setCommandLogOpen(!document.getElementById('console-panel').classList.contains('log-open'));
}

// ===== 候補 =====
// 1 語目を打っている間だけ、名前か別名が打った文字で始まるコマンドを出す（パイプ | の後ろも 1 語目として扱う）
function currentCommandWord(value) {
  const segment = value.split('|').pop().replace(/^\s+/, '');
  return /\s/.test(segment) ? null : segment.toUpperCase();
}

function updateCommandSuggest() {
  const word = currentCommandWord(getCommandInput().value);
  if (!word) { hideCommandSuggest(); return; }
  // 名前で一致するものを先、別名で一致するものを後に並べる
  const byName = COMMAND_DEFS.filter(d => d.name.startsWith(word));
  const byAlias = COMMAND_DEFS.filter(d => !byName.includes(d) && d.aliases.some(a => a.startsWith(word)));
  commandSuggestions = byName.concat(byAlias);
  // 打った文字とぴったり同じなら、もう候補はいらない
  if (commandSuggestions.length === 1 && (commandSuggestions[0].name === word || commandSuggestions[0].aliases.includes(word))) {
    commandSuggestions = [];
  }
  commandSuggestIndex = commandSuggestions.length > 0 ? 0 : -1;
  renderCommandSuggest();
}

function renderCommandSuggest() {
  const list = document.getElementById('cmdSuggest');
  if (commandSuggestions.length === 0) {
    list.innerHTML = '';
    list.classList.remove('show');
    return;
  }
  list.innerHTML = commandSuggestions.map((d, i) =>
    `<li class="${i === commandSuggestIndex ? 'active' : ''}" onmousedown="event.preventDefault(); applyCommandSuggest(${i})"
      title="${d.desc}"><span class="cmd-name">${d.name}</span><span class="cmd-args">${d.args}</span></li>`).join('');
  list.classList.add('show');
}

function hideCommandSuggest() {
  commandSuggestions = [];
  commandSuggestIndex = -1;
  renderCommandSuggest();
}

// 候補で 1 語目を置き換える（引数があるコマンドは続けて打てるよう空白を足す）
function applyCommandSuggest(index) {
  const def = commandSuggestions[index];
  if (!def) return;
  const input = getCommandInput();
  const parts = input.value.split('|');
  const lead = parts.length > 1 ? ' ' : '';
  parts[parts.length - 1] = `${lead}${def.name}${def.args ? ' ' : ''}`;
  input.value = parts.join('|');
  hideCommandSuggest();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

// ===== 入力欄のキー =====
//   候補が出ているとき: ↑↓ で選ぶ、Tab で補完、Enter は矢印で選んだときだけ補完（それ以外は実行）
//   候補がないとき: ↑↓ で入力の履歴、Enter で実行
//   Esc: 候補を閉じる → もう一度でキャンバスに戻る
function handleCommand(e) {
  const input = getCommandInput();
  const suggesting = commandSuggestions.length > 0;

  if (e.key === 'Escape') {
    e.preventDefault();
    if (suggesting) hideCommandSuggest();
    else leaveCommandInput();
    return;
  }
  if (suggesting && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    const n = commandSuggestions.length;
    commandSuggestIndex = (Math.max(0, commandSuggestIndex) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    commandSuggestPicked = true;
    renderCommandSuggest();
    return;
  }
  if (suggesting && (e.key === 'Tab' || (e.key === 'Enter' && commandSuggestPicked))) {
    e.preventDefault();
    applyCommandSuggest(Math.max(0, commandSuggestIndex));
    commandSuggestPicked = false;
    return;
  }
  if (e.key === 'Tab') {
    e.preventDefault(); // 候補がないときも、フォーカスが外へ飛ばないように
    return;
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (cmdHistory.length > 0 && cmdHistoryIndex < cmdHistory.length - 1) {
      cmdHistoryIndex++;
      input.value = cmdHistory[cmdHistoryIndex];
    }
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (cmdHistoryIndex > 0) {
      cmdHistoryIndex--;
      input.value = cmdHistory[cmdHistoryIndex];
    } else if (cmdHistoryIndex === 0) {
      cmdHistoryIndex = -1;
      input.value = '';
    }
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const rawCmd = input.value.trim();
    hideCommandSuggest();
    commandSuggestPicked = false;
    if (!rawCmd) return;
    cmdHistory.unshift(rawCmd);
    if (cmdHistory.length > MAX_COMMAND_HISTORY) cmdHistory.pop();
    cmdHistoryIndex = -1;
    input.value = '';
    executePipelineCommands(rawCmd);
  }
}

// 入力欄から離れたら候補を閉じる
document.getElementById('cmdInput').addEventListener('blur', () => hideCommandSuggest());
document.getElementById('cmdInput').addEventListener('input', () => { commandSuggestPicked = false; });
