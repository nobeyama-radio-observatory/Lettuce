import { elpaCurve, visibility, type ElpaPoint, type Source } from "../core/elpa.ts";
import type { ReceiverTable } from "../core/receivers.ts";
import { FormError } from "./form.ts";
import { fillFromUrl, fmt, readValues, renderMessages, saveToUrl } from "./page.ts";
import { nsourceToLine, readElpaForm } from "./sources-input.ts";

/** 仰角の下限と上限 [度]（いまのツールの図の線と同じ） */
const EL_LIMITS = [12, 80];

const SVG = "http://www.w3.org/2000/svg";
const W = 720;
const PANEL_H = 220;
const GAP = 56;
const M = { left: 52, right: 16, top: 26, bottom: 34 };

const form = document.querySelector<HTMLFormElement>("#elpa-form")!;
const messages = document.querySelector<HTMLElement>("#messages")!;
const results = document.querySelector<HTMLElement>("#results")!;
const fileInput = document.querySelector<HTMLInputElement>("#files")!;
const sourcesArea = form.elements.namedItem("sources") as HTMLTextAreaElement;

const receivers = await fetch("data/receivers.json").then((r) => r.json() as Promise<ReceiverTable>);
const rotationRanges = receivers.receivers.filter((r) => r.rotationRangeDeg !== null);

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node;
}

