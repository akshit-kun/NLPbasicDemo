import { useCallback, useEffect, useRef, useState } from "react";
import { Recorder, loadWhisper, transcribe } from "./localSpeech.js";

// Speech input with two engines and three ways to talk.
//
// Engines
//   browser    the Web Speech API (Chrome/Edge). Instant, but the browser sends audio to its
//              cloud service, which some browsers (Brave, Opera…) and networks block.
//   on-device  Whisper running locally (WebGPU on your graphics card, or WASM). Works in any
//              browser, audio never leaves the machine. Downloads the model once (~40–80 MB).
//
// Ways to talk
//   tap the orb      one sentence; stops when you go quiet (on-device) or finish (browser)
//   hands-free       keeps listening; every finished sentence runs as a command
//   hold Space       push-to-talk while the key is held (when not typing in a field)

const ENGINE_KEY = "cadvoice.voiceEngine";

function savedEngine(hasBrowserEngine) {
  try {
    const v = localStorage.getItem(ENGINE_KEY);
    if (v === "browser" && hasBrowserEngine) return "browser";
    if (v === "local") return "local";
  } catch { /* storage unavailable */ }
  return hasBrowserEngine ? "browser" : "local";
}

export function useVoice(onFinal) {
  const Rec = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  const canRecord = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
  const [engine, setEngineState] = useState(() => savedEngine(Boolean(Rec)));
  const [listening, setListening] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [interim, setInterim] = useState("");
  const [status, setStatus] = useState(null); // e.g. "Downloading speech model 12 / 41 MB"
  const [level, setLevel] = useState(0);
  const [error, setError] = useState(null);
  const recRef = useRef(null);
  const localRef = useRef(null);
  const finalRef = useRef(onFinal);
  const handsFreeRef = useRef(false);
  const pttRef = useRef(false);
  const micOkRef = useRef(false);
  const startingRef = useRef(false);
  const engineRef = useRef(engine);
  const noteTimer = useRef(null);
  useEffect(() => { finalRef.current = onFinal; }, [onFinal]);
  useEffect(() => { engineRef.current = engine; }, [engine]);

  const fail = useCallback((err) => {
    setError(err);
    setStatus(null);
    handsFreeRef.current = false;
    setHandsFree(false);
    setListening(false);
  }, []);

  const ensureMic = useCallback(async () => {
    if (micOkRef.current || !canRecord) return true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      micOkRef.current = true;
      return true;
    } catch (e) {
      fail(explain(e.name === "NotFoundError" || e.name === "OverconstrainedError" ? "nodevice" : e.name === "NotReadableError" ? "busy" : "denied"));
      return false;
    }
  }, [canRecord, fail]);

  // ---------------------------------------------------------------- on-device engine
  const startLocal = useCallback(async (mode) => {
    if (localRef.current) return;
    const rec = new Recorder({ onLevel: setLevel });
    localRef.current = rec;
    setListening(true);
    setError(null);
    // Start downloading/warming the model while the person is still talking.
    const ready = loadWhisper((p) => p.total && setStatus(`Downloading speech model ${(p.loaded / 1e6).toFixed(0)} / ${(p.total / 1e6).toFixed(0)} MB (one time)`));
    ready.catch(() => {});
    let result;
    try {
      result = await rec.start(mode);
    } catch (e) {
      localRef.current = null;
      setListening(false);
      fail(explain(e.name === "NotFoundError" ? "nodevice" : e.name === "NotReadableError" ? "busy" : "denied"));
      return;
    }
    localRef.current = null;
    setListening(false);
    let note = null;
    if (result.heard && result.audio.length > 16000 * 0.3) {
      try {
        await ready;
        setStatus("Understanding what you said…");
        const text = await transcribe(result.audio);
        if (text) { setStatus(null); finalRef.current(text); }
        else note = "I couldn't make out any words — try again, a little closer to the mic.";
      } catch (e) {
        fail(explain("model", String(e.message || e)));
        return;
      }
    } else note = "I didn't hear anything. Check that the right microphone is selected and not muted, then try again.";
    if (handsFreeRef.current) { setStatus(null); setTimeout(() => startLocal("auto"), 120); return; }
    if (note) { setStatus(note); clearTimeout(noteTimer.current); noteTimer.current = setTimeout(() => setStatus(null), 5000); }
    else setStatus(null);
  }, [fail]);

  // ---------------------------------------------------------------- browser engine
  const startBrowser = useCallback((continuous) => {
    if (recRef.current) return;
    try {
      const rec = new Rec();
      rec.lang = navigator.language?.startsWith("en") ? navigator.language : "en-US";
      rec.interimResults = true;
      rec.continuous = continuous;
      rec.onresult = (e) => {
        let mid = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) { const t = r[0].transcript.trim(); if (t) finalRef.current(t); mid = ""; }
          else mid += r[0].transcript;
        }
        setInterim(mid);
      };
      rec.onerror = (e) => {
        if (e.error === "no-speech" || e.error === "aborted") return;
        if (e.error === "not-allowed") micOkRef.current = false;
        if ((e.error === "network" || e.error === "service-not-allowed") && canRecord) {
          // The browser's cloud speech service is unavailable: fall back to on-device Whisper for good.
          handsFreeRef.current = false;
          setHandsFree(false);
          setListening(false);
          engineRef.current = "local";
          setEngineState("local");
          try { localStorage.setItem(ENGINE_KEY, "local"); } catch { /* storage unavailable */ }
          setStatus("Your browser's speech service isn't available, so I switched to on-device speech. Tap the mic and say it again.");
          loadWhisper(() => {}).catch(() => {});
          return;
        }
        fail(explain({ "not-allowed": "denied", "service-not-allowed": "service", network: "network", "audio-capture": "nodevice" }[e.error] || "other", e.error));
      };
      rec.onend = () => {
        recRef.current = null;
        setInterim("");
        if (handsFreeRef.current) { setTimeout(() => startBrowser(true), 150); return; }
        setListening(false);
      };
      setError(null);
      rec.start();
      recRef.current = rec;
      setListening(true);
    } catch (err) {
      fail(explain("other", String(err.message || err)));
    }
  }, [Rec, canRecord, fail]);

  // ---------------------------------------------------------------- public controls
  const start = useCallback(async (opts = {}) => {
    const { continuous = false, hold = false } = typeof opts === "boolean" ? { continuous: opts } : opts;
    if (startingRef.current || recRef.current || localRef.current) return;
    if (!canRecord && engineRef.current === "local") { fail(explain("unsupported")); return; }
    startingRef.current = true;
    const ok = await ensureMic();
    startingRef.current = false;
    if (!ok) return;
    if (engineRef.current === "local" || !Rec) startLocal(hold ? "hold" : "auto");
    else startBrowser(continuous || hold);
  }, [Rec, canRecord, ensureMic, fail, startBrowser, startLocal]);

  const stop = useCallback(() => {
    handsFreeRef.current = false;
    setHandsFree(false);
    recRef.current?.stop();
    localRef.current?.stop();
  }, []);

  const toggle = useCallback(() => (listening ? stop() : start()), [listening, start, stop]);

  const setHandsFreeMode = useCallback((on) => {
    handsFreeRef.current = on;
    setHandsFree(on);
    if (on) {
      recRef.current?.abort?.();
      recRef.current = null;
      localRef.current?.stop();
      start({ continuous: true });
    } else {
      recRef.current?.stop();
      localRef.current?.stop();
    }
  }, [start]);

  const setEngine = useCallback((next) => {
    engineRef.current = next;
    setEngineState(next);
    try { localStorage.setItem(ENGINE_KEY, next); } catch { /* storage unavailable */ }
    if (next === "local") loadWhisper((p) => p.total && setStatus(`Downloading speech model ${(p.loaded / 1e6).toFixed(0)} / ${(p.total / 1e6).toFixed(0)} MB (one time)`)).then(() => setStatus(null), () => setStatus(null));
  }, []);

  // Hold Space to talk (ignored while typing in an input).
  useEffect(() => {
    const typing = () => ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
    const down = (e) => {
      if (e.code !== "Space" || e.repeat || typing() || handsFreeRef.current) return;
      e.preventDefault();
      pttRef.current = true;
      start({ hold: true });
    };
    const up = (e) => {
      if (e.code !== "Space" || !pttRef.current) return;
      pttRef.current = false;
      setTimeout(() => { recRef.current?.stop(); localRef.current?.stop(); }, 350); // let the last words arrive
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [start]);

  return {
    supported: Boolean(Rec) || canRecord,
    browserEngine: Boolean(Rec),
    engine, setEngine,
    listening, handsFree, interim, status, level, error,
    start, stop, toggle, setHandsFree: setHandsFreeMode,
    clearError: () => setError(null),
    useLocal: () => { setError(null); setEngine("local"); setTimeout(() => start(), 0); },
  };
}

// Embedded browsers (like the Claude app's preview pane or an Electron webview) usually
// can't hand the microphone to a page at all, whatever the site settings say.
export function isEmbeddedBrowser() {
  if (typeof window === "undefined") return false;
  let framed = false;
  try { framed = window.self !== window.top; } catch { framed = true; }
  return framed || /\b(Claude|Electron)\//i.test(navigator.userAgent);
}

function browserName() {
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return "Edge";
  if (/OPR\//.test(ua)) return "Opera";
  if (navigator.brave) return "Brave";
  if (/Chrome\//.test(ua)) return "this browser";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Safari\//.test(ua)) return "Safari";
  return "this browser";
}

// Turns a failure into something a person can act on:
// { kind, title, text, steps[], openElsewhere, offerLocal }
export function explain(kind, detail) {
  const embedded = isEmbeddedBrowser();
  if (kind === "denied" && embedded) {
    return {
      kind: "embedded", openElsewhere: true,
      title: "This built-in browser can't use your microphone",
      text: "You're viewing CADVoice inside an app's preview pane, which blocks microphone access for every page. Open the same address in a regular browser.",
      steps: ["Copy the link below", "Paste it into Chrome, Edge or Firefox", "Click the mic and choose Allow"],
    };
  }
  const name = browserName();
  switch (kind) {
    case "unsupported":
      return { kind, openElsewhere: true, title: `${name} can't record audio here`, text: "This page can't access a microphone in this browser. Typing works everywhere.", steps: [] };
    case "denied":
      return {
        kind, title: "Microphone permission is blocked for this site",
        text: `The browser remembered "Block" for ${location.host}. Switch it back to Allow:`,
        steps: ["Click the icon left of the address bar (🔒 or ⓘ)", "Set Microphone to Allow", "Reload the page and click the mic again"],
      };
    case "nodevice":
      return { kind, title: "No microphone found", text: "Plug in or enable a microphone, then try again. On Windows: Settings → Privacy & security → Microphone → let desktop apps and your browser use it.", steps: [] };
    case "busy":
      return { kind, title: "The microphone is in use", text: "Another app (a call, a recorder) is holding the microphone. Close it and try again.", steps: [] };
    case "network":
    case "service":
      return {
        kind, offerLocal: true,
        title: "Your browser's speech service isn't available",
        text: `${name === "this browser" ? "This browser" : name} relies on an online speech service that isn't reachable here — common in Brave, Opera and Vivaldi, or on networks/VPNs that block it. Switch to on-device speech: it runs Whisper on your own computer (your GPU if available), works in any browser, and keeps your audio private.`,
        steps: [],
      };
    case "model":
      return { kind, title: "The on-device speech model couldn't load", text: `${detail || "Unknown error"}. Check your internet connection for the one-time download, then try again.`, steps: [] };
    default:
      return { kind: "other", offerLocal: true, title: "Voice didn't start", text: detail ? `The browser reported: ${detail}. On-device speech may work instead.` : "Try again, or switch to on-device speech.", steps: [] };
  }
}

export function speak(text) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  const clean = text.replace(/[•→↔·]/g, " ").replace(/Ω/g, " ohm").replace(/\bmA\b/g, "milliamps").replace(/\bms\b/g, "milliseconds").replace(/\bcm\b/g, "centimetres");
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(clean.slice(0, 260));
  u.rate = 1.05;
  window.speechSynthesis.speak(u);
}
