import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApp, runCommand, applyEdit, applyDrop, applyMoveTo, loadProject } from "../engine.js";
import { buildLayout } from "../ecad/layout.js";
import { generateSketch } from "../ecad/program.js";
import { checkDesign } from "../ecad/engine.js";
import { Simulator } from "../ecad/simulator.js";
import { Viewport } from "../three/Viewport.js";
import { useVoice, speak } from "./useVoice.js";
import { DEMOS, SUGGESTIONS } from "./examples.js";
import { download, export3D, bomCsv, projectJson } from "./exporters.js";
import { SceneTree, CodePanel, SimPanel, ChecksPanel } from "./panels.jsx";
import { ObjectInspector, PartInspector } from "./Inspector.jsx";
import { Library } from "./Library.jsx";
import { CommandDock, HistoryPanel } from "./CommandDock.jsx";
import { hoverInfo } from "./hoverInfo.js";
import { Icon } from "./icons.jsx";

const STORE_KEY = "cadvoice.project.v3";

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? loadProject(createApp(), raw) : null;
  } catch { return null; }
}

export default function App() {
  const [app, setApp] = useState(() => loadSaved() || createApp());
  const appRef = useRef(app);
  const [chat, setChat] = useState([]);
  const [libraryOpen, setLibraryOpen] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [consoleTab, setConsoleTab] = useState("sim");
  const [consoleOpen, setConsoleOpen] = useState(true);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [labels, setLabels] = useState(true);
  const [turntable, setTurntable] = useState(false);
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [report, setReport] = useState(null);
  const [hover, setHover] = useState(null);
  const [menu, setMenu] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const stageRef = useRef(null);
  const vpRef = useRef(null);
  const simRef = useRef(new Simulator());
  const fileRef = useRef(null);
  const speakRef = useRef(false);
  useEffect(() => { speakRef.current = speakReplies; }, [speakReplies]);

  const layout = useMemo(() => buildLayout(app.ecad), [app.ecad]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const sketch = useMemo(() => generateSketch(app.ecad), [app.ecad]);
  const checks = useMemo(() => checkDesign(app.ecad, layout), [app.ecad, layout]);
  const commit = useCallback((next) => { appRef.current = next; setApp(next); }, []);
  const isEcad = app.mode === "ecad";

  const flash = useCallback((text) => { setToast(text); clearTimeout(flash.t); flash.t = setTimeout(() => setToast(null), 2600); }, []);

  // ---------------------------------------------------------------- commands
  const doExport = useCallback(async (fmt) => {
    const cur = appRef.current;
    const vp = vpRef.current;
    const base = cur.mode === "ecad" ? "cadvoice-circuit" : "cadvoice-room";
    if (fmt === "ino") download("cadvoice_sketch.ino", generateSketch(cur.ecad), "text/plain");
    else if (fmt === "bom") download(`${base}-bom.csv`, bomCsv(cur), "text/csv");
    else if (fmt === "json") download(`${base}.cadvoice`, projectJson(cur), "application/json");
    else if (fmt === "png") { const a = document.createElement("a"); a.href = vp.screenshot(); a.download = `${base}.png`; a.click(); }
    else await export3D(vp.exportRoot(), fmt, base);
    flash(`Exported ${fmt.toUpperCase()}`);
  }, [flash]);

  const submit = useCallback((text, source = "voice-or-text") => {
    const t = text.trim();
    if (!t) return;
    const prev = appRef.current;
    const r = runCommand(prev, t, { simSnapshot: simRef.current.snap, simRunning: simRef.current.running });
    commit(r.app);
    setChat((c) => [...c, { text: t, parse: r.reply.parse, messages: r.reply.messages, source }].slice(-120));
    const e = r.effects;
    if (source === "library") flash(r.reply.messages.filter((m) => m.kind !== "info").map((m) => m.text).join(" ") || r.reply.messages.map((m) => m.text).join(" "));
    if (e.simulate === "start") setRunning(true);
    if (e.simulate === "stop") setRunning(false);
    if (e.showCode) { setConsoleTab("code"); setConsoleOpen(true); }
    if (e.simulate === "start" && r.app.mode === "ecad") { setConsoleTab((tab) => (tab === "code" ? tab : "sim")); }
    if (e.export) doExport(e.export);
    const grew = r.app.mode === "ecad" ? r.app.ecad.parts.length > prev.ecad.parts.length : r.app.cad.objects.length > prev.cad.objects.length;
    setTimeout(() => {
      const vp = vpRef.current;
      if (e.camera) vp.view(e.camera.view === "focus" ? "fit" : e.camera.view, e.camera.ids);
      else if (e.modeChanged || grew) vp.fit();
    }, 90);
    if (speakRef.current) speak(r.reply.messages.filter((m) => m.kind !== "info" || r.reply.messages.length === 1).map((m) => m.text).join(" "));
  }, [commit, doExport]);

  const voice = useVoice(useCallback((t) => submit(t, "voice"), [submit]));

  const runDemo = useCallback(async (demo) => {
    setMenu(null);
    setBusy(true);
    for (const step of demo.steps) {
      submit(step, "demo");
      await new Promise((r) => setTimeout(r, step.startsWith("clear") ? 200 : 700));
    }
    setBusy(false);
  }, [submit]);

  const addFromLibrary = useCallback((item, drop) => {
    const cur = appRef.current;
    if (item.command) { submit(item.command, "library"); return; }
    // Room objects: onto the selected object if it has room, else at the drop point / view centre
    const vp = vpRef.current;
    let point = drop?.point;
    let hitId = drop?.id || null;
    if (!drop) {
      const sel = cur.cad.objects.find((o) => o.id === cur.selection);
      if (sel) { point = [sel.position[0], sel.position[1]]; hitId = sel.id; }
      else { const tgt = vp.controls.target; point = [tgt.x, tgt.y]; }
    }
    const r = applyDrop({ ...cur, mode: "cad" }, item.type, point, hitId);
    commit(r.app);
    setChat((c) => [...c, { text: `add ${item.label.toLowerCase()}`, source: "library", parse: null, messages: [{ kind: "ok", text: r.message }] }]);
    flash(r.message);
  }, [commit, submit, flash]);

  // ---------------------------------------------------------------- viewport
  useEffect(() => {
    const vp = new Viewport(stageRef.current, {
      onSelect: (id) => {
        const cur = appRef.current;
        if (id === "wires") id = null;
        if (cur.selection !== id) commit({ ...cur, selection: id });
      },
      onHover: (h) => setHover(h),
      onPress: (id, down) => {
        simRef.current.setButton(id, down);
        if (down && !simRef.current.running) setRunning(true);
      },
      onDragEnd: (id, point, dropOn) => {
        const r = applyMoveTo(appRef.current, id, point, dropOn);
        commit(r.app);
        if (r.message) { flash(r.message); setChat((c) => [...c, { text: `drag ${r.app.cad.objects.find((o) => o.id === id)?.name}`, source: "library", parse: null, messages: [{ kind: "ok", text: r.message }] }]); }
      },
      isButton: (id) => appRef.current.ecad.parts.some((p) => p.id === id && p.type === "button"),
    });
    vpRef.current = vp;
    const cur = appRef.current;
    vp.syncCad(cur.cad.objects, cur.selection);
    vp.syncEcad(cur.ecad, buildLayout(cur.ecad), cur.selection);
    vp.setMode(cur.mode, true);
    setTimeout(() => vp.fit(), 60);
    window.__cadvoice = { vp, sim: simRef.current, get app() { return appRef.current; } };
    return () => vp.dispose();
  }, [commit, flash]);

  useEffect(() => { vpRef.current?.syncCad(app.cad.objects, app.selection); }, [app.cad, app.selection]);
  useEffect(() => { vpRef.current?.syncEcad(app.ecad, layout, app.selection); }, [app.ecad, layout, app.selection]);
  useEffect(() => { simRef.current.load(app.ecad, layout); }, [app.ecad, layout]);
  useEffect(() => { vpRef.current?.setMode(app.mode); setHover(null); }, [app.mode]);
  useEffect(() => { vpRef.current?.setLabels(labels); }, [labels]);
  useEffect(() => { vpRef.current?.setTurntable(turntable); }, [turntable]);
  useEffect(() => { try { localStorage.setItem(STORE_KEY, projectJson(app)); } catch { /* storage unavailable */ } }, [app]);
  useEffect(() => { if (window.__cadvoice) { window.__cadvoice.run = submit; window.__cadvoice.demo = (id) => runDemo(DEMOS.find((d) => d.id === id)); window.__cadvoice.add = addFromLibrary; } }, [submit, runDemo, addFromLibrary]);

  // simulation clock
  useEffect(() => {
    let raf;
    let last = performance.now();
    let acc = 0;
    const tick = (now) => {
      const dt = now - last;
      last = now;
      const sim = simRef.current;
      sim.advance(dt);
      vpRef.current?.setSimVisuals(sim.visuals());
      acc += dt;
      if (acc > 120) { acc = 0; setReport(sim.report()); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  useEffect(() => { simRef.current.running = running; }, [running]);
  useEffect(() => { simRef.current.speed = speed; }, [speed]);

  // hover card + breadboard strip highlight
  const card = useMemo(() => hoverInfo(hover, app, layout, simRef.current), [hover, app, layout, report]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { vpRef.current?.setStrip(card?.strip || null, card?.hole || null); }, [card]);

  // keyboard
  useEffect(() => {
    const key = (e) => {
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); submit(e.shiftKey ? "redo" : "undo"); }
      if (typing) return;
      const cur = appRef.current;
      if (e.key === "Escape") { commit({ ...cur, selection: null }); setMenu(null); }
      if ((e.key === "Delete" || e.key === "Backspace") && cur.selection) {
        const name = cur.cad.objects.find((o) => o.id === cur.selection)?.name || cur.ecad.parts.find((p) => p.id === cur.selection)?.name;
        if (name && !/^(Arduino|Breadboard)/.test(name)) submit(`delete ${name}`);
      }
      if (e.key.toLowerCase() === "f") vpRef.current?.fit(cur.selection ? [cur.selection] : undefined);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [submit, commit]);

  const setMode = (mode) => { if (appRef.current.mode !== mode) commit({ ...appRef.current, mode, selection: null }); };

  const onDrop = (e) => {
    const raw = e.dataTransfer.getData("application/x-cadvoice");
    if (!raw) return;
    e.preventDefault();
    const item = JSON.parse(raw);
    if (item.command) { addFromLibrary(item); return; }
    const hit = vpRef.current.pickAt(e.clientX, e.clientY);
    if (hit) addFromLibrary(item, hit);
  };

  const openFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    f.text().then((txt) => {
      try { commit(loadProject(appRef.current, txt)); flash(`Opened ${f.name}`); setTimeout(() => vpRef.current.fit(), 100); }
      catch (err) { flash(`Couldn't open ${f.name}: ${err.message}`); }
    });
    e.target.value = "";
  };

  const last = chat.length ? chat[chat.length - 1] : null;
  const selected = isEcad ? app.ecad.parts.find((p) => p.id === app.selection) : app.cad.objects.find((o) => o.id === app.selection);
  const empty = isEcad ? app.ecad.parts.length === 0 : app.cad.objects.length === 0;
  const errors = checks.filter((c) => c.level === "error").length + (report?.faults?.length || 0);

  return (
    <div className={`app ${app.mode} ${libraryOpen ? "lib-open" : ""}`} onClick={() => menu && setMenu(null)}>
      <div className="stage" ref={stageRef} onDragOver={(e) => { if (e.dataTransfer.types.includes("application/x-cadvoice")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }} onDrop={onDrop} />

      <header className="top">
        <div className="brand">
          <span className="mark"><i /><i /><i /></span>
          <div><b>CADVoice</b><span>say it · see it</span></div>
        </div>
        <nav className="switch" role="tablist" aria-label="Workspace">
          <button role="tab" aria-selected={!isEcad} className={!isEcad ? "on" : ""} onClick={() => setMode("cad")}>
            <Icon name="sofa" size={18} /><span><b>Room</b><em>spaces &amp; objects</em></span>
          </button>
          <button role="tab" aria-selected={isEcad} className={isEcad ? "on" : ""} onClick={() => setMode("ecad")}>
            <Icon name="arduino" size={18} /><span><b>Circuit</b><em>Arduino &amp; breadboard</em></span>
          </button>
        </nav>
        <div className="top-actions" onClick={(e) => e.stopPropagation()}>
          <button className="icon-btn" onClick={() => submit("undo")} disabled={!app.past.length} title="Undo (Ctrl+Z)"><Icon name="undo" size={18} /></button>
          <button className="icon-btn" onClick={() => submit("redo")} disabled={!app.future.length} title="Redo (Ctrl+Shift+Z)"><Icon name="redo" size={18} /></button>
          <div className="menu-wrap">
            <button className="ghost-btn" onClick={() => setMenu(menu === "demos" ? null : "demos")}><Icon name="sparkle" size={16} /> Demos</button>
            {menu === "demos" && (
              <div className="menu card wide">
                {["cad", "ecad"].map((m) => (
                  <div key={m}>
                    <div className="group-label">{m === "cad" ? "Room" : "Circuit"}</div>
                    {DEMOS.filter((d) => d.mode === m).map((d) => <button key={d.id} onClick={() => runDemo(d)}><b>{d.title}</b><span>{d.blurb}</span></button>)}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="menu-wrap">
            <button className="ink-btn" onClick={() => setMenu(menu === "export" ? null : "export")}><Icon name="download" size={16} /> Export</button>
            {menu === "export" && (
              <div className="menu card">
                {[["glb", "3D model · GLB"], ["stl", "Mesh · STL"], ["obj", "Mesh · OBJ"], ["png", "Image · PNG"], ["ino", "Arduino sketch · INO"], ["bom", "Parts list · CSV"], ["json", "Project · .cadvoice"]].map(([f, l]) => (
                  <button key={f} onClick={() => { setMenu(null); doExport(f); }}>{l}</button>
                ))}
                <button onClick={() => { setMenu(null); fileRef.current?.click(); }}>Open project…</button>
              </div>
            )}
            <input ref={fileRef} type="file" accept=".cadvoice,.json" hidden onChange={openFile} />
          </div>
        </div>
      </header>

      <Library mode={app.mode} open={libraryOpen} onToggle={() => setLibraryOpen(!libraryOpen)} onAdd={(it) => addFromLibrary(it)} selectionName={!isEcad && selected ? selected.name : null} />

      <div className="tools">
        <button className="icon-btn" onClick={() => vpRef.current.view("home")} title="Home view"><Icon name="home" size={18} /></button>
        <button className="icon-btn" onClick={() => vpRef.current.fit(app.selection ? [app.selection] : undefined)} title="Frame selection (F)"><Icon name="focus" size={18} /></button>
        <button className={`icon-btn ${turntable ? "on" : ""}`} onClick={() => setTurntable(!turntable)} title="Turntable"><Icon name="spin" size={18} /></button>
        <button className={`icon-btn ${labels ? "on" : ""}`} onClick={() => setLabels(!labels)} title="Labels"><Icon name="tag" size={18} /></button>
        <button className="icon-btn" onClick={() => doExport("png")} title="Snapshot"><Icon name="camera" size={18} /></button>
      </div>

      <div className="right">
        {selected && (isEcad
          ? <PartInspector app={app} report={report} onCommand={(c) => submit(c, "library")} onClose={() => commit({ ...appRef.current, selection: null })} />
          : <ObjectInspector app={app} onEdit={(fn, id, move) => commit(applyEdit(appRef.current, id, fn, move))} onCommand={(c) => submit(c, "library")} onClose={() => commit({ ...appRef.current, selection: null })} />)}
        {isEcad ? (
          <section className={`card console ${consoleOpen ? "" : "closed"}`}>
            <header className="console-head">
              <div className="tabs">
                {[["sim", "Simulate"], ["code", "Code"], ["checks", `Checks${errors ? ` · ${errors}` : ""}`]].map(([k, l]) => (
                  <button key={k} className={consoleTab === k && consoleOpen ? "on" : ""} onClick={() => { setConsoleTab(k); setConsoleOpen(true); }}>{l}</button>
                ))}
              </div>
              <button className={`run ${running ? "live" : ""}`} onClick={() => setRunning(!running)} title={running ? "Pause" : "Run"}><Icon name={running ? "pause" : "play"} size={14} /></button>
              <button className="icon-btn sm" onClick={() => setConsoleOpen(!consoleOpen)} title={consoleOpen ? "Collapse" : "Expand"}><Icon name="chevron" size={15} className={consoleOpen ? "rot90" : ""} /></button>
            </header>
            {consoleOpen && (
              <div className="console-body">
                {consoleTab === "code" && <CodePanel code={sketch} onDownload={() => doExport("ino")} />}
                {consoleTab === "sim" && <SimPanel report={report} running={running} onToggle={() => setRunning(!running)} onReset={() => { simRef.current.load(app.ecad, layout); setRunning(true); }} speed={speed} onSpeed={setSpeed} app={app} sim={simRef.current} onButton={(id, d) => { simRef.current.setButton(id, d); if (d && !running) setRunning(true); }} onPot={(id, v) => simRef.current.setPot(id, v)} />}
                {consoleTab === "checks" && <ChecksPanel checks={checks} faults={report?.faults} />}
              </div>
            )}
          </section>
        ) : (
          <section className={`card console ${consoleOpen ? "" : "closed"}`}>
            <header className="console-head">
              <div className="tabs"><button className="on" onClick={() => setConsoleOpen(true)}>Scene · {app.cad.objects.length}</button></div>
              <button className="icon-btn sm" onClick={() => setConsoleOpen(!consoleOpen)}><Icon name="chevron" size={15} className={consoleOpen ? "rot90" : ""} /></button>
            </header>
            {consoleOpen && <div className="console-body"><SceneTree objects={app.cad.objects} selection={app.selection} onSelect={(id) => { commit({ ...appRef.current, selection: id }); vpRef.current.fit([id], 1.2); }} /></div>}
          </section>
        )}
      </div>

      {empty && !busy && (
        <div className="welcome card">
          <div className="eyebrow">{isEcad ? "Circuit bench" : "Room"}</div>
          <h1>{isEcad ? "Describe a circuit." : "Describe a space."}</h1>
          <p>{isEcad ? "Talk like you would to a friend who knows electronics. Parts get wired onto the breadboard, the Arduino code is written, and the simulation runs." : "Say what goes where. Things land exactly on surfaces, never through each other, and stay put when you move what's under them."}</p>
          <div className="examples">
            {(isEcad
              ? ["add 2 resistors and connect it to arduino and make them blink alternatively", "make police lights", "make a doorbell"]
              : ["put a table and keep a book on it", "make the room cozy", "set up a home office"]
            ).map((s) => <button key={s} onClick={() => submit(s)}>“{s}”</button>)}
          </div>
          <div className="hint"><kbd>Space</kbd> hold to talk · <kbd>/</kbd> type · drag items from the library</div>
        </div>
      )}

      {card && (
        <div className={`hover-card ${card.accent ? "accent" : ""} ${card.dim ? "dim" : ""}`} style={{ left: Math.min(window.innerWidth - 300, (hover?.x || 0) + 18), top: Math.min(window.innerHeight - 180, (hover?.y || 0) + 18) }}>
          <div className="hc-title">{card.swatch && <i style={{ background: card.swatch }} />}{card.title}</div>
          {card.sub && <div className="hc-sub">{card.sub}</div>}
          {card.lines.map(([k, v]) => <div key={k} className="hc-row"><span>{k}</span><b>{v}</b></div>)}
          {card.hint && <div className="hc-hint">{card.hint}</div>}
        </div>
      )}

      {historyOpen && <HistoryPanel chat={chat} onClose={() => setHistoryOpen(false)} onReplay={(t) => submit(t)} />}

      <CommandDock last={last && last.source !== "library" ? last : chat.slice().reverse().find((c) => c.source !== "library") || null} onSubmit={submit} voice={voice} suggestions={SUGGESTIONS[app.mode]} busy={busy} onHistory={() => setHistoryOpen(!historyOpen)} historyOpen={historyOpen} speakReplies={speakReplies} onSpeakReplies={setSpeakReplies} mode={app.mode} />

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
