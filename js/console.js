// 下のコンソールとコマンド

function logConsole(msg) {
  const text = `> ${msg}`;
  consoleLines.push(text);
  if (consoleLines.length > MAX_CONSOLE_LINES) {
    consoleLines.splice(0, consoleLines.length - MAX_CONSOLE_LINES);
  }
  const output = consoleLines.join('\n');
  ['cmdLogsContainer', 'modalCmdLogsContainer'].forEach(id => {
    const container = document.getElementById(id);
    if (container) container.innerText = output;
  });
  document.getElementById('cmdTerminal').scrollTop = document.getElementById('cmdTerminal').scrollHeight;
  document.getElementById('modalCmdTerminal').scrollTop = document.getElementById('modalCmdTerminal').scrollHeight;
}

function focusCmdInput() { document.getElementById('cmdInput').focus(); }
function focusModalCmdInput() { document.getElementById('modalCmdInput').focus(); }

function openModalConsole() {
  if (isPlaying) return;
  document.getElementById('modal-console-overlay').style.display = 'flex';
  document.getElementById('modalCmdInput').focus();
}
function closeModalConsole() {
  document.getElementById('modal-console-overlay').style.display = 'none';
}

function handleCommandKey(e, inputEl) {
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (cmdHistory.length > 0 && cmdHistoryIndex < cmdHistory.length - 1) {
      cmdHistoryIndex++;
      inputEl.value = cmdHistory[cmdHistoryIndex];
    }
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (cmdHistoryIndex > 0) {
      cmdHistoryIndex--;
      inputEl.value = cmdHistory[cmdHistoryIndex];
    } else if (cmdHistoryIndex === 0) {
      cmdHistoryIndex = -1;
      inputEl.value = '';
    }
  } else if (e.key === 'Enter') {
    const rawCmd = inputEl.value.trim();
    if (!rawCmd) return;
    cmdHistory.unshift(rawCmd);
    if (cmdHistory.length > MAX_COMMAND_HISTORY) cmdHistory.pop();
    cmdHistoryIndex = -1;
    inputEl.value = '';
    executePipelineCommands(rawCmd);
  }
}

function handleCommand(e) {
  handleCommandKey(e, document.getElementById('cmdInput'));
}

function handleModalCommand(e) {
  handleCommandKey(e, document.getElementById('modalCmdInput'));
}

