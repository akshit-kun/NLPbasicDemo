import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons.jsx";
import { LED_COLORS } from "../ecad/parts.js";


// ---------------------------------------------------------------- CAD outline (support tree)
export function SceneTree({ objects, selection, onSelect }) {
  const roots = objects.filter((o) => !o.support || !objects.some((p) => p.id === o.support.id));
  const kids = (id) => objects.filter((o) => o.support?.id === id);
  const Row = ({ o, depth }) => (
    <>
      <button className={`tree-row ${selection === o.id ? "on" : ""}`} style={{ paddingLeft: 8 + depth * 18 }} onClick={() => onSelect(o.id)}>
        <span className="tree-icon" style={{ color: o.color }}><Icon name={o.type} size={16} /></span>
        <span className="tree-name">{o.name}</span>
        <span className="tree-meta">{depth ? "resting" : o.position[2] > 0.001 ? "floating" : "floor"}</span>
      </button>
      {kids(o.id).map((k) => <Row key={k.id} o={k} depth={depth + 1} />)}
    </>
  );
  if (!objects.length) return <Empty text="The room is empty." hint="Try “put a table and keep a book on it”." />;
  return <div className="tree">{roots.map((o) => <Row key={o.id} o={o} depth={0} />)}</div>;
}

// ---------------------------------------------------------------- Code
const KW = /\b(const|void|bool|int|unsigned|long|uint8_t|float|static|if|else|for|return|true|false|sizeof)\b/g;
const FN = /\b(pinMode|digitalWrite|digitalRead|analogWrite|analogRead|millis|tone|noTone|map|delay|setup|loop)\b/g;
const CONST = /\b(HIGH|LOW|OUTPUT|INPUT_PULLUP|INPUT)\b/g;
function highlight(code) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return code.split("\n").map((line) => {
    const ci = line.indexOf("//");
    const isBlock = /^\s*(\/\*|\*)/.test(line);
    if (isBlock) return `<span class="c">${esc(line)}</span>`;
    const code = ci >= 0 ? line.slice(0, ci) : line;
    const comment = ci >= 0 ? line.slice(ci) : "";
    let h = esc(code).replace(KW, '<span class="k">$1</span>').replace(FN, '<span class="f">$1</span>').replace(CONST, '<span class="n">$1</span>').replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="d">$1</span>');
    if (comment) h += `<span class="c">${esc(comment)}</span>`;
    return h;
  }).join("\n");
}

