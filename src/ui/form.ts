/**
 * フォームの値（文字列）を読み取り、中核の入力に直す。
 *
 * DOM を使わないので、Node.js のテストでも確かめられる。
 * 利用者に見せるメッセージは英語（いまのツールと同じ）。
 */
import type { PswInput } from "../core/psw.ts";
import type { OtfInput, Convolution } from "../core/otf.ts";
import { CONVOLUTION_ETA } from "../core/otf.ts";
import type { Resolution } from "../core/resolution.ts";
import type { AtmosphereTable } from "../core/atmosphere.ts";
import { findBand } from "../core/atmosphere.ts";
import type { ReceiverTable } from "../core/receivers.ts";

/** 利用者の入力の誤り。message は画面に出す */
export class FormError extends Error {
  override name = "FormError";
}

export type FormValues = Record<string, string | undefined>;

interface NumberRule {
  min?: number;
  max?: number;
  /** 下端を含まない */
  exclusiveMin?: boolean;
  integer?: boolean;
}

/** 数の欄を読む。空、数でない、範囲の外は FormError */
export function readNumber(values: FormValues, key: string, label: string, rule: NumberRule = {}): number {
  const raw = (values[key] ?? "").trim();
  if (raw === "") throw new FormError(`${label}: required.`);
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(raw)) {
    throw new FormError(`${label}: must be a number.`);
  }
  const value = Number(raw);
  if (rule.integer && !Number.isInteger(value)) throw new FormError(`${label}: must be an integer.`);
  if (rule.min !== undefined) {
    if (rule.exclusiveMin ? value <= rule.min : value < rule.min) {
      throw new FormError(`${label}: must be ${rule.exclusiveMin ? "greater than" : "at least"} ${rule.min}.`);
    }
  }
  if (rule.max !== undefined && value > rule.max) throw new FormError(`${label}: must be at most ${rule.max}.`);
  return value;
}

function readChoice<T extends string>(values: FormValues, key: string, label: string, choices: readonly T[]): T {
  const raw = values[key];
  const found = choices.find((c) => c === raw);
  if (found === undefined) throw new FormError(`${label}: choose one of ${choices.join(", ")}.`);
  return found;
}

const POSITIVE: NumberRule = { min: 0, exclusiveMin: true };

/** 天体の最も高い仰角の範囲 [度]（いまのツールのブラウザ側の確かめと同じ） */
export const ELEVATION_RANGE_DEG: [number, number] = [12, 80];

function readResolution(values: FormValues): Resolution {
  const kind = readChoice(values, "restype", "Resolution type", ["frequency", "velocity"] as const);
  return kind === "frequency"
    ? { kind, kHz: readNumber(values, "freqres", "Frequency resolution (kHz)", POSITIVE) }
    : { kind, kms: readNumber(values, "velores", "Velocity resolution (km/s)", POSITIVE) };
}

function readFrequency(values: FormValues, atmosphere: AtmosphereTable, forestOnly: [number, number] | null): number {
  const f = readNumber(values, "freq", "Frequency (GHz)", POSITIVE);
  if (findBand(atmosphere, f) === undefined) {
    const bands = atmosphere.bands.map((b) => `${b.minGHz}-${b.maxGHz}`).join(", ");
    throw new FormError(`Frequency (GHz): must be within ${bands} GHz.`);
  }
  if (forestOnly && (f < forestOnly[0] || f > forestOnly[1])) {
    throw new FormError(`Frequency (GHz): must be ${forestOnly[0]}-${forestOnly[1]} GHz for FOREST.`);
  }
  return f;
}

/** FOREST の周波数の範囲（受信機の表から） */
export function forestRange(receivers: ReceiverTable): [number, number] {
  const r = receivers.receivers.find((x) => x.id === "rx-forest")?.rfGHz;
  if (!r) throw new Error("受信機の表に FOREST の周波数の範囲がない");
  return r;
}

function readElevation(values: FormValues): number {
  const [lo, hi] = ELEVATION_RANGE_DEG;
  return readNumber(values, "maxel", `Maximum elevation (deg, ${lo}-${hi}; enter ${hi} if higher)`, { min: lo, max: hi });
}

export function readPswForm(values: FormValues, atmosphere: AtmosphereTable, receivers: ReceiverTable): PswInput {
  const mode = readChoice(values, "mode", "Receiver", ["single", "twoBeam"] as const);
  const input: PswInput = {
    mode,
    polarizations: Number(readChoice(values, "pol", "Polarization", ["1", "2"] as const)) as 1 | 2,
    tsysK: readNumber(values, "tsys", "Tsys (K)", POSITIVE),
    trmsK: readNumber(values, "trms", "Trms (K)", POSITIVE),
    onPoints: readNumber(values, "points", "Number of ON points", { min: 1, integer: true }),
    integrationSec: readNumber(values, "integ", "Integration time per scan (s)", POSITIVE),
    maxElevationDeg: readElevation(values),
    frequencyGHz: readFrequency(values, atmosphere, mode === "twoBeam" ? forestRange(receivers) : null),
    resolution: readResolution(values),
  };
  if (mode === "single") {
    input.onsPerOff = readNumber(values, "nrat", "Number of ONs per OFF", { min: 1, integer: true });
  }
  return input;
}

export function readOtfForm(values: FormValues, atmosphere: AtmosphereTable, receivers: ReceiverTable): OtfInput {
  const receiver = readChoice(values, "receiver", "Receiver", ["single", "forest"] as const);
  return {
    receiver,
    polarizations: Number(readChoice(values, "pol", "Polarization", ["1", "2"] as const)) as 1 | 2,
    frequencyGHz: readFrequency(values, atmosphere, receiver === "forest" ? forestRange(receivers) : null),
    maxElevationDeg: readElevation(values),
    lengthAlongArcsec: readNumber(values, "len1", "Map length along scans (arcsec)", POSITIVE),
    lengthAcrossArcsec: readNumber(values, "len2", "Map length perpendicular to scans (arcsec)", POSITIVE),
    scanSec: readNumber(values, "tscan", "Time per scan (s, 10-30)", { min: 10, max: 30 }),
    dumpSec: Number(readChoice(values, "tdump", "Dump time (s)", ["0.1", "0.04"] as const)) as 0.1 | 0.04,
    onsPerOff: readNumber(values, "nscan", "Number of ONs per OFF", { min: 1, integer: true }),
    separationArcsec: readNumber(values, "sep", "Scan separation (arcsec)", POSITIVE),
    gridArcsec: readNumber(values, "grid", "Map grid (arcsec)", POSITIVE),
    offSeparationArcmin: readNumber(values, "offsep", "OFF-point separation (arcmin)", POSITIVE),
    tsysK: readNumber(values, "tsys", "Tsys (K)", POSITIVE),
    convolution: readChoice(values, "conv", "Convolution function", Object.keys(CONVOLUTION_ETA) as Convolution[]),
    resolution: readResolution(values),
  };
}
