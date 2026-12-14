/**
 * 単独のページに共通の、DOM を扱う部分。
 *
 * 安全のため、利用者の入力やデータを HTML として解釈させない（innerHTML を使わず textContent を使う）。
 */
import type { AtmosphereTable } from "../core/atmosphere.ts";
import type { ReceiverTable } from "../core/receivers.ts";
import { FormError, type FormValues } from "./form.ts";

export async function loadTables(): Promise<{ atmosphere: AtmosphereTable; receivers: ReceiverTable }> {
  const get = async <T>(path: string): Promise<T> => {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return (await res.json()) as T;
  };
  const [atmosphere, receivers] = await Promise.all([
    get<AtmosphereTable>("data/atmosphere.json"),
    get<ReceiverTable>("data/receivers.json"),
  ]);
  return { atmosphere, receivers };
}

export function readValues(form: HTMLFormElement): FormValues {
  const values: FormValues = {};
  for (const [key, value] of new FormData(form)) {
    if (typeof value === "string") values[key] = value;
  }
  return values;
}

/** URL の問い合わせの部分から、フォームに値を入れる（共有された URL を開いたとき） */
export function fillFromUrl(form: HTMLFormElement): boolean {
  const params = new URLSearchParams(location.search);
  let filled = false;
  for (const [key, value] of params) {
    const field = form.elements.namedItem(key);
    if (field instanceof RadioNodeList) {
      field.value = value;
      filled = true;
    } else if (
      field instanceof HTMLInputElement ||
      field instanceof HTMLSelectElement ||
      field instanceof HTMLTextAreaElement
    ) {
      field.value = value;
      filled = true;
    }
  }
  return filled;
}

/** フォームの値を URL に残す（ページを読み直さない） */
export function saveToUrl(values: FormValues): void {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== "") params.set(key, value);
  }
  history.replaceState(null, "", `?${params.toString()}`);
}

export type Row = [label: string, value: string];

/** 結果の表を描く */
export function renderRows(target: HTMLElement, rows: Row[]): void {
  const table = document.createElement("table");
  for (const [label, value] of rows) {
    const tr = table.insertRow();
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = label;
    tr.append(th);
    tr.insertCell().textContent = value;
  }
  target.replaceChildren(table);
}

/** メッセージを出す。kind：error、warning、note */
export function renderMessages(target: HTMLElement, kind: "error" | "warning" | "note", messages: string[]): void {
  target.replaceChildren(
    ...messages.map((m) => {
      const p = document.createElement("p");
      p.className = kind;
      p.textContent = m;
      return p;
    }),
  );
}

/** フォームの送信で計算する。誤りは画面に出す */
export function wire(
  form: HTMLFormElement,
  messages: HTMLElement,
  results: HTMLElement,
  compute: (values: FormValues) => { rows: Row[]; warnings: string[] },
  isInputError: (e: unknown) => boolean,
): void {
  const run = () => {
    const values = readValues(form);
    saveToUrl(values);
    try {
      const { rows, warnings } = compute(values);
      renderRows(results, rows);
      renderMessages(messages, "warning", warnings.map((w) => `Warning: ${w}`));
    } catch (e) {
      results.replaceChildren();
      if (e instanceof FormError || e instanceof RangeError || isInputError(e)) {
        renderMessages(messages, "error", [`Error: ${(e as Error).message}`]);
      } else {
        renderMessages(messages, "error", ["Error: unexpected failure. Please report it."]);
        throw e;
      }
    }
  };
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    run();
  });
  if (fillFromUrl(form)) run();
}

export const fmt = (x: number, digits: number) => x.toFixed(digits);