export function CodePanel({ code, onDownload }) {
  const [copied, setCopied] = useState(false);
  const html = useMemo(() => highlight(code), [code]);
  return (
    <div className="code-panel">
      <div className="row">
        <button className="soft-btn" onClick={() => { navigator.clipboard?.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1200); }}><Icon name="copy" size={14} /> {copied ? "Copied" : "Copy"}</button>
        <button className="soft-btn" onClick={onDownload}><Icon name="download" size={14} /> .ino</button>
        <span className="muted small">non-blocking millis() · paste into Arduino IDE</span>
      </div>
      <pre className="code" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

// ---------------------------------------------------------------- Simulation
export function SimPanel({ report, running, onToggle, onReset, speed, onSpeed, app, sim, onButton, onPot }) {
  const parts = app.ecad.parts;
  const buttons = parts.filter((p) => p.type === "button");
  const pots = parts.filter((p) => p.type === "potentiometer");
  if (!parts.some((p) => !["arduino", "breadboard"].includes(p.type))) return <Empty text="Nothing to simulate yet." hint="Build a circuit first, e.g. “add a traffic light”." />;
  return (
    <div className="sim-panel">
      <div className="row">
        <button className="accent-btn" onClick={onToggle}><Icon name={running ? "pause" : "play"} size={14} /> {running ? "Pause" : "Run"}</button>
        <button className="soft-btn" onClick={onReset}><Icon name="spin" size={14} /> Restart</button>
        <select value={speed} onChange={(e) => onSpeed(Number(e.target.value))}>
          {[0.1, 0.25, 0.5, 1, 2, 4].map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>
        <span className="mono muted">{((report?.time || 0) / 1000).toFixed(2)} s</span>
      </div>
      {report?.faults?.length > 0 && <div className="faults">{report.faults.map((f, i) => <div key={i}>⚠ {f.text}</div>)}</div>}
      {(buttons.length > 0 || pots.length > 0) && <div className="group-label">Inputs</div>}
      {buttons.map((b) => (
        <button key={b.id} className="press" onPointerDown={() => onButton(b.id, true)} onPointerUp={() => onButton(b.id, false)} onPointerLeave={() => onButton(b.id, false)}>
          Hold to press {b.name}
        </button>
      ))}
      {pots.map((p) => (
        <label key={p.id} className="field wide">
          <span>{p.name} knob</span>
          <input type="range" min="0" max="1" step="0.01" defaultValue={sim.pots[p.id] ?? 0.5} onChange={(e) => onPot(p.id, Number(e.target.value))} />
        </label>
      ))}
      <div className="group-label">LEDs</div>
      <div className="led-list">
        {(report?.leds || []).map((l) => (
          <div key={l.id} className="led-row">
            <span className="led-dot" style={{ background: l.burnt ? "#444" : LED_COLORS[l.color]?.hex, boxShadow: l.on ? `0 0 12px ${LED_COLORS[l.color]?.hex}` : "none", opacity: l.on ? 1 : 0.25 }} />
            <span className="mono">{l.name}</span>
            <div className="bar"><div style={{ width: `${Math.min(100, (l.current / 0.03) * 100)}%`, background: l.current > 0.025 ? "#ef4444" : "#22d3ee" }} /></div>
            <span className="mono small">{(l.current * 1000).toFixed(1)} mA</span>
          </div>
        ))}
      </div>
      <div className="group-label">Logic analyzer</div>
      <LogicAnalyzer sim={sim} tick={report?.time} />
      <div className="group-label">Pins</div>
      <table className="pins">
        <thead><tr><th>Pin</th><th>Mode</th><th>State</th><th>V</th><th>mA</th></tr></thead>
        <tbody>
          {(report?.pins || []).map((p) => (
            <tr key={p.pin}>
              <td className="mono">{p.pin}</td>
              <td>{p.mode.replace("INPUT_PULLUP", "PULLUP")}</td>
              <td>{p.tone ? `♪ ${p.tone} Hz` : p.pwm != null ? `PWM ${Math.round((p.pwm / 255) * 100)}%` : p.mode === "OUTPUT" ? (p.level ? "HIGH" : "LOW") : p.volts > 2.5 ? "HIGH" : "LOW"}</td>
              <td className="mono">{p.volts.toFixed(2)}</td>
              <td className="mono">{p.mode === "OUTPUT" ? (Math.abs(p.current) * 1000).toFixed(1) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LogicAnalyzer({ sim, tick }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const pins = [...sim.history.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const dpr = window.devicePixelRatio || 1;
    const W = c.clientWidth, rowH = 26, H = Math.max(40, pins.length * rowH + 8);
    c.width = W * dpr; c.height = H * dpr; c.style.height = `${H}px`;
    const g = c.getContext("2d");
    g.scale(dpr, dpr);
    g.fillStyle = "#0b1220"; g.fillRect(0, 0, W, H);
    const now = sim.time, span = 4000, x0 = 40;
    const X = (t) => x0 + ((t - (now - span)) / span) * (W - x0 - 6);
    g.strokeStyle = "rgba(148,163,184,0.12)";
    for (let s = 0; s <= 4; s++) { const x = X(now - span + s * 1000); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    const colors = ["#22d3ee", "#f472b6", "#a3e635", "#fbbf24", "#c084fc", "#fb7185", "#34d399", "#60a5fa"];
    pins.forEach((pin, i) => {
      const top = 6 + i * rowH, base = top + rowH - 8, amp = rowH - 12;
      g.fillStyle = "#94a3b8"; g.font = "11px ui-monospace, monospace"; g.fillText(pin, 4, base - 3);
      const h = sim.history.get(pin) || [];
      g.strokeStyle = colors[i % colors.length]; g.lineWidth = 1.6; g.beginPath();
      h.forEach(([t, v], k) => { const x = X(t), y = base - v * amp; if (k === 0) g.moveTo(x, y); else { g.lineTo(x, base - h[k - 1][1] * amp); g.lineTo(x, y); } });
      if (h.length) g.lineTo(X(now), base - h[h.length - 1][1] * amp);
      g.stroke();
    });
    if (!pins.length) { g.fillStyle = "#64748b"; g.font = "12px system-ui"; g.fillText("No pins in use", 12, 24); }
  }, [sim, tick]);
  return <canvas ref={ref} className="analyzer" />;
}

// ---------------------------------------------------------------- Checks
export function ChecksPanel({ checks, faults }) {
  return (
    <div className="checks">
      {(faults || []).map((f, i) => <div key={`f${i}`} className="check error">⚡ {f.text}</div>)}
      {checks.map((c, i) => <div key={i} className={`check ${c.level}`}>{c.level === "ok" ? "✓" : c.level === "error" ? "✕" : c.level === "warn" ? "!" : "i"} {c.text}</div>)}
      {!checks.length && !faults?.length && <Empty text="No circuit yet." />}
    </div>
  );
}

export function Empty({ text, hint }) {
  return <div className="empty"><div>{text}</div>{hint && <div className="muted small">{hint}</div>}</div>;
}
