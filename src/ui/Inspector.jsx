import { CAD_CATALOG, MATERIAL_COLORS } from "../cad/catalog.js";
import { LED_COLORS, formatOhms, PWM_PINS } from "../ecad/parts.js";
import { blockInfo, describeTask } from "../ecad/program.js";
import { Icon } from "./icons.jsx";

const cm = (m) => Math.round(m * 1000) / 10;
// dark icon on light swatches, light icon on dark ones
const inkFor = (hex) => { const h = /^#([0-9a-f]{6})$/i.exec(hex || ""); if (!h) return "#fff"; const n = parseInt(h[1], 16); return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) > 160 ? "#17181c" : "#ffffff"; };

function Num({ label, value, onChange, step = 1, unit }) {
  return (
    <label className="num">
      <span>{label}</span>
      <input type="number" step={step} value={value} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(v); }} />
      {unit && <em>{unit}</em>}
    </label>
  );
}

// ---------------------------------------------------------------- Room object
export function ObjectInspector({ app, onEdit, onCommand, onClose }) {
  const obj = app.cad.objects.find((o) => o.id === app.selection);
  if (!obj) return null;
  const parent = obj.support ? app.cad.objects.find((o) => o.id === obj.support.id) : null;
  const kids = app.cad.objects.filter((o) => o.support?.id === obj.id);
  const others = app.cad.objects.filter((o) => o.id !== obj.id && !kids.includes(o));
  return (
    <section className="card inspector">
      <header className="card-head">
        <span className="chip-icon" style={{ background: obj.color, color: inkFor(obj.color) }}><Icon name={obj.type} size={18} /></span>
        <div className="grow">
          <input className="title-input" value={obj.name} onChange={(e) => onEdit((o) => (o.name = e.target.value), obj.id)} />
          <div className="sub">{CAD_CATALOG[obj.type]?.label} · {obj.material}</div>
        </div>
        <button className="icon-btn" onClick={onClose} title="Deselect (Esc)"><Icon name="close" size={16} /></button>
      </header>
      <div className={`contact ${parent ? "on" : ""}`}>
        <b>{parent ? `Resting on ${parent.name}` : obj.position[2] > 0.001 ? "Floating" : "Standing on the floor"}</b>
        <span>{parent ? `bottom at ${cm(obj.position[2])} cm · contact gap 0.0 cm` : obj.position[2] > 0.001 ? `${cm(obj.position[2])} cm above the floor` : "z = 0 cm"}</span>
        {kids.length > 0 && <span>Carrying {kids.map((k) => k.name).join(", ")}</span>}
      </div>
      <div className="field-group">
        <div className="group-label">Size</div>
        <div className="row3">
          <Num label="W" unit="cm" value={cm(obj.size[0])} onChange={(v) => onEdit((o) => (o.size[0] = Math.max(0.005, v / 100)), obj.id)} />
          <Num label="D" unit="cm" value={cm(obj.size[1])} onChange={(v) => onEdit((o) => (o.size[1] = Math.max(0.005, v / 100)), obj.id)} />
          <Num label="H" unit="cm" value={cm(obj.size[2])} onChange={(v) => onEdit((o) => (o.size[2] = Math.max(0.005, v / 100)), obj.id)} />
        </div>
      </div>
      <div className="field-group">
        <div className="group-label">Placement</div>
        <div className="row3">
          <Num label="X" unit="cm" value={cm(obj.position[0])} onChange={(v) => onEdit((o) => (o.position[0] = v / 100), obj.id, true)} />
          <Num label="Y" unit="cm" value={cm(obj.position[1])} onChange={(v) => onEdit((o) => (o.position[1] = v / 100), obj.id, true)} />
          <Num label="Turn" unit="°" step={15} value={Math.round(((obj.rotation || 0) * 180) / Math.PI)} onChange={(v) => onEdit((o) => (o.rotation = (v * Math.PI) / 180), obj.id, true)} />
        </div>
      </div>
      <div className="field-group">
        <div className="group-label">Finish</div>
        <div className="row">
          <input type="color" className="color" value={/^#[0-9a-f]{6}$/i.test(obj.color) ? obj.color : "#888888"} onChange={(e) => onEdit((o) => { o.color = e.target.value; o.colorName = null; }, obj.id)} />
          <select value={obj.material} onChange={(e) => onEdit((o) => { o.material = e.target.value; o.color = MATERIAL_COLORS[e.target.value] || o.color; }, obj.id)}>
            {[...new Set([obj.material, "wood", "fabric", "leather", "metal", "chrome", "gold", "glass", "ceramic", "marble", "plastic", "rubber"])].map((m) => <option key={m}>{m}</option>)}
          </select>
        </div>
      </div>
      {others.length > 0 && (
        <div className="field-group">
          <div className="group-label">Turn to face</div>
          <select value="" onChange={(e) => e.target.value && onCommand(`turn ${obj.name} towards ${e.target.value}`)}>
            <option value="">choose an object…</option>
            {others.map((o) => <option key={o.id} value={o.name}>{o.name}</option>)}
          </select>
        </div>
      )}
      <div className="actions">
        <button onClick={() => onCommand(`duplicate ${obj.name}`)}><Icon name="copy" size={15} /> Duplicate</button>
        <button onClick={() => onCommand(`rotate ${obj.name} 90 degrees`)}><Icon name="spin" size={15} /> Turn 90°</button>
        <button className="danger" onClick={() => onCommand(`delete ${obj.name}`)}><Icon name="trash" size={15} /> Delete</button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Circuit part
const DIGITAL = ["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12", "D13"];
const ANALOG = ["A0", "A1", "A2", "A3", "A4", "A5"];
const OHMS = [100, 150, 220, 330, 470, 680, 1000, 2200, 4700, 10000];

export function PartInspector({ app, report, onCommand, onClose }) {
  const d = app.ecad;
  const part = d.parts.find((p) => p.id === app.selection);
  if (!part) return null;
  const block = d.blocks.find((b) => b.led === part.id || b.resistor === part.id || b.part === part.id);
  const info = blockInfo(d);
  const tasks = block ? (d.tasks || []).filter((t) => (t.outputs || []).includes(block.id) || t.output === block.id || t.button === block.id || t.pot === block.id || t.speedPot === block.id) : [];
  const led = report?.leds.find((l) => l.id === (part.type === "led" ? part.id : block?.led));
  const usedBy = (pin) => { const b = d.blocks.find((x) => x.pin === pin && x !== block); return b ? info.get(b.id)?.name : null; };
  const pinChoices = part.type === "potentiometer" ? ANALOG : [...DIGITAL, ...ANALOG];
  const ref = part.name;
  const icon = { led: "led", resistor: "resistor", button: "button", buzzer: "buzzer", potentiometer: "potentiometer", arduino: "arduino", breadboard: "breadboard" }[part.type];
  return (
    <section className="card inspector">
      <header className="card-head">
        <span className="chip-icon" style={part.type === "led" ? { background: LED_COLORS[part.attrs.color]?.hex, color: inkFor(LED_COLORS[part.attrs.color]?.hex) } : undefined}><Icon name={icon} size={18} /></span>
        <div className="grow">
          <div className="title">{part.name}</div>
          <div className="sub">{part.label}{part.type === "resistor" ? ` · ${formatOhms(part.attrs.value)}` : ""}</div>
        </div>
        <button className="icon-btn" onClick={onClose} title="Deselect (Esc)"><Icon name="close" size={16} /></button>
      </header>

      {part.type === "arduino" && (
        <div className="contact on"><b>Arduino Uno</b><span>Pins in use: {d.blocks.filter((b) => b.pin).map((b) => `${b.pin} → ${info.get(b.id)?.name}`).join(", ") || "none"}</span></div>
      )}
      {part.type === "breadboard" && (
        <div className="contact on"><b>Breadboard · 30 rows</b><span>Each row is two 5-hole strips (a–e, f–j). Hover any hole to see what it connects to.</span></div>
      )}

      {block && (
        <div className={`contact ${block.pin ? "on" : "off"}`}>
          <b>{block.pin ? `Connected to ${block.pin}` : "Not connected"}</b>
          <span>
            {block.kind === "led" && block.resistor ? `through ${info.get(block.id) && d.parts.find((p) => p.id === block.resistor)?.name}, cathode to GND` : ""}
            {block.kind === "led" && !block.resistor ? "no resistor — expect too much current!" : ""}
            {block.kind === "resistor" ? "far end open — add an LED to complete the loop" : ""}
            {block.kind === "button" ? "other side to GND · internal pull-up" : ""}
            {block.kind === "pot" ? "ends on 5 V and GND, wiper to the pin" : ""}
            {block.kind === "buzzer" ? "(−) to GND" : ""}
          </span>
        </div>
      )}

      {led && (
        <div className="meters">
          <div><span>Current</span><b>{(led.current * 1000).toFixed(1)}<em>mA</em></b></div>
          <div><span>Voltage</span><b>{led.vd.toFixed(2)}<em>V</em></b></div>
          <div><span>State</span><b className={led.burnt ? "bad" : led.on ? "good" : ""}>{led.burnt ? "burnt" : led.on ? "lit" : "off"}</b></div>
        </div>
      )}

      {block && (
        <div className="field-group">
          <div className="group-label">Arduino pin</div>
          <div className="pin-grid">
            {pinChoices.map((pin) => {
              const owner = usedBy(pin);
              return (
                <button key={pin} className={`pin ${block.pin === pin ? "on" : ""} ${owner ? "busy" : ""} ${PWM_PINS.includes(pin) ? "pwm" : ""}`} title={owner ? `in use by ${owner} — they will swap` : PWM_PINS.includes(pin) ? "PWM capable" : ""} onClick={() => block.pin !== pin && onCommand(`connect ${ref} to ${pin}`)}>
                  {pin.replace(/^D/, "")}
                </button>
              );
            })}
          </div>
          <div className="legend"><i className="pwm" /> PWM <i className="busy" /> in use (swaps)</div>
        </div>
      )}

      {part.type === "led" && (
        <div className="field-group">
          <div className="group-label">Colour</div>
          <div className="row">
            {Object.entries(LED_COLORS).map(([name, c]) => (
              <button key={name} className={`dot ${part.attrs.color === name ? "on" : ""}`} style={{ background: c.hex }} title={`${name} · Vf ${c.vf} V`} onClick={() => onCommand(`make ${ref} ${name}`)} />
            ))}
          </div>
        </div>
      )}
      {(part.type === "resistor" || part.type === "potentiometer") && (
        <div className="field-group">
          <div className="group-label">Resistance</div>
          <select value={part.attrs.value} onChange={(e) => onCommand(`set ${ref} to ${e.target.value} ohms`)}>
            {[...new Set([part.attrs.value, ...OHMS])].sort((a, b) => a - b).map((v) => <option key={v} value={v}>{formatOhms(v)}</option>)}
          </select>
        </div>
      )}

      {tasks.length > 0 && (
        <div className="field-group">
          <div className="group-label">Behaviour</div>
          {tasks.map((t) => <div key={t.id} className="behaviour-line">{describeTask(t, info)}</div>)}
        </div>
      )}

      {block && (
        <div className="actions">
          {part.type === "led" && <button onClick={() => onCommand(`make ${ref} blink`)}><Icon name="wave" size={15} /> Blink</button>}
          {part.type === "led" && <button onClick={() => onCommand(`flip ${ref}`)}><Icon name="flip" size={15} /> Flip</button>}
          {block.pin && <button onClick={() => onCommand(`disconnect ${ref}`)}><Icon name="unplug" size={15} /> Unplug</button>}
          <button className="danger" onClick={() => onCommand(`delete ${ref}`)}><Icon name="trash" size={15} /> Delete</button>
        </div>
      )}
    </section>
  );
}
