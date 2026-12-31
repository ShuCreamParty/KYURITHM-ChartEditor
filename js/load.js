// 画面の大きさ、ツール、楽曲と譜面の読み込み、ズーム、エラーチェック

// ===== 画面とツール =====
function resizeCanvas() {
  const container = document.getElementById('editor-container');
  const uiCol = document.getElementById('editor-ui-column');

  viewWidth = container.clientWidth - uiCol.offsetWidth;
  viewHeight = container.clientHeight;
  fitCanvas(canvas, ctx, viewWidth, viewHeight);
  canvas.style.width = `${viewWidth}px`;

  const minimapCol = document.getElementById('minimap-column');
  minimapWidth = minimapCol.clientWidth;
  minimapHeight = minimapCol.clientHeight;
  fitCanvas(minimapCanvas, mCtx, minimapWidth, minimapHeight);

  if (!redStripePattern) initRedPattern();
  closeSettingsModal();
  draw();
}
window.addEventListener('resize', resizeCanvas);

// 高解像度の画面でもぼやけないよう、画面の倍率の分だけ細かく描く。描く側は表示上の px のまま使える
function fitCanvas(target, context, width, height) {
  const ratio = window.devicePixelRatio || 1;
  target.width = Math.max(1, Math.round(width * ratio));
  target.height = Math.max(1, Math.round(height * ratio));
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function selectTool(type) {
  document.querySelectorAll('.palette-btn').forEach(btn => btn.classList.remove('active'));
  if (currentTool === type) {
    currentTool = null;
  } else {
    currentTool = type;
    const btn = document.querySelector(`.btn-${type}`);
    if (btn) btn.classList.add('active');
  }
  requestGuideDraw(); // 置く前のノーツの見た目を切り替える
}

// ===== 分割数 =====
// 値は splitSelect が持ち、画面にはボタンを出す。選択肢にない値は使わない
function setSplit(value) {
  const select = document.getElementById('splitSelect');
  if (![...select.options].some(o => o.value === String(value))) return false;
  select.value = String(value);
  document.querySelectorAll('#splitButtons button').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.split === select.value));
  });
  return true;
}

// 1 つ粗く（-1）・細かく（1）する
function stepSplit(direction) {
  const select = document.getElementById('splitSelect');
  const next = select.options[select.selectedIndex + direction];
  if (next && setSplit(next.value)) draw();
}

function initSplitButtons() {
  const select = document.getElementById('splitSelect');
  document.getElementById('splitButtons').innerHTML = [...select.options].map(o =>
    `<button type="button" data-split="${o.value}" onclick="setSplit(${o.value}); draw()">${o.value}</button>`).join('');
  setSplit(select.value);
}

initSplitButtons();

// ===== 読み込み =====
// <audio> のシークは MP3 などで後半ほどずれるので、全体を AudioBuffer にデコードして使う
async function loadAudio(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (loadedAudioFileName && loadedAudioFileName !== file.name) {
    const accepted = confirm(`譜面に記録されている楽曲名（${loadedAudioFileName}）と異なりますが読み込みますか？`);
    if (!accepted) {
      e.target.value = '';
      return;
    }
  }

  const actx = getAudioContext();
  if (!actx) {
    alert("このブラウザは Web Audio API に対応していないため、楽曲を再生できません。");
    return;
  }

  audioChangeSeq++;
  isAudioDecoding = true;
  showNotification(`楽曲を読み込み中です: ${file.name}`);
  try {
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await actx.decodeAudioData(arrayBuffer);
    audioBuffer = decoded;
    audioSourceBlob = file;
    loadedAudioFileName = file.name;
    updateAudioNameDisplays(loadedAudioFileName);
    markChartChanged();
    triggerAutoSave();
    draw();
    showNotification(`楽曲を読み込みました: ${file.name}`);
    saveAudioBackup(file);
  } catch (err) {
    console.error('Failed to decode the audio file.', err);
    alert("楽曲ファイルの読み込みに失敗しました。対応していない形式の可能性があります。");
  } finally {
    isAudioDecoding = false;
    e.target.value = '';
  }
}

