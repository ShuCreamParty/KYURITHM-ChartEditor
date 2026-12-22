// 画面の大きさ、ツール、楽曲と譜面の読み込み、ズーム、エラーチェック

// ===== 画面とツール =====
function resizeCanvas() {
  const container = document.getElementById('editor-container');
  const uiCol = document.getElementById('editor-ui-column');

  canvas.width = container.clientWidth - uiCol.clientWidth;
  canvas.height = container.clientHeight;

  const minimapCol = document.getElementById('minimap-column');
  minimapCanvas.width = minimapCol.clientWidth;
  minimapCanvas.height = minimapCol.clientHeight;

  if (!redStripePattern) initRedPattern();
  closeSettingsModal();
  draw();
}
window.addEventListener('resize', resizeCanvas);

function selectTool(type) {
  document.querySelectorAll('.palette-btn').forEach(btn => btn.classList.remove('active'));
  if (currentTool === type) {
    currentTool = null;
  } else {
    currentTool = type;
    const btn = document.querySelector(`.btn-${type}`);
    if (btn) btn.classList.add('active');
  }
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
function checkErrors() {
  overlapErrorRects = [];
  errorListObjects = [];

  const errorListEl = document.getElementById('error-list');
  const errorCountEl = document.getElementById('error-count');
  errorListEl.innerHTML = '';

  const totalBars = getTotalChartBars();
  const mainTotalTicks = totalBars * BASE_TICKS;
  const laneAreaWidth = canvas.width - (LANE_OFFSET_X * 2);
  const laneWidth = laneAreaWidth / TOTAL_LANES;

  const maxAudioTick = audioBuffer
    ? timeToTick(Math.max(0, getAudioDuration() - audioOffset))
    : Infinity;

  const effHeight = getEffectiveBarHeight();

  notes.forEach(n => {
    const minT = (n.type === 'slide') ? n.startTick : n.tick;
    const maxT = (n.type === 'slide') ? n.endTick : n.tick;

    if (minT < HEAD_TICKS || maxT > mainTotalTicks) {
      errorListObjects.push({ reason: '小節外にノーツが存在', tick: minT });
      const x = LANE_OFFSET_X + (n.lane !== undefined ? n.lane : n.startLane) * laneWidth;
      const w = (n.width !== undefined ? n.width : n.startWidth) * laneWidth;
      const y = canvas.height - ((minT / BASE_TICKS) * effHeight - scrollY);
      overlapErrorRects.push({ x, y: y - 6, w, h: 12 });
    }

    if (maxT > maxAudioTick) {
      errorListObjects.push({ reason: '楽曲の演奏時間を超えてノーツが存在', tick: minT });
      const x = LANE_OFFSET_X + (n.lane !== undefined ? n.lane : n.startLane) * laneWidth;
      const w = (n.width !== undefined ? n.width : n.startWidth) * laneWidth;
      const y = canvas.height - ((minT / BASE_TICKS) * effHeight - scrollY);
      overlapErrorRects.push({ x, y: y - 6, w, h: 12 });
    }

    if (n.type === 'slide' && n.intermediates) {
      const allTicks = [n.startTick, ...n.intermediates.map(m => m.tick), n.endTick];
      const hasDup = allTicks.some((val, idx) => allTicks.indexOf(val) !== idx);
      if (hasDup) {
        errorListObjects.push({ reason: '中間ノーツが同じ小節線上に重複', tick: n.startTick });
      }
    }
  });

  for (let i = 0; i < notes.length; i++) {
    for (let j = i + 1; j < notes.length; j++) {
      const a = notes[i], b = notes[j];

      if (isLineNote(a) || isLineNote(b)) continue;
      if (a.startNoJudge || b.startNoJudge) continue; // 始点をなくしたスライドは、始点の位置にノーツを置ける
      if (isBranchStartConnect(a) || isBranchStartConnect(b)) continue; // 分岐の接続点から始まるスライドの始点は親の点なので見ない
      if ((a.type === 'hold' && b.type !== 'hold') || (b.type === 'hold' && a.type !== 'hold')) continue;

      const tickA = a.tick !== undefined ? a.tick : a.startTick;
      const tickB = b.tick !== undefined ? b.tick : b.startTick;
      const laneA = a.lane !== undefined ? a.lane : a.startLane;
      const laneB = b.lane !== undefined ? b.lane : b.startLane;
      const wA = a.width !== undefined ? a.width : a.startWidth;
      const wB = b.width !== undefined ? b.width : b.startWidth;

      if (tickA === tickB) {
        const overlapL = Math.max(laneA, laneB);
        const overlapR = Math.min(laneA + wA, laneB + wB);

        if (overlapL < overlapR) {
          const ox = LANE_OFFSET_X + overlapL * laneWidth;
          const ow = (overlapR - overlapL) * laneWidth;
          const oy = canvas.height - ((tickA / BASE_TICKS) * effHeight - scrollY);

          overlapErrorRects.push({ x: ox, y: oy - 6, w: ow, h: 12 });
          errorListObjects.push({ reason: '同一小節線上で重複あり', tick: tickA });
        }
      }
    }
  }

  const bpmTicks = new Set();
  notes.filter(n => n.type === 'bpm').forEach(n => {
    if (bpmTicks.has(n.tick)) {
      errorListObjects.push({ reason: 'BPM変更線が同じ位置に重複', tick: n.tick });
      const y = canvas.height - ((n.tick / BASE_TICKS) * effHeight - scrollY);
      overlapErrorRects.push({ x: LANE_OFFSET_X, y: y - 6, w: laneAreaWidth, h: 12 });
    }
    bpmTicks.add(n.tick);
  });

  const signatureTicks = new Set();
  notes.filter(n => n.type === 'signature').forEach(n => {
    if (signatureTicks.has(n.tick)) {
      errorListObjects.push({ reason: '拍子変更線が同じ位置に重複', tick: n.tick });
      const y = canvas.height - ((n.tick / BASE_TICKS) * effHeight - scrollY);
      overlapErrorRects.push({ x: LANE_OFFSET_X, y: y - 6, w: laneAreaWidth, h: 12 });
    }
    signatureTicks.add(n.tick);
  });

  errorCountEl.innerText = errorListObjects.length;
  // 1 件以上のときだけ赤くして一覧を出す
  const hasErrors = errorListObjects.length > 0;
  document.getElementById('error-panel').classList.toggle('has-errors', hasErrors);
  document.getElementById('error-mark').textContent = hasErrors ? '⚠' : '✓';
  document.getElementById('btnPreview').disabled = hasErrors; // エラーがあるとプレビューできない
  document.getElementById('error-panel').title = hasErrors ? '項目を押すとその位置へ移動' : 'エラーなし';
  if (hasErrors) {
    errorListObjects.forEach(err => {
      const li = document.createElement('li');
      li.innerText = err.reason;
      li.onclick = () => jumpToTick(err.tick);
      errorListEl.appendChild(li);
    });
  }
}
