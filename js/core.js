// キャンバス・定数・AudioContext。ほかのファイルより先に読み込む

const canvas = document.getElementById('chartCanvas');
const ctx = canvas.getContext('2d');
const minimapCanvas = document.getElementById('minimapCanvas');
const mCtx = minimapCanvas.getContext('2d');
// 譜面とミニマップの表示上の大きさ(px)。実際の画素数は画面の倍率を掛けたもの。load.js の resizeCanvas が決める
let viewWidth = 0, viewHeight = 0;
let minimapWidth = 0, minimapHeight = 0;

const TOTAL_LANES = 32;
const BASE_TICKS = 1920;
const BAR_HEIGHT = 220;
const HEAD_TICKS = 0;
const JUDGE_LINE_Y_OFFSET = 130;
const HEADER_HEIGHT = 24;
const LANE_OFFSET_X = 42;
const MIN_GRID_LINE_GAP = 3; // 分割線どうしの最小の間隔(px)
const FRAME_COLOR = '#38bdf8';
const LOOP_COLOR = '#4c7fc8'; // くり返し再生の範囲
const AUTOSAVE_KEY = 'kyurithm_editor_backup';
const PREFS_KEY = 'kyurithm_editor_prefs';
// 試験的機能を使うか。ブラウザごとに保存し、初期値は OFF
// 試験的機能を足すときは experimentalEnabled が true のときだけ使えるようにする
let experimentalEnabled = false;
// 楽曲ファイルは localStorage に入りきらないため IndexedDB に保存する
const AUDIO_DB_NAME = 'kyurithm_editor';
const AUDIO_STORE_NAME = 'audio';
const AUDIO_BACKUP_KEY = 'current';
const MIN_ZOOM_PERCENT = 20;
const MAX_ZOOM_PERCENT = 800;
const DIFFICULTIES = ['PARALLEL', 'INTERPLAY', 'ELUSIVE'];
const MIN_LEVEL = 1;
const MAX_LEVEL = 10;
// ノーツの色と形。ゲームのマテリアルと NoteManager に合わせる。ゲームを変えたらここも直す
//   TAP: TapNote.mat / HOLD: Hold.mat / スライドの始点・中間・終点: Note.mat / スライドの帯: HoldNote.mat
const NOTE_COLORS = {
  tap: 'rgb(230, 38, 51)',
  hold: 'rgb(255, 251, 0)',
  slide: '#ffffff',
  slideMid: '#ffffff',
  slideMidNoJudge: '#e879f9', // 判定なしの中間。エディタだけで見える色で、ゲームでは表示しない
  slideBody: 'rgba(0, 255, 255, 0.5)',
};
const NOTE_STYLE = {
  thickness: 12,       // TAP・スライドの始点と終点の太さ(px)
  holdRatio: 0.6,      // HOLD の太さの割合。NoteManager.holdDepthRatio
  slideMidRatio: 0.35, // スライドの中間の太さの割合。NoteManager.slideMidDepthRatio
  cornerRadius: 0.35,  // 角の丸みの割合。NoteManager.cornerRadiusRatio
  outlineWidth: 0.2,   // 縁の太さの割合。NoteManager.outlineWidthRatio
};
const PLAYBACK_START_DELAY = 0.05;
const HITSOUND_LOOKAHEAD = 0.25;
const HITSOUND_SCHEDULE_INTERVAL_MS = 25;

let audioCtx = null;
let musicGain = null;
let audioBuffer = null;
let audioSourceBlob = null; // 読み込んだ楽曲ファイル。プレビューのゲームに渡す
let isAudioDecoding = false;
let musicSource = null;
// 楽曲を読み込む・消すたびに増やし、古い復元処理で上書きしないようにする
let audioChangeSeq = 0;
let playbackStartCtxTime = 0;
let hitEventQueue = [];
let hitEventIndex = 0;
let hitScheduleTimer = null;
let scheduledHitNodes = new Set();
let hitPreviewTimer = null;

function getAudioContext() {
  if (!audioCtx) {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) {
      console.error('Web Audio API is not supported by this browser.');
      return null;
    }
    audioCtx = new AudioContextCtor();
    musicGain = audioCtx.createGain();
    musicGain.gain.value = (parseFloat(document.getElementById('audioVolume').value) || 0) / 100;
    musicGain.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(err => {
      console.error('Failed to resume the audio context.', err);
    });
  }
  return audioCtx;
}

function getAudioDuration() {
  return audioBuffer ? audioBuffer.duration : null;
}
