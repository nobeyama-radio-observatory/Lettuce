import { estimateOtf, OtfInputError } from "../core/otf.ts";
import { readOtfForm } from "./form.ts";
import { fmt, loadTables, wire, type Row } from "./page.ts";

const { atmosphere, receivers } = await loadTables();
const form = document.querySelector<HTMLFormElement>("#otf-form")!;
const messages = document.querySelector<HTMLElement>("#messages")!;
const results = document.querySelector<HTMLElement>("#results")!;

wire(
  form,
  messages,
  results,
  (values) => {
    const input = readOtfForm(values, atmosphere, receivers);
    const r = estimateOtf(atmosphere, input);
    const rows: Row[] = [
      ["HPBW (approx.)", `${fmt(r.hpbwArcsec, 1)}″`],
      ["Scan speed", `${fmt(r.scanSpeedArcsecPerSec, 2)}″/s (${fmt(r.scanStepArcsec, 2)}″ per dump)`],
    ];
    if (r.overlapArcsec) {
      rows.push(["Area covered by all 4 beams", `${fmt(r.overlapArcsec[0], 0)}″ × ${fmt(r.overlapArcsec[1], 0)}″`]);
    }
    rows.push(
      ["Number of rows", String(r.rows)],
      ["Approach / row transition / OFF transition", `${r.tappSec} s / ${r.ttranSec} s / ${r.ttranOffSec} s`],
      ["Overhead per row", `${fmt(r.overheadSec, 2)} s`],
      ["OFF integration per row", `${r.offSec} s`],
      ["ON time (total)", `${fmt(r.onTotalMin, 1)} min`],
      ["Observing time per map", `${fmt(r.obsTotalMin, 1)} min (${fmt(r.obsTotalMin / 60, 3)} h)`],
      ["ON / observing time", fmt(r.onFraction, 3)],
      ["Integration per grid cell (ON / OFF)", `${fmt(r.cellOnSec, 2)} s / ${fmt(r.cellOffSec, 2)} s`],
      ["Tsys (corrected)", `${fmt(r.tsysObsK, 1)} K`],
      ["Noise per grid cell per map, dTa*", `${fmt(r.noisePerCellK, 4)} K`],
    );
    return { rows, warnings: r.warnings };
  },
  (e) => e instanceof OtfInputError,
);
