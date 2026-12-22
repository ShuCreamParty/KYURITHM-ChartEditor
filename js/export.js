// 一時保存と書き出し

// ===== ファイル名 =====
function sanitizeFileNamePart(text) {
  return String(text).replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/\s+/g, '_').trim();
}

function getTitleForFileName() {
  const title = chartMeta.title || loadedAudioFileName.replace(/\.[^/.]+$/, '');
  return sanitizeFileNamePart(title) || 'untitled';
}

// 例: 楽曲名_ELUSIVE_Lv9。書き出すときは難易度とレベルが必ず入っている
function getExportFileBaseName() {
  return `${getTitleForFileName()}_${chartMeta.difficulty}_Lv${chartMeta.level}`;
}

// 例: 楽曲名_temp_20261023_1530。一時保存は難易度が未定でもよいので日時を使う
function getTempFileBaseName() {
  return `${getTitleForFileName()}_temp_${getTimestampForFileName()}`;
}

function getTimestampForFileName() {
  const d = new Date();
  const pad = v => String(v).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

// ===== 一時保存 =====
function saveTempData() {
  writeChartBackup(); // オートセーブ OFF でもブラウザに保存する
  syncBranchNodes();
  const chartData = {
    meta: buildEditorMeta(),
    notes: notes
  };

  const blob = new Blob([JSON.stringify(chartData, null, 2)], { type: 'application/json' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${getTempFileBaseName()}.json`;
  a.click();
  window.URL.revokeObjectURL(url);
  showNotification("一時保存ファイルを保存しました");
}

// ===== 書き出し =====
function initExportForm() {
  const difficultySelect = document.getElementById('exportDifficultySelect');
  difficultySelect.innerHTML = '<option value="">選択してください</option>' +
    DIFFICULTIES.map(d => `<option value="${d}">${d}</option>`).join('');

  const levelSelect = document.getElementById('exportLevelSelect');
  let levelOptions = '<option value="">選択してください</option>';
  for (let lv = MIN_LEVEL; lv <= MAX_LEVEL; lv++) {
    levelOptions += `<option value="${lv}">${lv}</option>`;
  }
  levelSelect.innerHTML = levelOptions;
}

function isExportModalOpen() {
  return document.getElementById('modal-export-overlay').style.display === 'flex';
}

// 確認のため、入力済みでも必ずフォームを出す
function exportData() {
  if (isPlaying) return;
  syncBranchNodes();
  if (isAudioDecoding) {
    alert("楽曲ファイルを読み込み中です。\n読み込みが完了してから出力してください。");
    return;
  }
  if (!audioBuffer) {
    alert("楽曲ファイルが設定されていません。\n右サイドバーの「楽曲を選択」から選んでください。");
    return;
  }
  if (errorListObjects.length > 0) {
    alert("譜面にエラーがあるため出力できません。\n右サイドバーのエラーリストをご確認ください。");
    return;
  }

  const defaultTitle = loadedAudioFileName ? loadedAudioFileName.replace(/\.[^/.]+$/, '') : '';
  document.getElementById('exportTitleInput').value = chartMeta.title || defaultTitle;
  document.getElementById('exportArtistInput').value = chartMeta.artist;
  document.getElementById('exportDifficultySelect').value = chartMeta.difficulty;
  document.getElementById('exportLevelSelect').value = chartMeta.level !== null ? String(chartMeta.level) : '';
  document.getElementById('exportDesignerInput').value = chartMeta.chartDesigner;

  document.getElementById('exportAudioFileName').textContent = loadedAudioFileName || '未選択';
  document.getElementById('exportBpm').textContent = parseFloat(document.getElementById('bpmInput').value);
  document.getElementById('exportTotalNotes').textContent = getNoteCounts().total;

  document.getElementById('modal-export-overlay').style.display = 'flex';
  document.getElementById('exportTitleInput').focus();
}

function readExportForm() {
  const level = parseInt(document.getElementById('exportLevelSelect').value);
  return {
    title: document.getElementById('exportTitleInput').value.trim(),
    artist: document.getElementById('exportArtistInput').value.trim(),
    difficulty: document.getElementById('exportDifficultySelect').value,
    level: isNaN(level) ? null : level,
    chartDesigner: document.getElementById('exportDesignerInput').value.trim()
  };
}

// キャンセルしても入力途中の内容は残す
function closeExportModal() {
  chartMeta = readExportForm();
  triggerAutoSave();
  document.getElementById('modal-export-overlay').style.display = 'none';
}

function confirmExport() {
  const form = readExportForm();
  const missing = [];
  if (!form.title) missing.push('楽曲名');
  if (!form.artist) missing.push('楽曲作者名');
  if (!form.difficulty) missing.push('難易度');
  if (form.level === null) missing.push('難易度レベル');
  if (!form.chartDesigner) missing.push('譜面作成者');
  if (missing.length > 0) {
    alert(`次の項目を入力してください:\n${missing.join('\n')}`);
    return;
  }

  chartMeta = form;
  triggerAutoSave();
  document.getElementById('modal-export-overlay').style.display = 'none';
  writeExportFile();
}

// ゲームが読む形の譜面データ。書き出しとプレビューで共通
function buildChartData() {
  syncBranchNodes();
  const sortedNotes = JSON.parse(JSON.stringify(notes)).sort((a, b) => {
    const tA = a.tick !== undefined ? a.tick : a.startTick;
    const tB = b.tick !== undefined ? b.tick : b.startTick;
    if (tA !== tB) return tA - tB;
    const lA = a.lane !== undefined ? a.lane : a.startLane;
    const lB = b.lane !== undefined ? b.lane : b.startLane;
    return (lA || 0) - (lB || 0);
  });

  const compiledNotes = sortedNotes.map(n => {
    if (n.type === 'slide') {
      const intermediates = (n.intermediates || []).sort((a, b) => a.tick - b.tick);
      const sectionCurves = n.sectionCurves || [];

      const nodes = [
        { lane: n.startLane, width: n.startWidth, tick: n.startTick, ...(n.startNoJudge ? { noJudge: true } : {}) },
        ...intermediates,
        { lane: n.endLane, width: n.endWidth, tick: n.endTick, ...(n.endNoJudge ? { noJudge: true } : {}) }
      ];

      const sections = [];
      for (let i = 0; i < nodes.length - 1; i++) {
        sections.push({
          from: nodes[i],
          to: nodes[i + 1],
          curve: sectionCurves[i] || 'linear'
        });
      }

      const slideObj = {
        id: n.id,
        type: 'slide',
        sections: sections
      };

      if (n.parentId) {
        slideObj.parentId = n.parentId;
        slideObj.parentMidId = n.parentMidId;
        slideObj.branchType = n.branchType;
      }

      return slideObj;
    } else if (n.type === 'bpm') {
      return {
        id: n.id,
        type: 'bpm',
        tick: n.tick,
        bpm: n.bpm
      };
    } else if (n.type === 'signature') {
      return {
        id: n.id,
        type: 'signature',
        tick: n.tick,
        numerator: n.numerator,
        denominator: n.denominator
      };
    } else {
      return {
        id: n.id,
        type: n.type,
        lane: n.lane,
        width: n.width,
        tick: n.tick
      };
    }
  });

  const chartData = {
    meta: {
      title: chartMeta.title,
      artist: chartMeta.artist,
      difficulty: chartMeta.difficulty,
      level: chartMeta.level,
      chartDesigner: chartMeta.chartDesigner,
      audioFileName: loadedAudioFileName,
      bpm: parseFloat(document.getElementById('bpmInput').value),
      totalNotes: getNoteCounts().total,
      offset: parseFloat(document.getElementById('audioOffsetInput').value),
      split: parseInt(document.getElementById('splitSelect').value)
    },
    notes: compiledNotes
  };
  return chartData;
}

function writeExportFile() {
  const chartData = buildChartData();
  const blob = new Blob([JSON.stringify(chartData, null, 2)], { type: 'application/json' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${getExportFileBaseName()}.json`;
  a.click();
  window.URL.revokeObjectURL(url);
  showNotification("譜面JSONを出力しました");
}
