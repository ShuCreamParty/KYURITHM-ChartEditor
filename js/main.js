// ページを開いたときの初期化。最後に読み込む

initExportForm();
loadEditorPrefs();
loadAutoSavedData();
setNoteWidth(noteWidth);
renderPlaybackOptions();
renderSaveStatus();
resizeCanvas();
if (notes.length > 0 && savedViewTick !== null) jumpToTick(savedViewTick); // 前に見ていた位置
loadAudioBackup();
