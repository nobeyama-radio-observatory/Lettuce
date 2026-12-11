import { estimatePsw } from "../core/psw.ts";
import { readPswForm } from "./form.ts";
import { fmt, loadTables, wire } from "./page.ts";

const { atmosphere, receivers } = await loadTables();
const form = document.querySelector<HTMLFormElement>("#psw-form")!;
const messages = document.querySelector<HTMLElement>("#messages")!;
const results = document.querySelector<HTMLElement>("#results")!;

// 2ビームでは OFF あたりの ON の数を使わない
const nrat = form.elements.namedItem("nrat") as HTMLInputElement;
const syncMode = () => {
  const twoBeam = (form.elements.namedItem("mode") as RadioNodeList).value === "twoBeam";
  nrat.disabled = twoBeam;
};
form.addEventListener("change", syncMode);

wire(
  form,
  messages,
  results,
  (values) => {
    const input = readPswForm(values, atmosphere, receivers);
    const r = estimatePsw(atmosphere, input);
    return {
      rows: [
        ["Tsys (input)", `${fmt(input.tsysK, 1)} K`],
        ["Tsys (corrected for the mean atmosphere and max. elevation)", `${fmt(r.tsysObsK, 1)} K`],
        ["Scans per ON point", String(r.scansPerPoint)],
        ["Total time", `${fmt(r.totalSec / 60, 1)} min (${fmt(r.totalSec / 3600, 3)} h)`],
        ["Total time × 1.3 (with pointing and tuning)", `${fmt((r.totalSec * 1.3) / 3600, 3)} h`],
      ],
      warnings: [],
    };
  },
  () => false,
);
syncMode();
