import { useMemo, useState } from "react";
import { ROOM_LIBRARY, CIRCUIT_LIBRARY } from "./library.js";
import { Icon } from "./icons.jsx";

export function Library({ mode, open, onToggle, onAdd, selectionName }) {
  const [q, setQ] = useState("");
  const groups = mode === "ecad" ? CIRCUIT_LIBRARY : ROOM_LIBRARY;
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return groups;
    return groups.map((g) => ({ ...g, items: g.items.filter((i) => `${i.label} ${i.sub || ""} ${i.id}`.toLowerCase().includes(s)) })).filter((g) => g.items.length);
  }, [groups, q]);

  if (!open) {
    return (
      <button className="library-tab" onClick={onToggle} title="Open the component library">
        <Icon name="grid" size={18} /><span>Library</span>
      </button>
    );
  }
  return (
    <aside className="card library" aria-label="Component library">
      <header className="lib-head">
        <div>
          <div className="title">{mode === "ecad" ? "Parts" : "Objects"}</div>
          <div className="sub">{mode === "ecad" ? "click to add · auto-wired" : selectionName ? `click → onto ${selectionName} · or drag anywhere` : "click to add · drag onto the scene"}</div>
        </div>
        <button className="icon-btn" onClick={onToggle} title="Hide library"><Icon name="close" size={16} /></button>
      </header>
      <label className="search">
        <Icon name="search" size={15} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === "ecad" ? "LED, resistor, button…" : "table, lamp, plant…"} />
      </label>
      <div className="lib-scroll">
        {filtered.map((g) => (
          <div key={g.title} className="lib-group">
            <div className="group-label">{g.title}</div>
            <div className="tiles">
              {g.items.map((it) => (
                <button
                  key={it.id}
                  className="tile"
                  draggable
                  onDragStart={(e) => { e.dataTransfer.setData("application/x-cadvoice", JSON.stringify(it)); e.dataTransfer.effectAllowed = "copy"; }}
                  onClick={() => onAdd(it)}
                  title={it.command ? `“${it.command}”` : `Add ${it.label}`}
                >
                  <span className="tile-icon" style={it.swatch ? { color: it.swatch } : undefined}><Icon name={it.icon} size={22} /></span>
                  <span className="tile-label">{it.label}</span>
                  {it.sub && <span className="tile-sub">{it.sub}</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
        {!filtered.length && <div className="empty-note">Nothing matches “{q}”. You can still just say it.</div>}
      </div>
    </aside>
  );
}
