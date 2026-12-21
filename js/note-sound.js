// ノーツ音（ゲームの TapSound と同じ式で作る）

// ===== ノーツ音 =====
// ゲーム（KYURITHM の Assets/Scripts/GamePlay/TapSound.cs）と同じ式・同じ数値で作る。音を変えたらゲームも直す
// 素材の wav を測った特徴に寄せた音を、最初に 1 回だけ作ってメモリに置き、あとはそれを鳴らす
//   tap:   叩いた音（Tap.wav 風。金属っぽい響き＋「シャッ」という余韻）
//   hold:  「カッ」＋揺れる「シャラン」（Flick.wav 風。騒がしくならないよう響きは弱く短め）
//   slide_start / slide_mid / slide_end: 「チッ」＋響き（SlideStep.wav 風。3 つとも同じ音）
//   スライドの区間中は playSlideSustain で風のような「ヒュー」という継続音を鳴らし続ける
// 響きの成分: [高さHz, 大きさ, 減る速さ(秒。0 なら減らない), 鳴り始める秒, 下がり始めの高さHz(0 なら下がらない), 下がる速さ(秒)]
const NOTE_VOICES = {
  tap: {
    length: 0.18, fade: 0.006,
    partials: [
      [1100, 1.00, 0.013], [1290, 0.70, 0.011], [1380, 0.50, 0.016], [1770, 0.35, 0.014], [1860, 0.50, 0.010],
      [2665, 0.22, 0.012], [2945, 0.15, 0.016], [3350, 0.22, 0.008], [4170, 0.11, 0.008],
      [95, 0.08, 0.03], [164, 0.016, 0],
    ],
    noise: { level: 1.0, decay: 0.05, low: 800, high: 9000 },
  },
  hold: {
    length: 0.6, fade: 0.25,
    partials: [
      // 頭の「カッ」
      [1025, 1.00, 0.005], [1758, 0.55, 0.004], [3656, 0.75, 0.004], [3299, 0.70, 0.010, 0.004],
      [1148, 0.45, 0.008, 0.004], [1049, 0.20, 0.015, 0.012], [1553, 0.30, 0.012, 0.012],
      [1746, 0.25, 0.012, 0.012], [1400, 0.12, 0.060, 0.020],
      // 長く鳴る響き（近い高さどうしで揺れる）
      [2745, 0.07, 0.35, 0.01], [2798, 0.08, 0.35, 0.01], [2848, 0.07, 0.35, 0.01], [2906, 0.07, 0.35, 0.01],
      [2944, 0.06, 0.35, 0.01], [2997, 0.08, 0.35, 0.01], [3100, 0.08, 0.35, 0.01], [3149, 0.07, 0.35, 0.01],
      [3214, 0.10, 0.35, 0.01], [3252, 0.08, 0.35, 0.01], [3305, 0.08, 0.35, 0.01], [3328, 0.11, 0.35, 0.01],
      [3362, 0.07, 0.35, 0.01],
    ],
    noise: { level: 1.2, decay: 0.03, low: 2500, high: 6000 },
  },
  slide: {
    length: 0.12, fade: 0.006,
    partials: [
      [2420, 0.60, 0.008], [3115, 0.80, 0.008], [2560, 0.45, 0.008], [3500, 0.30, 0.008], [4820, 0.45, 0.008],
      [1100, 0.40, 0.020, 0.012], [1190, 0.45, 0.020, 0.012], [1260, 0.45, 0.020, 0.012],
      [1330, 0.40, 0.022, 0.012], [1420, 0.35, 0.022, 0.012],
      [4050, 0.45, 0.030, 0.040], [122, 0.40, 0.050],
    ],
    noise: { level: 2.0, decay: 0.06, low: 1000, high: 8000 },
  },
};
// どの音もこの大きさで鳴らす（ゲームの TapSound の volume と同じ）。音のデータの方で、聞こえる大きさがそろうように作ってある
const NOTE_SOUND_VOLUME = 0.6;
// スライドの継続音だけ、ほかの音よりこの割合で小さく鳴らす（ゲームの TapSound.slideLoopVolumeRatio と同じ）
const SLIDE_SUSTAIN_VOLUME_RATIO = 0.35;
// HOLD の音だけ、ほかの音よりこの割合で小さく鳴らす（ゲームの TapSound.holdVolumeRatio と同じ）
const HOLD_VOLUME_RATIO = 0.7;
// 聞こえる大きさの目安（鳴り始めから 0.1 秒の平均(RMS)）。どの音もこの値にそろえる（ゲームの Loudness と同じ）
const NOTE_SOUND_LOUDNESS = 0.145;
const NOTE_SOUND_LOUDNESS_SECONDS = 0.1;

