// File exports: 3D (GLB/STL/OBJ), PNG, Arduino sketch, BOM, project JSON.
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { formatOhms } from "../ecad/parts.js";

export function download(name, data, type = "application/octet-stream") {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function export3D(root, format, base = "cadvoice") {
  root.updateMatrixWorld(true);
  if (format === "glb") {
    const data = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true });
    download(`${base}.glb`, data, "model/gltf-binary");
  } else if (format === "stl") {
    download(`${base}.stl`, new STLExporter().parse(root, { binary: true }), "model/stl");
  } else if (format === "obj") {
    download(`${base}.obj`, new OBJExporter().parse(root), "text/plain");
  }
}

export function bomCsv(app) {
  const rows = [["Ref", "Part", "Value", "Connection"]];
  const blocks = app.ecad.blocks;
  for (const p of app.ecad.parts) {
    const b = blocks.find((x) => x.led === p.id || x.resistor === p.id || x.part === p.id);
    rows.push([p.name, p.label, p.type === "resistor" || p.type === "potentiometer" ? formatOhms(p.attrs.value) : p.attrs.color || "", b?.pin || ""]);
  }
  for (const o of app.cad.objects) rows.push([o.name, o.label, `${Math.round(o.size[0] * 1000)}x${Math.round(o.size[1] * 1000)}x${Math.round(o.size[2] * 1000)} mm`, o.support ? `on ${app.cad.objects.find((x) => x.id === o.support.id)?.name}` : "floor"]);
  return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
}

export function projectJson(app) {
  return JSON.stringify({ format: "cadvoice", version: 2, mode: app.mode, cad: app.cad, ecad: app.ecad }, null, 2);
}
