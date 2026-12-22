// コマンド欄のコマンド: 一覧・SPEC の説明・実行

function logConsole(msg) {
  const text = `> ${msg}`;
  consoleLines.push(text);
  if (consoleLines.length > MAX_CONSOLE_LINES) {
    consoleLines.splice(0, consoleLines.length - MAX_CONSOLE_LINES);
  }
  document.getElementById('cmdLogsContainer').innerText = consoleLines.join('\n');
  const terminal = document.getElementById('cmdTerminal');
  terminal.scrollTop = terminal.scrollHeight;
  showCommandStatus(String(msg)); // command-bar.js の 1 行の結果表示
}

// コマンドの一覧。候補・ヘルプはここから作る
// 足すときは executeSingleCommand にも足す。aliases は互換のために残す昔の名前
const COMMAND_DEFS = [
  { name: 'GO', aliases: ['GOTO'], args: '[小節]', desc: 'その小節へ移動' },
  { name: 'PLAY', aliases: [], args: '', desc: '今の位置から再生' },
  { name: 'PLAYSTART', aliases: ['RESTART'], args: '', desc: '最初から再生' },
  { name: 'STOP', aliases: [], args: '', desc: '停止' },
  { name: 'PREVIEW', aliases: [], args: '', desc: 'プレビューを開く' },
  { name: 'SAVE', aliases: [], args: '', desc: '一時保存' },
  { name: 'EXPORT', aliases: [], args: '', desc: '出力' },
  { name: 'ZOOM', aliases: [], args: '[20-800%]', desc: '譜面の拡大率' },
  { name: 'HISPEED', aliases: ['SPEED'], args: '[20-800%]', desc: '譜面速度' },
  { name: 'OFFSET', aliases: ['TIMING'], args: '[ms]', desc: '楽曲のオフセット' },
  { name: 'BPM', aliases: [], args: '[値]', desc: '基本 BPM' },
  { name: 'SPLIT', aliases: [], args: '[分割数]', desc: '小節の分割数' },
  { name: 'SELECT', aliases: [], args: '[種類/*]', desc: 'ノーツを選ぶ' },
  { name: 'DELETE', aliases: [], args: '[selected/all/種類]', desc: '削除' },
  { name: 'MOVE', aliases: [], args: '[小節数]', desc: '選択を上下に移動' },
  { name: 'SHIFT', aliases: [], args: '[レーン数]', desc: '選択を左右に移動' },
  { name: 'WIDTH', aliases: [], args: '[幅]', desc: '選択の幅を変える' },
  { name: 'DUP', aliases: ['DUPLICATE'], args: '[小節数]', desc: '選択を複製' },
  { name: 'FLIP', aliases: ['MIRROR'], args: '', desc: '選択を左右反転' },
  { name: 'FLIPV', aliases: [], args: '', desc: '選択を上下反転（分岐のあるスライドは不可）' },
  { name: 'QUANTIZE', aliases: [], args: '[分割数]', desc: '選択の時刻を合わせる' },
  { name: 'COUNT', aliases: [], args: '[*/COMBO/種類]', desc: '数を表示' },
  { name: 'SPEC', aliases: [], args: '[項目]', desc: 'ノーツの仕様' },
  { name: 'JUDGE', aliases: [], args: '', desc: '選択中スライドの判定位置' },
  { name: 'EXPERIMENTAL', aliases: ['EXP'], args: '[ON/OFF]', desc: '試験的機能' },
  { name: 'UNDO', aliases: [], args: '', desc: '元に戻す' },
  { name: 'REDO', aliases: [], args: '', desc: 'やり直し' },
  { name: 'CLEAR', aliases: [], args: '', desc: '出力の履歴を消す' },
  { name: 'HELP', aliases: ['?'], args: '', desc: 'ショートカットとコマンドの一覧' },
];