// SPEC コマンドで表示する仕様説明。ノーツ数の計算などを変えたときはここも更新する。
const NOTE_SPECS = {
  '': `ノーツ仕様 (SPEC [項目] で詳細を表示)
TAP     タップノーツ
HOLD    ホールドノーツ
SLIDE   スライドノーツ・判定間隔
MID     スライドの中間ノーツ・分岐
BPM     BPM変更線
SIGN    拍子変更線
COMBO   総ノーツ数の数え方
ERROR   エラーになる条件
TIME    時間の単位
JUDGE   (コマンド) 選択中スライドの判定位置を表示`,
  TAP: `[TAP]
・1個置くごとにノーツ数 +1
・同じ位置で TAP / SLIDE の始点と重なるとエラー`,
  HOLD: `[HOLD]
・1個置くごとにノーツ数 +1
・同じ位置で他の HOLD と重なるとエラー (TAP / SLIDE とは重ねられる)`,
  SLIDE: `[SLIDE]
・ノーツ数 = 始点 + 中間の数 (判定なしの中間は数えない) + 一定間隔判定の数 + 終点
・どれだけ短いスライドでも、始点と終点の 2 は必ず付く
・一定間隔判定の間隔 (判定位置の BPM で決まる)
    BPM 120 未満        16分 (${BASE_TICKS / 16} tick)
    BPM 120 以上240未満  8分 (${BASE_TICKS / 8} tick)
    BPM 240 以上         4分 (${BASE_TICKS / 4} tick)
・間隔は始点・中間ごとに数え直す (中間が密集していると判定は途中で区切られる)
  判定なしの中間では数え直さない (SPEC MID)
・次の始点/中間/終点と同じ位置になる判定は追加しない
・途中で BPM が変わった場合、変わった後の最初の判定から新しい間隔になる
・JUDGE コマンドで選択中スライドの判定位置を確認できる`,
  MID: `[MID / 分岐]
・スライド上に置くと中間ノーツになり、1個ごとにノーツ数 +1
・同じスライドの始点・中間・終点と同じ位置には置けない (重なるとエラー)
・中間ノーツから始点側 / 終点側に分岐を追加できる (各方向 最大${MAX_BRANCHES_PER_DIRECTION}本)
・分岐の接続点は親スライドの中間ノーツとして 1 回だけ数える
・判定なしの中間 (パレットの MID(判定なし)、または中間を右クリック →「判定なしにする」)
    判定・ノーツ音・ノーツ数なし。ゲームでは表示されない (エディタでは紫の破線)
    始点と終点の間の空間として扱い、一定間隔判定も数え直さない
    音を鳴らさずにスライドを曲げたり、中間ノーツででこぼこに見せないために使う
    分岐もつなげられる (接続点には判定も音も無い)`,
  BPM: `[BPM変更線]
・曲の途中でテンポが変わる位置に置き、そこから後ろの BPM を変更する (それより前には影響しない)
・変わるのはノーツが来るタイミング(秒)だけ。ゲーム画面ではノーツの流れる速さは常に一定で、
  ソフラン(速度変化)にはならない。テンポが上がるとノーツの間隔が詰まって見える
・エディタの再生プレビューは拍を基準に流れるため、テンポが上がるとスクロールが速くなる
  (ゲームの見え方とは異なる)
・新しく置いた線の初期値は、その位置で使われている BPM
・同じ位置に 2 本以上あるとエラー
・ノーツ数には含まれない
・スライドの判定間隔にも影響する (SPEC SLIDE)`,
  SIGN: `[拍子変更線]
・小節の長さを変える (例: 3/4 なら 1小節 = ${BASE_TICKS * 3 / 4} tick)。最初は 4/4
・線のある位置から新しい小節が始まる。線が小節の途中にあると、その前の小節は途中で切れる
・変わるのは小節線の位置と小節番号だけ。ノーツが来るタイミング(秒)や流れる速さは変わらない
・ゲームの小節線も同じ位置に引かれる
・分割数の線は、どの小節も頭から 1小節(4/4)÷分割数 の刻みで引く (置く位置もこの線に合わせる)
・拍は分母の音符で数える (6/8 なら 8分音符が 1拍)
・新しく置いた線の初期値は、その位置で使われている拍子。右クリックで変更する
・同じ位置に 2 本以上あるとエラー
・ノーツ数には含まれない`,
  COMBO: `[総ノーツ数]
TAP + HOLD + SLIDE (始点 + 中間 + 一定間隔判定 + 終点。判定なしの中間は含まない)
・BPM変更線・拍子変更線は含まない
・COUNT コマンドで現在の譜面の値と内訳を確認できる
・出力ファイルの meta.totalNotes にも同じ値が入る`,
  ERROR: `[エラー条件] エラーがあると再生・出力できない
・小節の範囲外にノーツがある
・楽曲の長さを超えてノーツがある (楽曲読み込み時のみ)
・スライドの始点/中間/終点が同じ位置に重複している
・同じ位置でノーツが重なっている (スライドは始点で判定、HOLD は HOLD 同士のみ)
・BPM変更線が同じ位置に重複している
・拍子変更線が同じ位置に重複している`,
  TIME: `[時間の単位]
・1小節 = ${BASE_TICKS} tick (4/4 のとき。拍子変更線で変わる)、4分音符 = ${BASE_TICKS / 4} tick
・秒数 = tick / (BPM × 8)  (BPM変更線ごとに区間を分けて計算)
・オフセット(ms)は楽曲の再生位置を前後にずらす
・ゲームではこの秒数を基準に、ノーツを一定の速さで流す`
};

const SLIDE_JUDGE_KIND_LABELS = { start: '始点', mid: '中間', tick: '判定', end: '終点' };

// 拍は拍子の分母の音符で数える（6/8 なら 8分音符が 1拍）
function formatTickPosition(tick) {
  const bar = getBarAtTick(tick);
  const beat = (tick - bar.start) / (BASE_TICKS / bar.denominator) + 1;
  return `${bar.number}小節 ${beat.toFixed(2)}拍目 (tick ${tick})`;
}