function loadJsonData(e) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (event) => {
    try {
      const data = JSON.parse(event.target.result);
      if (data.notes && Array.isArray(data.notes)) {
        if (notes.length > 0 && !confirm("現在の編集データは破棄されますがよろしいですか？")) {
          e.target.value = '';
          return;
        }
        saveState();

        notes = data.notes.map(n => {
          if (n.type === 'slide' && n.sections) {
            const startNode = n.sections[0].from;
            const endNode = n.sections[n.sections.length - 1].to;
            const inters = n.sections.slice(0, -1).map(s => ({
              id: s.to.id || (Date.now() + Math.random()),
              lane: s.to.lane,
              width: s.to.width,
              tick: s.to.tick,
              ...(s.to.noJudge ? { noJudge: true } : {}) // 判定なしの中間
            }));
            const curves = n.sections.map(s => s.curve || 'linear');

            const loadedSlide = {
              id: n.id || Date.now() + Math.random(),
              type: 'slide',
              startLane: startNode.lane,
              startWidth: startNode.width,
              startTick: startNode.tick,
              endLane: endNode.lane,
              endWidth: endNode.width,
              endTick: endNode.tick,
              intermediates: inters,
              sectionCurves: curves,
              ...(startNode.noJudge ? { startNoJudge: true } : {}), // なくした始点・終点
              ...(endNode.noJudge ? { endNoJudge: true } : {})
            };

            if (n.parentId) {
              loadedSlide.parentId = n.parentId;
              loadedSlide.parentMidId = n.parentMidId;
              loadedSlide.branchType = n.branchType;
            }

            return loadedSlide;
          }
          if (n.type === 'bpm' && n.bpm !== undefined) {
            n.bpm = parseFloat(n.bpm);
          }
          if (n.type === 'signature') {
            n.numerator = parseInt(n.numerator) || 4;
            n.denominator = parseInt(n.denominator) || 4;
          }
          return n;
        });

        if (data.meta) {
          if (data.meta.bpm) document.getElementById('bpmInput').value = data.meta.bpm;
          if (data.meta.offset !== undefined) document.getElementById('audioOffsetInput').value = data.meta.offset;
          if (data.meta.split) setSplit(data.meta.split);
          if (data.meta.audioFileName) {
            loadedAudioFileName = data.meta.audioFileName;
            updateAudioNameDisplays(loadedAudioFileName);
            logConsole(`譜面を読み込みました（楽曲: ${loadedAudioFileName}）`);
          }
        }
        applyChartMeta(data.meta);
        clearLoop(); // 前の譜面の範囲は使えない

        invalidateBpmCache();
        updateAudioConfig();
        triggerAutoSave();
        selectedInfoList = [];
        jumpToTick(0);
        logConsole("譜面を読み込みました");
        showNotification("譜面データを読み込みました");
      } else {
        alert("無効なJSONフォーマットです。");
      }
    } catch (err) {
      alert("JSONの読み込みに失敗しました: " + err.message);
    }
  };
  // ドロップで譜面と楽曲を続けて読むとき、読み終わりを待てるようにする
  return new Promise(resolve => {
    reader.onloadend = () => resolve();
    reader.readAsText(file);
  });
}

// ===== スクロールとズーム =====
function jumpToTick(targetTick) {
  const effHeight = getEffectiveBarHeight();
  scrollY = clampScrollY((targetTick / BASE_TICKS) * effHeight - JUDGE_LINE_Y_OFFSET);
  draw();
}

function changeZoom(delta) {
  const oldZoom = zoomY;
  const newZoom = Math.max(MIN_ZOOM_PERCENT / 100, Math.min(MAX_ZOOM_PERCENT / 100, zoomY + delta));
  if (oldZoom === newZoom) return;

  const oldEffHeight = BAR_HEIGHT * oldZoom;
  const pivotTick = ((JUDGE_LINE_Y_OFFSET + scrollY) / oldEffHeight) * BASE_TICKS;

  zoomY = newZoom;
  const newEffHeight = getEffectiveBarHeight();
  scrollY = clampScrollY((pivotTick / BASE_TICKS) * newEffHeight - JUDGE_LINE_Y_OFFSET);

  document.getElementById('zoomLabel').value = Math.round(zoomY * 100);
  draw();
}

function setZoomPercent(value) {
  const percent = clampZoomPercent(value);
  const delta = percent / 100 - zoomY;
  if (delta !== 0) changeZoom(delta);
  document.getElementById('zoomLabel').value = Math.round(zoomY * 100);
}

// ===== ノーツの補助 =====
function normalizeSelections() {
  selectedInfoList.forEach(s => {
    if (s.note.type === 'slide') {
      s.mode = 'all';
    }
  });
}

// スライドのその tick でのレーン位置と幅
function getSlideStateAtTick(slideNote, tick) {
  const nodes = [
    { lane: slideNote.startLane, width: slideNote.startWidth, tick: slideNote.startTick },
    ...(slideNote.intermediates || []),
    { lane: slideNote.endLane, width: slideNote.endWidth, tick: slideNote.endTick }
  ].sort((a, b) => a.tick - b.tick);

  const sectionCurves = slideNote.sectionCurves || [];

  if (tick <= nodes[0].tick) return { lane: nodes[0].lane, width: nodes[0].width };
  if (tick >= nodes[nodes.length - 1].tick) return { lane: nodes[nodes.length - 1].lane, width: nodes[nodes.length - 1].width };

  for (let i = 0; i < nodes.length - 1; i++) {
    const n0 = nodes[i], n1 = nodes[i + 1];
    if (tick >= n0.tick && tick <= n1.tick) {
      let t = (tick - n0.tick) / (n1.tick - n0.tick);
      const curve = sectionCurves[i] || 'linear';

      // ゲームの LongNote.Ease と同じ式。in は始点側、out は終点側で大きく動く
      if (curve === 'in_curve') {
        t = 1 - (1 - t) * (1 - t);
      } else if (curve === 'out_curve') {
        t = t * t;
      }

      const lane = n0.lane + (n1.lane - n0.lane) * t;
      const width = n0.width + (n1.width - n0.width) * t;
      return { lane, width };
    }
  }
  return { lane: slideNote.startLane, width: slideNote.startWidth };
}