// SPEC コマンドの説明。ノーツ数の数え方などゲームと合わせる仕様を変えたら、ここも直す
const NOTE_SPECS = {
  '': `ノーツ仕様。SPEC [項目] で詳細を表示
TAP     タップノーツ
HOLD    ホールドノーツ
SLIDE   スライドノーツ・判定間隔
MID     スライドの中間ノーツ・分岐
BPM     BPM変更線
SIGN    拍子変更線
COMBO   総ノーツ数の数え方
ERROR   エラーになる条件
TIME    時間の単位
JUDGE   選択中スライドの判定位置を表示するコマンド`,
  TAP: `[TAP]
・1個置くごとにノーツ数 +1
・同じ位置で TAP / SLIDE の始点と重なるとエラー`,
  HOLD: `[HOLD]
・1個置くごとにノーツ数 +1
・同じ位置で他の HOLD と重なるとエラー。TAP / SLIDE とは重ねられる`,
  SLIDE: `[SLIDE]
・ノーツ数 = 始点 + 中間 + 一定間隔判定 + 終点。判定なしの中間と、なくした始点・終点は数えない
・始点・終点は右クリックでなくせる。なくすと判定・音・ノーツ数がなく、ゲームでは表示しない
    HOLD に変換を選ぶと、なくした位置に HOLD を置く。押したままスライドに入れる
・一定間隔判定の間隔は、判定位置の BPM で決まる
    BPM 120 未満        16分 (${BASE_TICKS / 16} tick)
    BPM 120 以上240未満  8分 (${BASE_TICKS / 8} tick)
    BPM 240 以上         4分 (${BASE_TICKS / 4} tick)
・間隔は始点・中間ごとに数え直す。判定なしの中間では数え直さない
・次の始点/中間/終点と同じ位置になる判定は追加しない
・途中で BPM が変わった場合、変わった後の最初の判定から新しい間隔になる
・JUDGE コマンドで選択中スライドの判定位置を確認できる`,
  MID: `[MID / 分岐]
・スライド上に置くと中間ノーツになり、1個ごとにノーツ数 +1
・同じスライドの始点・中間・終点と同じ位置には置けない
・中間ノーツから始点側 / 終点側に分岐を追加できる。各方向 最大${MAX_BRANCHES_PER_DIRECTION}本
・スライドの始点・終点からも、右クリックの「分岐を追加」で分岐できる。最大${MAX_BRANCHES_PER_DIRECTION}本
    始点からは奥へ伸びる分岐（終点を追加）だけ、終点へは手前から合流する分岐（始点を追加）だけ
・分岐の接続点は親スライドの始点・中間・終点として 1 回だけ数える
    親の点をなくしている・判定なしにしているときは、接続点も判定なし。分岐先のほかの点は自由に決められる
・分岐のあるスライドは上下反転できない。左右反転はできる
・判定なしの中間: パレットの「MID 判定なし」か、中間の右クリック →「判定なしにする」で作る
    判定・ノーツ音・ノーツ数なし。ゲームでは表示せず、エディタでは紫の破線で出す
    始点と終点の間の空間として扱い、一定間隔判定も数え直さない
    分岐もつなげられる。接続点には判定も音も無い`,
  BPM: `[BPM変更線]
・曲の途中でテンポが変わる位置に置き、そこから後ろの BPM を変更する
・変わるのはノーツが来るタイミングだけ。ゲーム画面ではノーツの流れる速さは常に一定で、
  ソフランにはならない。テンポが上がるとノーツの間隔が詰まって見える
・エディタの再生プレビューは拍を基準に流れるため、テンポが上がるとスクロールが速くなる。
  ゲームの見え方とは異なる
・新しく置いた線の初期値は、その位置で使われている BPM
・同じ位置に 2 本以上あるとエラー
・ノーツ数には含まれない
・スライドの判定間隔にも影響する`,
  SIGN: `[拍子変更線]
・小節の長さを変える。最初は 4/4 で、3/4 なら 1小節 = ${BASE_TICKS * 3 / 4} tick
・線のある位置から新しい小節が始まる。線が小節の途中にあると、その前の小節は途中で切れる
・変わるのは小節線の位置と小節番号だけ。ノーツが来るタイミングや流れる速さは変わらない
・ゲームの小節線も同じ位置に引かれる
・分割数の線は、どの小節も頭から 4/4 の 1小節÷分割数 の刻みで引き、置く位置もこれに合わせる
・拍は分母の音符で数える。6/8 なら 8分音符が 1拍
・新しく置いた線の初期値は、その位置で使われている拍子。右クリックで変更する
・同じ位置に 2 本以上あるとエラー
・ノーツ数には含まれない`,
  COMBO: `[総ノーツ数]
TAP + HOLD + SLIDE の始点・中間・一定間隔判定・終点
・判定なしの中間・なくした始点と終点・BPM変更線・拍子変更線は含まない
・COUNT コマンドで現在の譜面の値と内訳を確認できる
・出力ファイルの meta.totalNotes にも同じ値が入る`,
  ERROR: `[エラー条件] エラーがあるとプレビュー・出力できない
・小節の範囲外にノーツがある
・楽曲を読み込んでいるとき、楽曲の長さを超えてノーツがある
・スライドの始点/中間/終点が同じ位置に重複している
・同じ位置でノーツが重なっている。スライドは始点で見る。始点をなくしたスライドと、分岐の接続点から始まるスライドは見ない。HOLD は HOLD 同士だけ
・BPM変更線が同じ位置に重複している
・拍子変更線が同じ位置に重複している`,
  TIME: `[時間の単位]
・1小節 = ${BASE_TICKS} tick、4分音符 = ${BASE_TICKS / 4} tick。小節の長さは拍子変更線で変わる
・秒数 = tick / (BPM × 8)。BPM変更線ごとに区間を分けて計算する
・オフセット(ms)は楽曲の再生位置を前後にずらす
・ゲームではこの秒数を基準に、ノーツを一定の速さで流す`
};

