import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons.jsx";

function Line({ m, onPick }) {
  if (m.kind === "suggest") {
    return (
      <div className="rl suggest">
        <span>{m.text}:</span>
        {m.items.map((t) => <button key={t} type="button" onClick={() => onPick(t)}>{t}</button>)}
      </div>
    );
  }
  return <div className={`rl ${m.kind}`}>{m.text}</div>;
}

export function ParseChips({ parse }) {
  if (!parse) return null;
  const np = (n) => [n.count && n.count !== 1 ? n.count : null, n.ordinal ? `#${n.ordinal}` : null, ...(n.colors || []), n.pronoun ? `“${n.text}”` : `${n.noun?.type?.replace("_", " ") || n.text}${n.index != null ? ` ${n.index}` : ""}`].filter(Boolean).join(" ");
  return (
    <div className="parse">
      {parse.frames.map((f, i) => (
        <div key={i} className="frame">
          <span className={`pc intent i-${f.intent}`}>{f.intent}</span>
          {f.targets.map((t, k) => <span key={k} className="pc">{np(t)}</span>)}
          {f.relation && <span className="pc rel">{f.relation.type.replace("_on", "")} → {f.relation.landmarks.map(np).join(" & ")}{f.relation.distance ? ` · ${Math.round(f.relation.distance * 100)} cm` : ""}</span>}
          {f.destination && <span className="pc rel">to → {f.destination.landmarks.map(np).join(", ")}</span>}
          {f.pins.length > 0 && <span className="pc pin">{f.pins.join(", ")}</span>}
          {f.behaviour?.kinds.length > 0 && <span className="pc beh">{f.negated ? "stop " : ""}{f.behaviour.kinds.join(" + ")}{f.behaviour.periodMs ? ` · ${f.behaviour.periodMs} ms` : ""}</span>}
          {Object.entries(f.attrs).filter(([k]) => k !== "scaleAxis").map(([k, v]) => <span key={k} className="pc attr">{k} {typeof v === "object" ? Object.entries(v).map(([a, b]) => `${["W", "D", "H"][a] || a} ${Math.round(b * 100)}cm`).join(" ") : String(v)}</span>)}
        </div>
      ))}
    </div>
  );
}