let noteSoundBuffers = null;

// 作った音を AudioBuffer にしてしまっておく（サンプリングレートが変わったときだけ作り直す）
function getNoteSoundBuffers(actx) {
  if (noteSoundBuffers && noteSoundBuffers.rate === actx.sampleRate) return noteSoundBuffers;
  const rate = actx.sampleRate;
  const toBuffer = data => {
    const buffer = actx.createBuffer(1, data.length, rate);
    buffer.getChannelData(0).set(data);
    return buffer;
  };
  noteSoundBuffers = {
    rate,
    tap: toBuffer(synthesizeVoice(NOTE_VOICES.tap, rate)),
    hold: toBuffer(synthesizeVoice(NOTE_VOICES.hold, rate)),
    slide: toBuffer(synthesizeVoice(NOTE_VOICES.slide, rate)),
    sustain: toBuffer(synthesizeSlideLoop(rate)),
  };
  return noteSoundBuffers;
}

// 毎回同じ音になるよう、種を決めた乱数でノイズを作る
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 響きの成分とノイズを足して 1 つの音を作る。聞こえる大きさ（NOTE_SOUND_LOUDNESS）にそろえる
function synthesizeVoice(voice, rate) {
  const samples = Math.floor(rate * voice.length);
  const fadeSamples = Math.max(1, Math.floor(rate * voice.fade));
  const data = new Float32Array(samples);

  for (const [frequency, amplitude, decay, start = 0, sweepFrom = 0, sweepTime = 0] of voice.partials) {
    for (let i = Math.floor(start * rate); i < samples; i++) {
      const t = (i - Math.floor(start * rate)) / rate;
      let phase = frequency * t;
      if (sweepFrom > 0) phase += (sweepFrom - frequency) * sweepTime * (1 - Math.exp(-t / sweepTime));
      let envelope = decay > 0 ? Math.exp(-t / decay) : 1;
      if (t < 0.001) envelope *= t / 0.001; // 途中から鳴り始める成分は 1ms で大きくする
      data[i] += amplitude * envelope * Math.sin(2 * Math.PI * phase);
    }
  }

  if (voice.noise) {
    const random = seededRandom(1234);
    const noise = new Float32Array(samples);
    for (let i = 0; i < samples; i++) noise[i] = random() * 2 - 1;
    bandPass(noise, rate, voice.noise.low, voice.noise.high, 1);
    for (let i = 0; i < samples; i++) data[i] += voice.noise.level * noise[i] * Math.exp(-i / rate / voice.noise.decay);
  }

  for (let i = samples - fadeSamples; i < samples; i++) data[i] *= (samples - i) / fadeSamples;
  matchLoudness(data, Math.floor(rate * NOTE_SOUND_LOUDNESS_SECONDS));
  return data;
}

// 先頭から count 個の平均(RMS)が NOTE_SOUND_LOUDNESS になるように、全体の大きさを変える
function matchLoudness(data, count) {
  count = Math.min(count, data.length);
  let sum = 0;
  for (let i = 0; i < count; i++) sum += data[i] * data[i];
  const scale = NOTE_SOUND_LOUDNESS / Math.sqrt(sum / count + 1e-12);
  for (let i = 0; i < data.length; i++) data[i] *= scale;
}

// スライドの継続音: 1.3kHz あたりの細い帯だけのノイズ（風のような「ヒュー」）＋同じ高さで 2Hz ずらした 2 つの響き（ゆっくり揺れる）
// 砂嵐のようなザラザラ感が出ないよう、ノイズは細い帯だけ残す。1 秒分を作ってくり返す（響きは整数 Hz なので 1 秒で一周する）
// ゲームの TapSound.SynthesizeSlideLoop と同じ式・同じ数値
const SLIDE_LOOP_CENTER = 1300;   // ノイズの帯の真ん中の高さ(Hz)。響きも同じ高さ
const SLIDE_LOOP_Q = 5;           // ノイズの帯の細さ（大きいほど細い）
const SLIDE_LOOP_TONE_LEVEL = 0.45; // 響きの大きさ（ノイズを 1 としたときの割合）
function synthesizeSlideLoop(rate) {
  const data = new Float32Array(rate);
  const random = seededRandom(5678);
  for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
  // 2 周回して 2 周目を使うと、くり返してもつなぎ目で音が途切れない
  narrowBand(data, rate, SLIDE_LOOP_CENTER, SLIDE_LOOP_Q, 2);
  matchLoudness(data, data.length); // いったんノイズの大きさをそろえてから響きを足す

  const toneScale = NOTE_SOUND_LOUDNESS * SLIDE_LOOP_TONE_LEVEL / Math.sqrt((1 + 0.8 * 0.8) / 2);
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    const tone = Math.sin(2 * Math.PI * SLIDE_LOOP_CENTER * t)
      + 0.8 * Math.sin(2 * Math.PI * (SLIDE_LOOP_CENTER + 2) * t + 1.0);
    data[i] += toneScale * tone;
  }
  matchLoudness(data, data.length);
  return data;
}