function formatSlideJudgeReport(n, index) {
  const points = getSlideJudgePoints(n);
  const combo = points.filter(p => !p.shared).length;
  const lines = [`[SLIDE ${index}] ${formatTickPosition(n.startTick)} ~  ノーツ数 ${combo}`];
  points.forEach((p, i) => {
    const bpm = getBpmAtTick(p.tick);
    const note = p.shared ? '  ※分岐の接続点 (親の中間として数える)' : '';
    lines.push(`  ${String(i + 1).padStart(3)}. ${SLIDE_JUDGE_KIND_LABELS[p.kind]}  ${formatTickPosition(p.tick)}  BPM ${bpm}${note}`);
  });
  return lines.join('\n');
}

function executePipelineCommands(pipelineRaw) {
  if (isPlaying) {
    logConsole("Error: 再生中はコマンドを実行できません。停止してから実行してください。");
    return;
  }
  const commands = pipelineRaw.split('|').map(c => c.trim()).filter(c => c.length > 0);
  commands.forEach(cmdStr => executeSingleCommand(cmdStr));
}

function executeSingleCommand(rawCmd) {
  if (isPlaying) {
    logConsole("Error: 再生中はコマンドを実行できません。停止してから実行してください。");
    return;
  }
  logConsole(rawCmd);
  const tokens = rawCmd.split(/\s+/);
  const cmdUpper = tokens[0].toUpperCase();

  if (cmdUpper === 'ZOOM' && tokens[1]) {
    let valStr = tokens[1].replace('%', '');
    let val = parseFloat(valStr);
    if (!isNaN(val)) {
      if (val > 5) val = val / 100;
      changeZoom(val - zoomY);
      logConsole(`Zoom set to ${Math.round(zoomY * 100)}%`);
    }
    return;
  }

  if ((cmdUpper === 'OFFSET' || cmdUpper === 'TIMING') && tokens[1]) {
    const valMs = parseFloat(tokens[1]);
    if (isNaN(valMs)) { logConsole("Error: OFFSET には有効な数値を指定してください。"); return; }
    document.getElementById('audioOffsetInput').value = valMs;
    updateAudioConfig();
    logConsole(`Audio offset set to ${valMs} ms`);
    return;
  }

  if (cmdUpper === 'EXPERIMENTAL' || cmdUpper === 'EXP') {
    const arg = (tokens[1] || '').toUpperCase();
    if (arg === '') {
      logConsole(`試験的機能: ${experimentalEnabled ? 'ON' : 'OFF'}  (EXPERIMENTAL ON / OFF で切り替え)`);
    } else if (arg === 'ON' || arg === 'OFF') {
      setExperimental(arg === 'ON');
      logConsole(`Experimental features: ${arg}`);
    } else {
      logConsole('Error: EXPERIMENTAL には ON か OFF を指定してください。');
    }
    return;
  }

  if ((cmdUpper === 'HISPEED' || cmdUpper === 'SPEED') && tokens[1]) {
    const percent = parseFloat(tokens[1].replace('%', ''));
    if (isNaN(percent)) { logConsole("Error: HISPEED には有効な数値を指定してください。"); return; }
    if (percent >= MIN_ZOOM_PERCENT && percent <= MAX_ZOOM_PERCENT) {
      setHiSpeed(percent);
      logConsole(`Hi-Speed set to ${clampZoomPercent(percent)}%`);
    } else {
      logConsole(`Error: HISPEED は ${MIN_ZOOM_PERCENT}~${MAX_ZOOM_PERCENT} (%) の範囲で指定してください。`);
    }
    return;
  }

  if (cmdUpper === 'SHIFT' && tokens[1]) {
    const dL = parseInt(tokens[1]);
    if (isNaN(dL)) { logConsole("Error: SHIFT には有効な整数値を指定してください。"); return; }
    saveState();
    const targetSet = new Set();
    const baseList = selectedInfoList.length > 0 ? selectedInfoList.map(s => s.note) : notes;
    baseList.forEach(n => {
      if (n.type === 'slide') {
        getTreeNotes(getRootNote(n)).forEach(treeNote => targetSet.add(treeNote));
      } else {
        targetSet.add(n);
      }
    });
    targetSet.forEach(n => {
      if (n.lane !== undefined) n.lane = Math.max(0, Math.min(TOTAL_LANES - (n.width||1), n.lane + dL));
      if (n.startLane !== undefined) n.startLane = Math.max(0, Math.min(TOTAL_LANES - (n.startWidth||1), n.startLane + dL));
      if (n.endLane !== undefined) n.endLane = Math.max(0, Math.min(TOTAL_LANES - (n.endWidth||1), n.endLane + dL));
      if (n.intermediates) n.intermediates.forEach(m => m.lane = Math.max(0, Math.min(TOTAL_LANES - m.width, m.lane + dL)));
    });
    draw();
    logConsole(`Shifted notes by ${dL} lanes.`);
    return;
  }

  if (cmdUpper === 'WIDTH' && tokens[1]) {
    const valStr = tokens[1];
    const isRelative = valStr.startsWith('+') || valStr.startsWith('-');
    const val = parseInt(valStr);
    if (isNaN(val)) { logConsole("Error: WIDTH には有効な整数値を指定してください。"); return; }

    saveState();
    const targetSet = new Set();
    const baseList = selectedInfoList.length > 0 ? selectedInfoList.map(s => s.note) : notes;
    baseList.forEach(n => {
      if (n.type === 'slide') {
        getTreeNotes(getRootNote(n)).forEach(treeNote => targetSet.add(treeNote));
      } else {
        targetSet.add(n);
      }
    });
    targetSet.forEach(n => {
      if (n.width !== undefined) n.width = Math.max(1, Math.min(TOTAL_LANES - n.lane, isRelative ? n.width + val : val));
      if (n.startWidth !== undefined) n.startWidth = Math.max(1, Math.min(TOTAL_LANES - n.startLane, isRelative ? n.startWidth + val : val));
      if (n.endWidth !== undefined) n.endWidth = Math.max(1, Math.min(TOTAL_LANES - n.endLane, isRelative ? n.endWidth + val : val));
      if (n.intermediates) n.intermediates.forEach(m => m.width = Math.max(1, Math.min(TOTAL_LANES - m.lane, isRelative ? m.width + val : val)));
    });
    draw();
    logConsole(`Updated notes width.`);
    return;
  }

  if (cmdUpper === 'QUANTIZE') {
    const splitVal = tokens[1] ? parseInt(tokens[1]) : parseInt(document.getElementById('splitSelect').value);
    if (isNaN(splitVal)) { logConsole("Error: QUANTIZE には有効な整数値を指定してください。"); return; }
    saveState();
    const interval = BASE_TICKS / splitVal;

    const targetList = selectedInfoList.length > 0 ? selectedInfoList.map(s=>s.note) : notes;
    targetList.forEach(n => {
      if (n.tick !== undefined) n.tick = snapTick(n.tick, interval);
      if (n.startTick !== undefined) n.startTick = snapTick(n.startTick, interval);
      if (n.endTick !== undefined) n.endTick = snapTick(n.endTick, interval);
      if (n.intermediates) n.intermediates.forEach(m => m.tick = snapTick(m.tick, interval));
    });
    invalidateBpmCache();
    draw();
    logConsole(`Quantized notes to 1/${splitVal} grid.`);
    return;
  }

  if ((cmdUpper === 'DUP' || cmdUpper === 'DUPLICATE') && tokens[1]) {
    const dBars = parseFloat(tokens[1]);
    if (isNaN(dBars)) { logConsole("Error: DUP には有効な小節数を指定してください。"); return; }
    saveState();
    const dTicks = dBars * BASE_TICKS;
    if (selectedInfoList.length > 0) {
      const selectedNotes = Array.from(new Set(selectedInfoList.map(s => s.note)));
      const noteIdMap = new Map();
      const midIdMap = new Map();

      selectedNotes.forEach(n => {
        noteIdMap.set(n.id, Date.now() + Math.random());
        if (n.intermediates) {
          n.intermediates.forEach(m => {
            midIdMap.set(m.id, Date.now() + Math.random());
          });
        }
      });

      const duplicatedNotes = selectedNotes.map(n => {
        const copy = JSON.parse(JSON.stringify(n));
        copy.id = noteIdMap.get(n.id);

        if (copy.tick !== undefined) copy.tick = Math.max(0, copy.tick + dTicks);
        if (copy.startTick !== undefined) copy.startTick = Math.max(0, copy.startTick + dTicks);
        if (copy.endTick !== undefined) copy.endTick = Math.max(0, copy.endTick + dTicks);

        if (copy.intermediates) {
          copy.intermediates.forEach(m => {
            m.id = midIdMap.get(m.id) || (Date.now() + Math.random());
            m.tick = Math.max(0, m.tick + dTicks);
          });
        }

        if (copy.parentId && noteIdMap.has(copy.parentId)) {
          copy.parentId = noteIdMap.get(copy.parentId);
          copy.parentMidId = midIdMap.get(copy.parentMidId) || null;
        } else {
          delete copy.parentId;
          delete copy.parentMidId;
          delete copy.branchType;
        }

        return copy;
      });

      notes.push(...duplicatedNotes);
      invalidateBpmCache();
      selectedInfoList = duplicatedNotes.map(n => ({ note: n, mode: 'all' }));
      draw();
      logConsole(`Duplicated selected notes by ${dBars} bars.`);
    }
    return;
  }

  if (cmdUpper === 'MOVE' && tokens[1]) {
    const dBars = parseFloat(tokens[1]);
    if (isNaN(dBars)) { logConsole("Error: MOVE には有効な小節数を指定してください。"); return; }
    saveState();
    const dTicks = dBars * BASE_TICKS;
    const targetSet = new Set();
    const baseList = selectedInfoList.length > 0 ? selectedInfoList.map(s => s.note) : notes;
    baseList.forEach(n => {
      if (n.type === 'slide') {
        getTreeNotes(getRootNote(n)).forEach(treeNote => targetSet.add(treeNote));
      } else {
        targetSet.add(n);
      }
    });
    targetSet.forEach(n => {
      if (n.tick !== undefined) n.tick = Math.max(0, n.tick + dTicks);
      if (n.startTick !== undefined) n.startTick = Math.max(0, n.startTick + dTicks);
      if (n.endTick !== undefined) n.endTick = Math.max(0, n.endTick + dTicks);
      if (n.intermediates) n.intermediates.forEach(m => m.tick = Math.max(0, m.tick + dTicks));
    });
    invalidateBpmCache();
    draw();
    logConsole(`Moved notes and connected branches by ${dBars} bars.`);
    return;
  }

  if (cmdUpper === 'FLIP' || cmdUpper === 'MIRROR') {
    ctxMenuAction('flip');
    return;
  }
  if (cmdUpper === 'FLIPV') {
    ctxMenuAction('flipV');
    return;
  }

  if (cmdUpper === 'UNDO') { undo(); return; }
  if (cmdUpper === 'REDO') { redo(); return; }

  if (!isNaN(parseFloat(rawCmd))) {
    const val = parseFloat(rawCmd);
    const barIdx = Math.max(0, val - 1);
    const targetTick = barIdx * BASE_TICKS;
    jumpToTick(targetTick);
    logConsole(`Jumped to Bar ${val}`);
    return;
  }

  if (cmdUpper === 'SELECT' && tokens[1]) {
    const targetKey = tokens[1].toLowerCase();
    if (targetKey === 'all' || targetKey === '*') {
      selectedInfoList = notes.map(n => ({ note: n, mode: 'all' }));
    } else {
      selectedInfoList = notes.filter(n => n.type === targetKey).map(n => ({ note: n, mode: (n.type==='slide')?'all':'part' }));
    }
    draw();
    logConsole(`Selected ${selectedInfoList.length} notes.`);
    return;
  }

  if (cmdUpper === 'DELETE' && tokens[1]) {
    saveState();
    const targetKey = tokens[1].toLowerCase();
    if (targetKey === 'selected') {
      deleteSelectedNotes();
    } else if (targetKey === 'all' || targetKey === '*') {
      notes = [];
      selectedInfoList = [];
    } else {
      notes = notes.filter(n => n.type !== targetKey);
    }
    invalidateBpmCache();
    draw();
    logConsole(`Deleted notes.`);
    return;
  }

  if (cmdUpper === 'BPM' && tokens[1]) {
    const newBpm = parseFloat(tokens[1]);
    if (isNaN(newBpm)) { logConsole("Error: BPM には有効な数値を指定してください。"); return; }
    document.getElementById('bpmInput').value = newBpm;
    invalidateBpmCache();
    draw();
    logConsole(`Base BPM set to ${newBpm}`);
    return;
  }

  if (cmdUpper === 'SPLIT' && tokens[1]) {
    const val = parseInt(tokens[1]);
    if (isNaN(val)) { logConsole("Error: SPLIT には有効な整数値を指定してください。"); return; }
    document.getElementById('splitSelect').value = val;
    draw();
    logConsole(`Set split to 1/${val}`);
    return;
  }

  if (cmdUpper === 'COUNT') {
    const sub = tokens[1] ? tokens[1].toUpperCase() : '*';
    const counts = getNoteCounts();
    if (sub === '*' || sub === 'COMBO') {
      logConsole(`TOTAL NOTES: ${counts.total} (TAP ${counts.tap} / HOLD ${counts.hold} / SLIDE ${counts.slide})`);
    } else if (sub === 'SLIDE') {
      logConsole(`SLIDE COUNT: ${counts.slideObjects} (COMBO: ${counts.slide})`);
    } else if (sub === 'TAP' || sub === 'HOLD' || sub === 'BPM') {
      logConsole(`${sub} COUNT: ${counts[sub.toLowerCase()]}`);
    } else {
      logConsole(`Error: COUNT の種類は */COMBO/TAP/HOLD/SLIDE/BPM から指定してください。`);
    }
    return;
  }

  if (cmdUpper === 'SPEC') {
    const topic = tokens[1] ? tokens[1].toUpperCase() : '';
    const text = NOTE_SPECS[topic];
    if (text) {
      logConsole(text);
    } else {
      logConsole(`Error: SPEC の項目は ${Object.keys(NOTE_SPECS).filter(k => k).join('/')} から指定してください。`);
    }
    return;
  }

  if (cmdUpper === 'JUDGE') {
    const slides = Array.from(new Set(selectedInfoList.map(s => s.note))).filter(n => n.type === 'slide');
    if (slides.length === 0) {
      logConsole("Error: 判定を確認したいスライドを選択してから実行してください。");
      return;
    }
    slides.sort((a, b) => a.startTick - b.startTick).forEach((n, idx) => {
      logConsole(formatSlideJudgeReport(n, idx + 1));
    });
    return;
  }

  if (cmdUpper === 'CLEAR') {
    consoleLines = [];
    document.getElementById('cmdLogsContainer').innerText = '';
    document.getElementById('modalCmdLogsContainer').innerText = '';
    return;
  }

  if (cmdUpper === 'HELP') {
    logConsole(`コマンド一覧
ZOOM [20-800%]      譜面拡大率
OFFSET [ms]         楽曲オフセット
HISPEED [20-800%]   譜面速度 (ズームに反映)
SHIFT [レーン数]    選択ノーツを左右移動
WIDTH [幅]          ノーツ幅を変更
QUANTIZE [分割数]   時刻を量子化
MOVE [小節数]       選択ノーツを上下移動
DUP [小節数]        選択ノーツを複製
FLIP                左右反転
FLIPV               上下反転
SELECT [種類/*]     ノーツを選択
DELETE [selected/all/種類] 削除
BPM [値]            基本BPMを変更
SPLIT [分割数]      小節分割数を変更
COUNT [*/COMBO/種類] 件数を表示
SPEC [項目]         ノーツの仕様を表示 (SPEC のみで一覧)
JUDGE               選択中スライドの判定位置を表示
EXPERIMENTAL [ON/OFF] 試験的機能の切り替え (指定なしで今の状態を表示)
UNDO                取り消し
REDO                やり直し
CLEAR               画面ログを初期化
キーボードショートカット
Space: 再生/停止
Ctrl+Z/Y: 取り消し/やり直し
Ctrl+C/V/X: コピー/貼付/切取
Ctrl+A: 全選択
Delete: 削除`);
    return;
  }

  logConsole(`Unknown command: ${rawCmd}`);
}