export function CommandDock({ last, onSubmit, voice, suggestions, busy, onHistory, historyOpen, speakReplies, onSpeakReplies, mode }) {
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const [showReply, setShowReply] = useState(true);
  const [showParse, setShowParse] = useState(true);
  const inputRef = useRef(null);
  useEffect(() => { setShowReply(true); }, [last]);
  useEffect(() => {
    const k = (e) => {
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) { e.preventDefault(); inputRef.current?.focus(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const send = (t) => { const v = (t ?? text).trim(); if (!v) return; onSubmit(v); setText(""); };
  const live = voice.listening;
  return (
    <div className={`dock ${live ? "live" : ""}`}>
      {voice.error && <VoiceHelp error={voice.error} engine={voice.engine} onUseLocal={voice.useLocal} onRetry={() => { voice.clearError(); voice.start(); }} onClose={voice.clearError} />}
      {last && showReply && !voice.error && (
        <div className="reply card">
          <div className="reply-head">
            <span className="you">“{last.text}”</span>
            <button className="icon-btn sm" onClick={() => setShowParse(!showParse)} title="Show how the sentence was understood"><Icon name="tag" size={14} /></button>
            <button className="icon-btn sm" onClick={() => setShowReply(false)} title="Hide"><Icon name="close" size={14} /></button>
          </div>
          {showParse && <ParseChips parse={last.parse} />}
          <div className="reply-lines">
            {last.messages.map((m, i) => <Line key={i} m={m} onPick={send} />)}
          </div>
        </div>
      )}
      {focused && !text && !live && (
        <div className="try">
          {suggestions.map((s) => <button key={s} onMouseDown={(e) => { e.preventDefault(); send(s); }}>{s}</button>)}
        </div>
      )}
      <form className="capsule card" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <button type="button" className={`orb ${live ? "on" : ""} ${voice.supported ? "" : "off"}`} onClick={voice.toggle} title={voice.supported ? "Tap to speak · or hold Space" : "This browser can't record audio"} aria-label="Voice input" style={{ "--lvl": voice.level }}>
          <span className="ring r1" /><span className="ring r2" /><span className="level" />
          <Icon name="mic" size={22} stroke={1.9} />
        </button>
        <div className="field">
          <input
            ref={inputRef}
            value={live && voice.interim ? voice.interim : text}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={live ? "Listening… just talk" : mode === "ecad" ? "Say or type: add 2 resistors and make them blink alternately" : "Say or type: put a table and keep a book on it"}
            aria-label="Command"
            className={live ? "interim" : ""}
          />
          <div className="field-meta">
            {voice.error ? <span className="err" onClick={voice.clearError}>{voice.error.title} — type instead, or see the card above</span>
              : live ? <span className="listening"><i /><i /><i /><i /><i /> {voice.handsFree ? "hands-free — keep talking" : voice.engine === "local" ? "listening · stops when you pause" : "listening"}{voice.status ? ` · ${voice.status}` : ""}</span>
              : voice.status ? <span className="listening">{voice.status}</span>
              : <span>press <kbd>/</kbd> to type · hold <kbd>Space</kbd> to talk</span>}
            {!live && voice.browserEngine && (
              <span className="engine" title="Speech recognition engine">
                <button type="button" className={voice.engine === "browser" ? "on" : ""} onClick={() => voice.setEngine("browser")}>browser</button>
                <button type="button" className={voice.engine === "local" ? "on" : ""} onClick={() => voice.setEngine("local")}>on-device</button>
              </span>
            )}
          </div>
        </div>
        <button type="button" className={`pill ${voice.handsFree ? "on" : ""}`} onClick={() => voice.setHandsFree(!voice.handsFree)} disabled={!voice.supported} title="Keep listening and run every sentence">
          <Icon name="ear" size={15} /> Hands-free
        </button>
        <button type="button" className={`icon-btn ${speakReplies ? "on" : ""}`} onClick={() => onSpeakReplies(!speakReplies)} title="Read replies aloud"><Icon name="speaker" size={18} /></button>
        <button type="button" className={`icon-btn ${historyOpen ? "on" : ""}`} onClick={onHistory} title="Conversation history"><Icon name="chat" size={18} /></button>
        <button type="submit" className="go" disabled={busy || !(text.trim() || (live && voice.interim))} aria-label="Run"><Icon name="send" size={18} stroke={1.9} /></button>
      </form>
    </div>
  );
}

function VoiceHelp({ error, engine, onUseLocal, onRetry, onClose }) {
  const [copied, setCopied] = useState(false);
  const url = window.location.href;
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); }
    catch {
      const t = document.createElement("textarea");
      t.value = url; document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="voice-help card" role="alert">
      <div className="vh-head">
        <span className="vh-icon"><Icon name="mic" size={18} /></span>
        <div className="grow"><b>{error.title}</b><p>{error.text}</p></div>
        <button className="icon-btn sm" onClick={onClose} title="Dismiss"><Icon name="close" size={14} /></button>
      </div>
      {error.steps?.length > 0 && <ol>{error.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      <div className="vh-actions">
        {error.openElsewhere && (
          <>
            <code className="vh-url">{url}</code>
            <button className="accent-btn" onClick={copy}><Icon name="copy" size={14} /> {copied ? "Copied!" : "Copy link"}</button>
          </>
        )}
        {error.offerLocal && engine !== "local" && <button className="accent-btn" onClick={onUseLocal}><Icon name="mic" size={14} /> Use on-device speech</button>}
        {!error.openElsewhere && <button className={error.offerLocal && engine !== "local" ? "soft-btn" : "accent-btn"} onClick={onRetry}><Icon name="spin" size={14} /> Try again</button>}
        <button className="soft-btn" onClick={onClose}>Type instead</button>
      </div>
    </div>
  );
}

export function HistoryPanel({ chat, onClose, onReplay }) {
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [chat]);
  return (
    <aside className="card history">
      <header className="card-head">
        <div className="grow"><div className="title">Conversation</div><div className="sub">every instruction and what it did</div></div>
        <button className="icon-btn" onClick={onClose}><Icon name="close" size={16} /></button>
      </header>
      <div className="history-scroll">
        {chat.map((m, i) => (
          <div key={i} className="turn">
            <button className={`said ${m.source === "library" ? "lib" : ""}`} onClick={() => onReplay(m.text)} title="Run again">{m.source === "library" ? "＋ " : ""}{m.text}</button>
            <ParseChips parse={m.parse} />
            {m.messages.map((x, k) => <Line key={k} m={x} onPick={onReplay} />)}
          </div>
        ))}
        {!chat.length && <div className="empty-note">Nothing yet. Say something!</div>}
        <div ref={end} />
      </div>
    </aside>
  );
}
