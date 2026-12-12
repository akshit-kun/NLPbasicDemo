// On-device speech recognition: OpenAI Whisper running in the browser via transformers.js.
// Uses the GPU through WebGPU when available (fast), otherwise WebAssembly on the CPU.
// Audio never leaves the machine; only the model weights are downloaded once and cached.

let loading = null;

async function hasWebGPU() {
  try {
    if (!navigator.gpu) return false;
    const adapter = await Promise.race([navigator.gpu.requestAdapter({ powerPreference: "high-performance" }), new Promise((r) => setTimeout(() => r(null), 3000))]);
    return Boolean(adapter);
  } catch { return false; }
}

/**
 * Load (once) and return { asr, device, model }.
 * onProgress({ loaded, total }) reports download bytes across all model files.
 */
export function loadWhisper(onProgress, options = {}) {
  if (options.fresh) loading = null;
  if (!loading) {
    loading = (async () => {
      const { pipeline, env } = await import("@huggingface/transformers");
      env.allowLocalModels = false;
      // Multithreaded WASM needs a cross-origin-isolated page (COOP/COEP headers are set).
      if (self.crossOriginIsolated && env.backends?.onnx?.wasm) env.backends.onnx.wasm.numThreads = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 2));
      // Default: 8-bit Whisper base on the CPU (80 MB once, ~2 s per command, works everywhere).
      const gpu = options.device === "auto" ? await hasWebGPU() : options.device === "webgpu";
      const model = options.model || "onnx-community/whisper-base.en";
      const files = {};
      const report = () => {
        const all = Object.values(files);
        onProgress?.({ loaded: all.reduce((s, f) => s + (f.loaded || 0), 0), total: all.reduce((s, f) => s + (f.total || 0), 0) });
      };
      const asr = await pipeline("automatic-speech-recognition", model, {
        device: gpu ? "webgpu" : "wasm",
        // fp16 encoder (41 MB) runs fast on GPUs; the 8-bit decoder (54 MB) keeps the download small.
        dtype: options.dtype || (gpu ? { encoder_model: "fp16", decoder_model_merged: "q8" } : "q8"),
        progress_callback: (p) => {
          if (p.file && (p.status === "progress" || p.status === "done")) {
            files[p.file] = { loaded: p.status === "done" ? files[p.file]?.total ?? p.total ?? 0 : p.loaded, total: p.total ?? files[p.file]?.total ?? 0 };
            report();
          }
        },
      });
      return { asr, device: gpu ? "webgpu" : "wasm", model };
    })().catch((err) => { loading = null; throw err; });
  }
  return loading;
}

export async function transcribe(samples) {
  const { asr } = await loadWhisper();
  const out = await asr(samples, { chunk_length_s: 30 });
  return cleanup(out?.text || "");
}

// Whisper sometimes emits bracketed noise tags or a lone "you" on silence.
function cleanup(text) {
  const t = text.replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  if (!t || /^(you|thank you\.?|thanks for watching!?|\.)$/i.test(t)) return "";
  return t;
}

/**
 * Records mono audio from the microphone and returns it resampled to 16 kHz for Whisper.
 * mode "auto": stops by itself after ~1.3 s of quiet following speech (gives up after 8 s of nothing).
 * mode "hold": records until stop() is called (push-to-talk).
 *
 * Speech detection tracks the background-noise floor continuously (it drops instantly on quiet
 * moments and creeps up slowly), so starting to talk immediately can't be mistaken for noise.
 */
export class Recorder {
  constructor({ onLevel } = {}) { this.onLevel = onLevel; }

  async start(mode = "auto") {
    this.mode = mode;
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    // Native sample rate: some browsers refuse to mix a mic stream into a 16 kHz context.
    this.ctx = new AudioContext();
    if (this.ctx.state === "suspended") await this.ctx.resume().catch(() => {});
    const src = this.ctx.createMediaStreamSource(this.stream);
    // ScriptProcessor is deprecated but universally supported and fine for short clips.
    const proc = this.ctx.createScriptProcessor(4096, 1, 1);
    this.chunks = [];
    this.heard = false;
    this.peak = 0;
    this.silentMs = 0;
    this.totalMs = 0;
    const msPerChunk = (4096 / this.ctx.sampleRate) * 1000;
    let floor = 0.004;
    this.done = new Promise((resolve) => { this.resolve = resolve; });
    proc.onaudioprocess = (e) => {
      const data = e.inputBuffer.getChannelData(0);
      this.chunks.push(new Float32Array(data));
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const rms = Math.sqrt(sum / data.length);
      this.peak = Math.max(this.peak, rms);
      this.onLevel?.(Math.min(1, rms * 12));
      this.totalMs += msPerChunk;
      floor = rms < floor ? rms : floor + (rms - floor) * 0.01; // lower envelope = background noise
      const speaking = rms > Math.max(0.012, floor * 3);
      if (speaking) { this.heard = true; this.silentMs = 0; } else this.silentMs += msPerChunk;
      if (mode !== "auto") { if (this.totalMs > 30000) this.stop(); return; }
      if ((this.heard && this.silentMs > 1300) || this.totalMs > 15000 || (!this.heard && this.totalMs > 8000)) this.stop();
    };
    src.connect(proc);
    proc.connect(this.ctx.destination);
    this.proc = proc;
    return this.done;
  }

  async stop() {
    if (!this.proc) return;
    this.proc.onaudioprocess = null;
    try { this.proc.disconnect(); } catch { /* already disconnected */ }
    this.proc = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    const rate = this.ctx.sampleRate;
    this.ctx.close().catch(() => {});
    const length = this.chunks.reduce((s, c) => s + c.length, 0);
    const raw = new Float32Array(length);
    let o = 0;
    for (const c of this.chunks) { raw.set(c, o); o += c.length; }
    this.onLevel?.(0);
    const audio = await resampleTo16k(raw, rate);
    // Anything with real sound in it goes to Whisper; pure silence doesn't.
    this.resolve({ audio, heard: this.heard || this.peak > 0.02, seconds: audio.length / 16000 });
  }
}

export async function resampleTo16k(samples, rate) {
  if (rate === 16000 || !samples.length) return samples;
  const frames = Math.max(1, Math.round((samples.length * 16000) / rate));
  const off = new OfflineAudioContext(1, frames, 16000);
  const buf = off.createBuffer(1, samples.length, rate);
  buf.copyToChannel(samples, 0);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start();
  return (await off.startRendering()).getChannelData(0);
}