// center Hz のまわりの細い帯だけを残す（帯を通すフィルターを 2 段）。passes 回くり返し通して最後の結果を残す
function narrowBand(data, rate, center, q, passes) {
  const filters = [createBandPassBiquad(rate, center, q), createBandPassBiquad(rate, center, q)];
  const input = data.slice();
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < data.length; i++) {
      let v = input[i];
      for (const f of filters) v = f(v);
      data[i] = v;
    }
  }
}

// center Hz のまわりだけを通すフィルター 1 段（真ん中の大きさは変えない）。q が大きいほど通す帯が細い
function createBandPassBiquad(rate, center, q) {
  const w = 2 * Math.PI * center / rate;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0, b2 = -alpha / a0;
  const a1 = -2 * Math.cos(w) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return x => {
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

// low〜high Hz の音だけを残す（低い方と高い方をそれぞれ 2 回ずつ削る）。passes 回くり返し通して最後の結果を残す
function bandPass(data, rate, low, high, passes) {
  const filters = [createBiquad(rate, low, false), createBiquad(rate, low, false), createBiquad(rate, high, true), createBiquad(rate, high, true)];
  const input = data.slice();
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < data.length; i++) {
      let v = input[i];
      for (const f of filters) v = f(v);
      data[i] = v;
    }
  }
}

// 高い音（lowPass）か低い音を削るフィルター 1 段
function createBiquad(rate, cutoff, lowPass) {
  const w = 2 * Math.PI * cutoff / rate;
  const alpha = Math.sin(w) / (2 * 0.7071);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const b0 = (lowPass ? (1 - cos) / 2 : (1 + cos) / 2) / a0;
  const b1 = (lowPass ? 1 - cos : -(1 + cos)) / a0;
  const b2 = b0;
  const a1 = -2 * cos / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return x => {
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

function getHitSoundVolume() {
  const volEl = document.getElementById('hitsoundVolume');
  return volEl ? parseFloat(volEl.value) / 100 : 1.0;
}

// when: AudioContext 上の発音時刻。省略時は即時。
function playHitSound(type, when) {
  const baseVol = getHitSoundVolume();
  if (baseVol <= 0) return;

  const actx = getAudioContext();
  if (!actx) return;

  const kind = type === 'tap' || type === 'hold' ? type
    : (type === 'slide_start' || type === 'slide_mid' || type === 'slide_end') ? 'slide' : null;
  if (!kind) return;

  const now = Math.max(actx.currentTime, when !== undefined ? when : 0);
  const src = actx.createBufferSource();
  src.buffer = getNoteSoundBuffers(actx)[kind];
  const gain = actx.createGain();
  gain.gain.value = baseVol * NOTE_SOUND_VOLUME * (kind === 'hold' ? HOLD_VOLUME_RATIO : 1);
  src.connect(gain);
  gain.connect(actx.destination);
  trackHitNode(src, [gain]);
  src.start(now);
}

// スライドの区間中に鳴らし続ける継続音（1 秒分の音をくり返す。始めと終わりは 0.02 秒で大きさを変える）
function playSlideSustain(when, duration) {
  const baseVol = getHitSoundVolume();
  if (baseVol <= 0) return;

  const actx = getAudioContext();
  if (!actx) return;

  const end = when + duration;
  const now = Math.max(actx.currentTime, when);
  // フェードイン・アウトの 0.02 秒ずつが収まらないほど短い区間は鳴らさない
  if (end - now < 0.04) return;

  const vol = baseVol * NOTE_SOUND_VOLUME * SLIDE_SUSTAIN_VOLUME_RATIO;
  const gain = actx.createGain();
  gain.connect(actx.destination);
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(vol, now + 0.02);
  gain.gain.setValueAtTime(vol, end - 0.02);
  gain.gain.linearRampToValueAtTime(0, end);

  const src = actx.createBufferSource();
  src.buffer = getNoteSoundBuffers(actx).sustain;
  src.loop = true;
  src.connect(gain);
  trackHitNode(src, [gain]);
  src.start(now);
  src.stop(end);
}

// 再生停止時にまとめて止められるよう、鳴らした音源は scheduledHitNodes に登録する
function trackHitNode(src, nodes) {
  scheduledHitNodes.add(src);
  src.onended = () => {
    scheduledHitNodes.delete(src);
    src.disconnect();
    nodes.forEach(node => node.disconnect());
  };
}