const hm = (h: number) => {
  const m = Math.round(h * 60) % (24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** 線を path の d にする。回転角の 360° の飛びでは線を切る */
function pathData(points: ElpaPoint[], key: "el" | "rot", x: (v: number) => number, y: (v: number) => number): string {
  let d = "";
  let prev: number | undefined;
  for (const p of points) {
    const v = p[key];
    d += `${prev === undefined || Math.abs(v - prev) > 180 ? "M" : "L"}${x(p.lst).toFixed(1)},${y(v).toFixed(1)}`;
    prev = v;
  }
  return d;
}

interface Panel {
  key: "el" | "rot";
  title: string;
  min: number;
  max: number;
  step: number;
  refs: { value: number; label: string }[];
}

function draw(sources: Source[], curves: ElpaPoint[][]): HTMLElement {
  const rots = curves.flat().map((p) => p.rot);
  const panels: Panel[] = [
    {
      key: "el",
      title: "Elevation (deg)",
      min: 0,
      max: 90,
      step: 30,
      refs: EL_LIMITS.map((v) => ({ value: v, label: `${v}°` })),
    },
    {
      key: "rot",
      title: "Rotation angle (deg)",
      // いまのツールは ±180° で切る。範囲の外に出る曲線も見えるよう、60° 刻みで広げる
      min: Math.min(-180, Math.floor(Math.min(...rots) / 60) * 60),
      max: Math.max(180, Math.ceil(Math.max(...rots) / 60) * 60),
      step: 60,
      refs: rotationRanges.flatMap((r) =>
        r.rotationRangeDeg!.map((v) => ({ value: v, label: `${r.name} limit ${v > 0 ? "+" : ""}${v}°` })),
      ),
    },
  ];
  const H = M.top + panels.length * PANEL_H + (panels.length - 1) * GAP + M.bottom;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img" });
  svg.append(el("title", {}, "Elevation and rotation angle against LST"));
  const x = (lst: number) => M.left + (lst / 24) * (W - M.left - M.right);
  const ys: ((v: number) => number)[] = [];

  panels.forEach((panel, i) => {
    const top = M.top + i * (PANEL_H + GAP);
    const y = (v: number) => top + PANEL_H - ((v - panel.min) / (panel.max - panel.min)) * PANEL_H;
    ys.push(y);
    const g = el("g", {});
    for (let v = panel.min; v <= panel.max; v += panel.step) {
      g.append(el("line", { x1: x(0), x2: x(24), y1: y(v), y2: y(v), class: "grid" }));
      g.append(el("text", { x: M.left - 6, y: y(v) + 4, class: "tick", "text-anchor": "end" }, String(v)));
    }
    for (let h = 0; h <= 24; h += 3) {
      g.append(el("line", { x1: x(h), x2: x(h), y1: top, y2: top + PANEL_H, class: "grid" }));
      g.append(el("text", { x: x(h), y: top + PANEL_H + 16, class: "tick", "text-anchor": "middle" }, String(h)));
    }
    for (const ref of panel.refs) {
      if (ref.value < panel.min || ref.value > panel.max) continue;
      g.append(el("line", { x1: x(0), x2: x(24), y1: y(ref.value), y2: y(ref.value), class: "ref" }));
      g.append(el("text", { x: x(24) - 4, y: y(ref.value) - 4, class: "ref-label", "text-anchor": "end" }, ref.label));
    }
    g.append(el("text", { x: M.left, y: top - 10, class: "axis-title" }, panel.title));
    if (i === panels.length - 1) {
      g.append(el("text", { x: (x(0) + x(24)) / 2, y: top + PANEL_H + 30, class: "axis-title", "text-anchor": "middle" }, "LST (h)"));
    }
    const clipId = `clip-${panel.key}`;
    const clip = el("clipPath", { id: clipId });
    clip.append(el("rect", { x: x(0), y: top, width: x(24) - x(0), height: PANEL_H }));
    g.append(clip);
    const lines = el("g", { "clip-path": `url(#${clipId})` });
    curves.forEach((c, s) => {
      lines.append(el("path", { d: pathData(c, panel.key, x, y), class: `series s${s + 1}` }));
    });
    g.append(lines);
    // 4天体までは、仰角の図の最も高いところに名前を書く。重なるラベルは上にずらす
    if (panel.key === "el" && sources.length <= 4) {
      const placed: { x0: number; x1: number; y: number }[] = [];
      curves.forEach((c, s) => {
        const peak = c.reduce((a, b) => (b.el > a.el ? b : a));
        if (peak.el < 0) return;
        const name = sources[s]!.name;
        const width = name.length * 7 + 6;
        const px = x(peak.lst);
        const anchor = peak.lst < 2 ? "start" : peak.lst > 22 ? "end" : "middle";
        const x0 = anchor === "start" ? px : anchor === "end" ? px - width : px - width / 2;
        let ly = y(peak.el) - 6;
        while (placed.some((b) => x0 < b.x1 && x0 + width > b.x0 && Math.abs(ly - b.y) < 14)) ly -= 14;
        placed.push({ x0, x1: x0 + width, y: ly });
        g.append(el("text", { x: px, y: ly, class: "direct-label", "text-anchor": anchor }, name));
      });
    }
    svg.append(g);
  });

  // ホバーで LST の縦線と、その時刻の値を出す
  const cross = el("line", { y1: M.top, y2: H - M.bottom, class: "crosshair", visibility: "hidden" });
  const dots = curves.flatMap((_, s) => panels.map(() => el("circle", { r: 4, class: `dot s${s + 1}`, visibility: "hidden" })));
  svg.append(cross, ...dots);
  const readout = document.createElement("p");
  readout.className = "readout";
  readout.textContent = "Move the pointer over the chart to read the values.";
  const show = (lst: number) => {
    const i = Math.max(0, Math.min(24 * 60, Math.round(lst * 60)));
    cross.setAttribute("x1", String(x(i / 60)));
    cross.setAttribute("x2", String(x(i / 60)));
    cross.setAttribute("visibility", "visible");
    curves.forEach((c, s) => {
      panels.forEach((panel, k) => {
        const v = c[i]![panel.key];
        const dot = dots[s * panels.length + k]!;
        const inside = v >= panel.min && v <= panel.max;
        dot.setAttribute("cx", String(x(i / 60)));
        dot.setAttribute("cy", String(ys[k]!(v)));
        dot.setAttribute("visibility", inside ? "visible" : "hidden");
      });
    });
    readout.textContent =
      `LST ${hm(i / 60)} — ` +
      curves.map((c, s) => `${sources[s]!.name}: EL ${fmt(c[i]!.el, 1)}°, rot. ${fmt(c[i]!.rot, 1)}°`).join(" / ");
  };
  svg.addEventListener("pointermove", (ev) => {
    const box = svg.getBoundingClientRect();
    const px = ((ev.clientX - box.left) / box.width) * W;
    show(((px - M.left) / (W - M.left - M.right)) * 24);
  });
  svg.addEventListener("pointerleave", () => {
    cross.setAttribute("visibility", "hidden");
    dots.forEach((d) => d.setAttribute("visibility", "hidden"));
  });
  const wrap = document.createElement("div");
  wrap.append(svg, readout);
  return wrap;
}

function legend(sources: Source[]): HTMLElement {
  const ul = document.createElement("ul");
  ul.className = "legend";
  sources.forEach((s, i) => {
    const li = document.createElement("li");
    const sw = document.createElement("span");
    sw.className = `swatch s${i + 1}`;
    li.append(sw, s.name);
    ul.append(li);
  });
  return ul;
}

function table(sources: Source[]): HTMLTableElement {
  const t = document.createElement("table");
  const head = t.createTHead().insertRow();
  for (const h of ["Source", "Transit (LST)", "Max. elevation", `Hours above ${EL_LIMITS[0]}°`]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = h;
    head.append(th);
  }
  const body = t.createTBody();
  for (const s of sources) {
    const v = visibility(s, EL_LIMITS[0]!);
    const tr = body.insertRow();
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = s.name;
    tr.append(th);
    tr.insertCell().textContent = hm(v.transitLst);
    tr.insertCell().textContent = `${fmt(v.maxEl, 1)}°`;
    tr.insertCell().textContent = `${fmt(v.hoursAbove, 1)} h`;
  }
  return t;
}

function run(): void {
  const values = readValues(form);
  saveToUrl(values);
  try {
    const input = readElpaForm(values);
    const curves = input.sources.map((s) => elpaCurve(s, input.offsetDeg));
    renderMessages(messages, "note", []);
    results.replaceChildren(legend(input.sources), draw(input.sources, curves), table(input.sources));
  } catch (e) {
    results.replaceChildren();
    if (e instanceof FormError || e instanceof RangeError) {
      renderMessages(messages, "error", [`Error: ${e.message}`]);
    } else {
      renderMessages(messages, "error", ["Error: unexpected failure. Please report it."]);
      throw e;
    }
  }
}

// 指示書の天体の表を読み込み、一覧に足す。ファイルはブラウザの中で読み、サーバーに送らない
fileInput.addEventListener("change", async () => {
  const lines: string[] = [];
  try {
    for (const file of fileInput.files ?? []) lines.push(nsourceToLine(await file.text(), file.name));
  } catch (e) {
    if (e instanceof FormError) {
      renderMessages(messages, "error", [`Error: ${e.message}`]);
      return;
    }
    throw e;
  } finally {
    fileInput.value = "";
  }
  const current = sourcesArea.value.trimEnd();
  sourcesArea.value = (current === "" ? "" : current + "\n") + lines.join("\n");
  run();
});

form.addEventListener("submit", (ev) => {
  ev.preventDefault();
  run();
});
if (fillFromUrl(form)) run();
