import assert from "node:assert/strict";
import { test } from "node:test";
import { generateScript, type ScriptOptions } from "./obsscript.ts";
import { ObsTableError, errorLine, readObsTables } from "./obstable.ts";
import { loadNobsCase } from "./test-helpers.ts";

/** テストケースを作ったときの値（cases の README） */
const OPTIONS: ScriptOptions = { obsUser: "nobs", group: "nobs", generatedAt: "2000-01-01 00:00:00.000000", version: "2.230904_public" };

test("psw-h40：4つのファイルが nobs の出力とバイト単位で一致する", () => {
  const c = loadNobsCase("psw-h40");
  const s = generateScript(readObsTables(c.input, "psw1.nobserve"), OPTIONS);
  assert.equal(s.name, "psw1");
  for (const ext of ["start", "tune", "dat", "obpt"] as const) {
    assert.equal(s[ext], c.expected[`psw1.${ext}`], ext);
  }
});

test("SEND MLPPS の引数は呼ぶ側が与える", () => {
  const c = loadNobsCase("psw-h40");
  const s = generateScript(readObsTables(c.input, "psw1.nobserve"), { ...OPTIONS, loSwitch: { H40: "switch-h40" } });
  assert.match(s.start, /^SEND MLPPS 'switch-h40'$/m);
  assert.doesNotMatch(s.start, /LO_SWITCH/);
});

test("OBSERVER は常に OBS_USER と同じ値、GROUP は別に与える（聞き取り 2026-12-15）", () => {
  const c = loadNobsCase("psw-h40");
  const s = generateScript(readObsTables(c.input, "psw1.nobserve"), { ...OPTIONS, obsUser: "proj-a", group: "grp-b" });
  assert.match(s.start, /^% OBSERVER=proj-a$/m);
  assert.match(s.start, /^% GROUP=grp-b$/m);
  assert.match(s.start, /^SET SAM45 OBS_USER 'proj-a'$/m);
  assert.match(s.start, /^SET SAM45 GROUP 'grp-b'$/m);
  assert.match(s.start, /^SET MRG GROUP 'grp-b'$/m);
});

test("error-psw-forest-2beam：2ビームの装置の表を SP に使うと止まる（nobs の文言と同じ）", () => {
  const c = loadNobsCase("error-psw-forest-2beam");
  const first = c.expected["error.txt"]!.split("\n")[0];
  assert.throws(
    () => generateScript(readObsTables(c.input, "sfj2.nobserve"), OPTIONS),
    (e) => e instanceof ObsTableError && errorLine(e) === first,
  );
});

/** psw-h40 の入力の装置の表を書き換えて、ほかの受信機で作る */
function withDevice(patch: Record<string, string>) {
  const c = loadNobsCase("psw-h40");
  let dev = c.input["h4_u_8.ndevice"]!;
  const all: Record<string, string> = { ...patch };
  // RSFREQ01 を Array 1〜4、RSFREQ05 を Array 5〜8 に広げる
  for (let a = 2; a <= 8; a++) {
    const from = a <= 4 ? "RSFREQ01" : "RSFREQ05";
    if (patch[from] !== undefined) all[`RSFREQ0${a}`] = patch[from]!;
  }
  for (const [k, v] of Object.entries(all)) dev = dev.replace(new RegExp(`^${k}=.*$`, "m"), `${k}=${v}`);
  return generateScript(readObsTables({ ...c.input, "h4_u_8.ndevice": dev }, "psw1.nobserve"), OPTIONS);
}

test("T70：LO の切り替えがなく、SYNTHE の追尾の行がなく、INTERRUPT の末尾に空白が残る", () => {
  const s = withDevice({ FE01: "T70H", TRFREQ01: "86", IFFREQ01: "6", RSFREQ01: "86.1", RSFREQ05: "85.9" });
  assert.doesNotMatch(s.start, /MLPPS/);
  assert.match(s.start, /^GROUP GRPTRK ANT RXT SAM45 SYNTHE_C$/m);
  assert.match(s.start, /^% OBS_FREQ3=8\.6E10$/m);
  assert.match(s.start, /^SET ANT POINTING 'T70H'$/m);
  assert.match(s.start, /^EXECUTE MMC CMD\(AON\)$/m);
  assert.match(s.start, /^INTERRUPT ANT $/m);
  assert.doesNotMatch(s.start, /TYPE\(ON\)\nEXECUTE ANT/);
  assert.equal(s.dat.split("\n")[0], "01,T70H  ,USB,9100.000");
});

test("Z45：SYNTHE_K、Z45 用の LO の切り替え、POINTING は Z45", () => {
  const s = withDevice({ FE01: "Z45H", TRFREQ01: "43", IFFREQ01: "6", IF01: "LSB-L" });
  assert.match(s.start, /^# Change LO Switch for Z45 #$/m);
  assert.match(s.start, /^SET ANT POINTING 'Z45'$/m);
  assert.match(s.start, /^SET SYNTHE_K FREQ_IF1 -6\.0E9$/m);
  assert.match(s.start, /^SET SYNTHE_K SIDBD_TYP 'LSB'$/m);
  assert.match(s.start, /^SET SAM45 FQDAT_CH \(1,4096,/m);
});

test("H22：SYNTHE_L、RX_NAME の別名", () => {
  const s = withDevice({ FE01: "H22R", TRFREQ01: "22.2", IFFREQ01: "6", RSFREQ01: "22.235", RSFREQ05: "22.235" });
  assert.match(s.start, /^% FE12=H20ch1$/m);
  assert.match(s.start, /^SET SYNTHE_L RX_NAME 'H22'$/m);
  assert.match(s.start, /^SET RXT RX_NAME 'H22,,,,,,,'$/m);
  assert.doesNotMatch(s.start, /MLPPS/);
  assert.equal(s.dat.split("\n")[0], "01,H20ch1,USB,9035.000");
});
