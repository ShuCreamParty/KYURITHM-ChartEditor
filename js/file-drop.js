// ウィンドウのどこにでも、楽曲と譜面のファイルをドロップして読み込む
// 読み込みは今のボタンと同じ関数（loadJsonData / loadAudio）を使う。パレットのドラッグ（ファイルではない）には反応しない

const DROP_AUDIO_EXTS = ['mp3', 'wav', 'ogg', 'm4a', 'flac'];
const DROP_CHART_EXTS = ['json'];

let fileDragDepth = 0; // 子要素の出入りで dragleave が何度も来るので、入った回数で数える

function isFileDrag(e) {
  return e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
}

function setDropOverlay(show) {
  document.getElementById('drop-overlay').classList.toggle('show', show);
}

function fileExt(name) {
  const m = /\.([^.]+)$/.exec(name);
  return m ? m[1].toLowerCase() : '';
}

// 既存の読み込み関数は e.target.files[0] を読み、最後に e.target.value を空にするので、その形で渡す
function fakeFileEvent(file) {
  return { target: { files: [file], value: '' } };
}

window.addEventListener('dragenter', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  fileDragDepth++;
  setDropOverlay(true);
});

window.addEventListener('dragover', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault(); // ブラウザがファイルを開いてしまうのを防ぐ
  e.dataTransfer.dropEffect = 'copy';
});

window.addEventListener('dragleave', (e) => {
  if (!isFileDrag(e)) return;
  fileDragDepth = Math.max(0, fileDragDepth - 1);
  if (fileDragDepth === 0) setDropOverlay(false);
});

window.addEventListener('drop', async (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  fileDragDepth = 0;
  setDropOverlay(false);
  if (isPreviewOpen()) return;

  const files = Array.from(e.dataTransfer.files);
  const chart = files.find(f => DROP_CHART_EXTS.includes(fileExt(f.name)));
  const audio = files.find(f => DROP_AUDIO_EXTS.includes(fileExt(f.name)) || (f.type || '').startsWith('audio/'));
  const unknown = files.filter(f => f !== chart && f !== audio);
  if (unknown.length > 0) showNotification(`読み込めないファイル: ${unknown.map(f => f.name).join(', ')}`);
  if (!chart && !audio) return;

  if (isPlaying) stopPlay();
  // 譜面を先に読む（譜面が覚えている楽曲名と、あとから読む楽曲を比べられるように）
  if (chart) await loadJsonData(fakeFileEvent(chart));
  if (audio) await loadAudio(fakeFileEvent(audio));
});