const SLIDE_JUDGE_KIND_LABELS = { start: '始点', mid: '中間', tick: '判定', end: '終点' };

// 拍は拍子の分母の音符で数える。6/8 なら 8分音符が 1拍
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
    const note = p.shared ? '  ※分岐の接続点。親の点として数える' : '';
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
  // UNDO / REDO は履歴そのものを動かすので、まとめずに実行する
  if (commands.some(c => /^(UNDO|REDO)\b/i.test(c))) {
    commands.forEach(cmdStr => executeSingleCommand(cmdStr));
    return;
  }
  // | でつないだ分を 1 回の取り消しで戻せるようにする。譜面が変わったときだけ記録する
  syncBranchNodes();
  const before = chartSnapshot();
  undoBatchDepth++;
  try {
    commands.forEach(cmdStr => executeSingleCommand(cmdStr));
  } finally {
    undoBatchDepth--;
  }
  syncBranchNodes();
  if (chartSnapshot() !== before) {
    pushUndoSnapshot(before);
    invalidateBpmCache();
    triggerAutoSave();
  }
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
      logConsole(`拡大率 ${Math.round(zoomY * 100)}%`);
    }
    return;
  }

  if ((cmdUpper === 'OFFSET' || cmdUpper === 'TIMING') && tokens[1]) {
    const valMs = parseFloat(tokens[1]);
    if (isNaN(valMs)) { logConsole("Error: OFFSET には有効な数値を指定してください。"); return; }
    document.getElementById('audioOffsetInput').value = valMs;
    updateAudioConfig();
    logConsole(`オフセット ${valMs} ms`);
    return;
  }

  if (cmdUpper === 'EXPERIMENTAL' || cmdUpper === 'EXP') {
    const arg = (tokens[1] || '').toUpperCase();
    if (arg === '') {
      logConsole(`試験的機能: ${experimentalEnabled ? 'ON' : 'OFF'}。EXPERIMENTAL ON / OFF で切り替え`);
    } else if (arg === 'ON' || arg === 'OFF') {
      setExperimental(arg === 'ON');
      logConsole(`試験的機能 ${arg}`);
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
      logConsole(`譜面速度 ${clampZoomPercent(percent)}%`);
    } else {
      logConsole(`Error: HISPEED は ${MIN_ZOOM_PERCENT}~${MAX_ZOOM_PERCENT}% の範囲で指定してください。`);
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
      if (n.lane !== undefined) n.lane = Math.max(0, Math.min(TOTAL_LANES - (n.width || 1), n.lane + dL));
      if (n.startLane !== undefined) n.startLane = Math.max(0, Math.min(TOTAL_LANES - (n.startWidth || 1), n.startLane + dL));
      if (n.endLane !== undefined) n.endLane = Math.max(0, Math.min(TOTAL_LANES - (n.endWidth || 1), n.endLane + dL));
      if (n.intermediates) n.intermediates.forEach(m => m.lane = Math.max(0, Math.min(TOTAL_LANES - m.width, m.lane + dL)));
    });
    draw();
    logConsole(`${dL} レーン移動`);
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
    logConsole(`幅を変更`);
    return;
  }

  if (cmdUpper === 'QUANTIZE') {
    const splitVal = tokens[1] ? parseInt(tokens[1]) : parseInt(document.getElementById('splitSelect').value);
    if (isNaN(splitVal)) { logConsole("Error: QUANTIZE には有効な整数値を指定してください。"); return; }
    saveState();
    const interval = BASE_TICKS / splitVal;

    const targetList = selectedInfoList.length > 0 ? selectedInfoList.map(s => s.note) : notes;
    targetList.forEach(n => {
      if (n.tick !== undefined) n.tick = snapTick(n.tick, interval);
      if (n.startTick !== undefined) n.startTick = snapTick(n.startTick, interval);
      if (n.endTick !== undefined) n.endTick = snapTick(n.endTick, interval);
      if (n.intermediates) n.intermediates.forEach(m => m.tick = snapTick(m.tick, interval));
    });
    invalidateBpmCache();
    draw();
    logConsole(`1/${splitVal} に合わせた`);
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
          copy.parentMidId = isEdgeBranchAnchor(copy.parentMidId) ? copy.parentMidId : (midIdMap.get(copy.parentMidId) || null);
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
      logConsole(`${dBars} 小節先に複製`);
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
    logConsole(`${dBars} 小節移動`);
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
    logConsole(`${val} 小節目へ移動`);
    return;
  }

  if (cmdUpper === 'SELECT' && tokens[1]) {
    const targetKey = tokens[1].toLowerCase();
    if (targetKey === 'all' || targetKey === '*') {
      selectedInfoList = notes.map(n => ({ note: n, mode: 'all' }));
    } else {
      selectedInfoList = notes.filter(n => n.type === targetKey).map(n => ({ note: n, mode: n.type === 'slide' ? 'all' : 'part' }));
    }
    draw();
    logConsole(`${selectedInfoList.length} 個を選択`);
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
    logConsole(`削除`);
    return;
  }

  if (cmdUpper === 'BPM' && tokens[1]) {
    const newBpm = parseFloat(tokens[1]);
    if (isNaN(newBpm)) { logConsole("Error: BPM には有効な数値を指定してください。"); return; }
    document.getElementById('bpmInput').value = newBpm;
    invalidateBpmCache();
    draw();
    logConsole(`基本 BPM ${newBpm}`);
    return;
  }

  if (cmdUpper === 'SPLIT' && tokens[1]) {
    const val = parseInt(tokens[1]);
    if (isNaN(val)) { logConsole("Error: SPLIT には有効な整数値を指定してください。"); return; }
    if (!setSplit(val)) {
      logConsole(`Error: SPLIT は ${[...document.getElementById('splitSelect').options].map(o => o.value).join('/')} から指定してください。`);
      return;
    }
    draw();
    logConsole(`分割 1/${val}`);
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
    showCommandStatus('');
    return;
  }

  if (cmdUpper === 'GO' || cmdUpper === 'GOTO') {
    const bar = parseInt(tokens[1], 10);
    if (!Number.isFinite(bar) || bar < 1 || bar > 9999) { logConsole('Error: GO には 1〜9999 の小節番号を指定してください。'); return; }
    let target = null;
    forEachBar(Infinity, (start, number) => { if (number === bar) { target = start; return false; } return number < bar; });
    if (target === null) target = (bar - 1) * BASE_TICKS;
    jumpToTick(target);
    logConsole(`${bar} 小節目へ移動`);
    return;
  }

  if (cmdUpper === 'PLAY') { playFromCurrent(); return; }
  if (cmdUpper === 'PLAYSTART' || cmdUpper === 'RESTART') { playFromStart(); return; }
  if (cmdUpper === 'STOP') { if (isPlaying) stopPlay(); return; }
  if (cmdUpper === 'PREVIEW') { openPreview(); return; }
  if (cmdUpper === 'SAVE') { saveTempData(); return; }
  if (cmdUpper === 'EXPORT') { exportData(); return; }

  if (cmdUpper === 'HELP' || cmdUpper === '?') {
    openHelpModal();
    return;
  }

  logConsole(`Error: 知らないコマンドです: ${tokens[0]}。HELP で一覧を表示`);
}
