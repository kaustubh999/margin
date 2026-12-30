// Records one spoken question, stops at the silence after it, and hands over a small WAV file.
const RATE = 16_000;
const LOUD = 0.015; // average level that counts as speech
const PAUSE = 1600; // ms of silence that ends the question
const PATIENCE = 7000; // ms to wait for the first word
const LONGEST = 60_000;

const pill = document.getElementById('pill');
const label = document.getElementById('text');
const bars = [...document.querySelectorAll('#bars i')];
let recording = null; // { stop(keep) } while the microphone is on
let hideTimer;

function show(state, text) {
  clearTimeout(hideTimer);
  pill.className = state;
  label.textContent = text;
  bars.forEach((bar) => { bar.style.transform = ''; });
}

async function listen() {
  show('listening', 'Listening…');
  let cancelled = false;
  let finish = (keep) => { cancelled = !keep; };
  recording = { stop: (keep) => finish(keep) };

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    recording = null;
    return margin.notHeard(err.name === 'NotFoundError' ? 'No microphone found' : 'Microphone is blocked');
  }
  if (cancelled) return stream.getTracks().forEach((t) => t.stop());

  const audio = new AudioContext();
  const meter = audio.createAnalyser();
  audio.createMediaStreamSource(stream).connect(meter);
  const wave = new Float32Array(meter.fftSize);
  const recorder = new MediaRecorder(stream);
  const chunks = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);

  const began = performance.now();
  let lastLoud = 0;
  const timer = setInterval(() => {
    meter.getFloatTimeDomainData(wave);
    const level = Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length);
    const now = performance.now();
    if (level > LOUD) lastLoud = now;
    bars.forEach((bar, i) => { bar.style.transform = `scaleY(${Math.min(1, 0.16 + level * [4, 7, 9, 6, 3][i])})`; });
    if (lastLoud ? now - lastLoud > PAUSE : now - began > PATIENCE) finish(true);
    if (now - began > LONGEST) finish(true);
  }, 50);

  let wanted = true;
  finish = (keep) => {
    finish = () => {};
    wanted = keep;
    recording = null;
    clearInterval(timer);
    if (recorder.state !== 'inactive') recorder.stop();
  };
  // Also runs by itself when the microphone is unplugged.
  recorder.onstop = async () => {
    finish(true);
    stream.getTracks().forEach((t) => t.stop());
    try {
      if (!wanted) return;
      if (!lastLoud) return margin.notHeard('I did not hear anything');
      show('working', 'Thinking…');
      margin.heard(await toWav(audio, new Blob(chunks)));
    } catch {
      margin.notHeard('That recording did not work');
    } finally {
      audio.close();
    }
  };
  recorder.start();
}

// 16 kHz mono is what speech models use, and keeps the upload small.
async function toWav(audio, blob) {
  const sound = await audio.decodeAudioData(await blob.arrayBuffer());
  const offline = new OfflineAudioContext(1, Math.ceil(sound.duration * RATE), RATE);
  const source = offline.createBufferSource();
  source.buffer = sound;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0);

  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return view.buffer;
}

margin.onEvent(({ type, text }) => {
  if (type === 'listen') listen();
  if (type === 'finish') recording?.stop(true);
  if (type === 'cancel') recording?.stop(false);
  if (type === 'message') {
    show('message', text);
    hideTimer = setTimeout(margin.pillDone, 2600);
  }
});
pill.onclick = () => recording?.stop(true);