// ===== エラーチェック =====
// 譜面・楽曲・オフセットが変わったときだけ調べ直す。変えた所で markChartChanged を呼び、次の draw で調べる
let chartChanged = true;

function markChartChanged() {
  chartChanged = true;
}

// ノーツの頭の位置。スライドは始点
function getNoteHead(n) {
  return n.type === 'slide'
    ? { lane: n.startLane, width: n.startWidth, tick: n.startTick }
    : { lane: n.lane, width: n.width, tick: n.tick };
}

// 2 つが同じ位置に重なってエラーになるか。置くときの重なり防止（placeNote）にも使う
function notesConflict(a, b) {
  if (isLineNote(a) || isLineNote(b)) return a.type === b.type && a.tick === b.tick;
  if (a.startNoJudge || b.startNoJudge) return false; // 始点をなくしたスライドは、始点の位置にノーツを置ける
  if (isBranchStartConnect(a) || isBranchStartConnect(b)) return false; // 分岐の接続点から始まるスライドの始点は親の点なので見ない
  if ((a.type === 'hold') !== (b.type === 'hold')) return false;
  const p = getNoteHead(a), q = getNoteHead(b);
  return p.tick === q.tick && p.lane < q.lane + q.width && q.lane < p.lane + p.width;
}

// 結果は errorListObjects（一覧とミニマップ）と overlapErrorRects（譜面上の赤い印。レーンと tick）に入れる
function checkErrors() {
  overlapErrorRects = [];
  errorListObjects = [];

  const endTick = getTotalChartBars() * BASE_TICKS;
  const audioEndTick = audioBuffer
    ? timeToTick(Math.max(0, getAudioDuration() - audioOffset))
    : Infinity;
  const addError = (reason, tick, lane = 0, width = TOTAL_LANES) => {
    errorListObjects.push({ reason, tick });
    overlapErrorRects.push({ lane, width, tick });
  };

  const notesByTick = new Map(); // 同じ時刻のものだけ比べる
  notes.forEach(n => {
    const head = getNoteHead(n);
    const maxTick = n.type === 'slide' ? n.endTick : n.tick;
    if (head.tick < HEAD_TICKS || maxTick > endTick) addError('小節外にノーツが存在', head.tick, head.lane, head.width);
    if (maxTick > audioEndTick) addError('楽曲の演奏時間を超えてノーツが存在', head.tick, head.lane, head.width);

    if (n.type === 'slide' && n.intermediates) {
      const ticks = [n.startTick, ...n.intermediates.map(m => m.tick), n.endTick];
      const duplicated = ticks.find((t, i) => ticks.indexOf(t) !== i);
      if (duplicated !== undefined) errorListObjects.push({ reason: '中間ノーツが同じ位置に重複', tick: duplicated });
    }

    if (!notesByTick.has(head.tick)) notesByTick.set(head.tick, []);
    notesByTick.get(head.tick).push(n);
  });

  notesByTick.forEach((list, tick) => {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (!notesConflict(a, b)) continue;
        if (isLineNote(a)) {
          addError(a.type === 'bpm' ? 'BPM変更線が重複' : '拍子変更線が重複', tick);
          continue;
        }
        const p = getNoteHead(a), q = getNoteHead(b);
        const left = Math.max(p.lane, q.lane);
        addError('ノーツが重複', tick, left, Math.min(p.lane + p.width, q.lane + q.width) - left);
      }
    }
  });

  errorListObjects.sort((a, b) => a.tick - b.tick);
  renderErrorPanel();
}

const MAX_ERROR_ITEMS = 100; // 一覧に出す数。まとめて重ねたときに画面が止まらないようにする

function renderErrorPanel() {
  const listEl = document.getElementById('error-list');
  listEl.innerHTML = '';
  document.getElementById('error-count').innerText = errorListObjects.length;
  // 1 件以上のときだけ赤くして一覧を出す
  const hasErrors = errorListObjects.length > 0;
  document.getElementById('error-panel').classList.toggle('has-errors', hasErrors);
  document.getElementById('error-mark').textContent = hasErrors ? '⚠' : '✓';
  document.getElementById('btnPreview').disabled = hasErrors; // エラーがあるとプレビューできない
  document.getElementById('error-panel').title = hasErrors ? '項目を押すとその位置へ移動' : 'エラーなし';

  errorListObjects.slice(0, MAX_ERROR_ITEMS).forEach(err => {
    const li = document.createElement('li');
    const position = document.createElement('span');
    position.className = 'error-position';
    position.textContent = formatBarBeat(err.tick);
    li.append(position, err.reason);
    li.onclick = () => jumpToTick(err.tick);
    listEl.appendChild(li);
  });
  if (errorListObjects.length > MAX_ERROR_ITEMS) {
    const li = document.createElement('li');
    li.className = 'error-more';
    li.textContent = `ほか ${errorListObjects.length - MAX_ERROR_ITEMS} 件`;
    listEl.appendChild(li);
  }
}
