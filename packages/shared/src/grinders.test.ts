import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  findGrinder,
  formatSetting,
  fromMicrons,
  grindBand,
  grinderById,
  GRINDERS,
  parseSetting,
  resolveGrind,
  toMicrons,
  translateGrind,
  stepOf,
  type Grinder,
} from "./grinders";

/** Microns per smallest step, at its steepest: how close a translation can get. */
const resolution = (g: Grinder) =>
  Math.max(...g.points.slice(1).map(([s, m], i) => (m - g.points[i]![1]) / (s - g.points[i]![0]))) * stepOf(g);
/** Settings across the grinder's range: both ends and a few between, on its own steps. */
function samples(g: Grinder) {
  const step = stepOf(g);
  const between = [0.25, 0.5, 0.75].map((f) => Number((Math.round((g.min + (g.max - g.min) * f) / step) * step).toFixed(2)));
  return [g.min, ...between, g.max];
}

describe("the grinder list", () => {
  test("every grinder is complete and sourced", () => {
    assert.ok(GRINDERS.length >= 10);
    const ids = new Set<string>();
    for (const g of GRINDERS) {
      assert.ok(!ids.has(g.id), `${g.id} is listed twice`);
      ids.add(g.id);
      assert.ok(g.min < g.max, `${g.name}: range`);
      assert.ok(g.points.length >= 2, `${g.name}: points`);
      g.points.forEach(([s, m], i) => {
        assert.ok(m >= 0 && m < 2000, `${g.name}: size at ${s}`);
        if (i > 0) assert.ok(s > g.points[i - 1]![0] && m > g.points[i - 1]![1], `${g.name}: points finest first`);
      });
      assert.match(g.source.url, /^https:\/\//, `${g.name}: source`);
      assert.equal(grinderById(g.id), g);
    }
  });

  test("names and aliases find their grinder, and nothing else does", () => {
    for (const g of GRINDERS) {
      assert.equal(findGrinder(g.name)?.id, g.id, g.name);
      assert.equal(findGrinder(g.name.toUpperCase())?.id, g.id, `${g.name} in capitals`);
      for (const alias of g.aliases) assert.equal(findGrinder(alias)?.id, g.id, `${g.name} as "${alias}"`);
    }
    assert.equal(findGrinder("My grandmother's mill"), undefined);
    assert.equal(findGrinder(""), undefined);
    assert.equal(findGrinder(null), undefined);
  });
});

describe("settings", () => {
  test("read back what they write, across each grinder's range", () => {
    for (const g of GRINDERS) {
      for (const value of samples(g)) assert.equal(parseSetting(g, formatSetting(g, value)), value, `${g.name} at ${value}`);
    }
  });

  test("outside the range, or between steps, aren't settings", () => {
    for (const g of GRINDERS) {
      assert.equal(parseSetting(g, formatSetting(g, g.max + stepOf(g))), null, `${g.name} past its coarsest`);
      assert.equal(parseSetting(g, "medium-fine"), null, `${g.name} in words`);
    }
  });

  test("going to microns and back lands on the same setting", () => {
    for (const g of GRINDERS) {
      for (const value of samples(g)) assert.deepEqual(fromMicrons(g, toMicrons(g, value)), { value, outOfRange: null }, `${g.name} at ${value}`);
    }
  });

  test("past either end, it's as far as the grinder goes", () => {
    for (const g of GRINDERS) {
      assert.deepEqual(fromMicrons(g, toMicrons(g, g.max) + 10 * resolution(g)), { value: g.max, outOfRange: "coarser" }, g.name);
      if (toMicrons(g, g.min) > 2 * resolution(g)) {
        assert.deepEqual(fromMicrons(g, toMicrons(g, g.min) - 2 * resolution(g)), { value: g.min, outOfRange: "finer" }, g.name);
      }
    }
  });

  test("coarser settings are always bigger", () => {
    for (const g of GRINDERS) {
      const sizes = samples(g).map((v) => toMicrons(g, v));
      assert.deepEqual([...sizes].sort((a, b) => a - b), sizes, g.name);
    }
  });
});

describe("rotation grinders", () => {
  const rotation = GRINDERS.filter((g) => g.scale.kind === "rotation");

  test("write rotation.number.click and count clicks", () => {
    assert.ok(rotation.length > 0);
    for (const g of rotation) {
      if (g.scale.kind !== "rotation") continue;
      const { numbersPerRotation, clicksPerNumber } = g.scale;
      const value = (1 * numbersPerRotation + 2) * clicksPerNumber + 1;
      if (value > g.max) continue;
      assert.equal(formatSetting(g, value), "1.2.1", g.name);
      assert.equal(parseSetting(g, "1.2.1"), value, g.name);
      assert.equal(parseSetting(g, "1.2"), value - 1, `${g.name} without clicks`);
      assert.equal(parseSetting(g, `1.${numbersPerRotation}.0`), null, `${g.name}: no such number`);
    }
  });
});

describe("recipes' grinds", () => {
  test("free text is understood when it's a grinder we know", () => {
    const g = GRINDERS.find((x) => x.scale.kind === "clicks")!;
    const value = samples(g)[2]!;
    assert.deepEqual(resolveGrind(g.name.toLowerCase(), `${value} clicks`), { grinder: g, value });
    assert.equal(resolveGrind("Some other grinder", "24"), null);
    assert.equal(resolveGrind(g.name, "medium-fine"), null);
  });

  test("translate between grinders through microns", () => {
    for (const from of GRINDERS) {
      for (const to of GRINDERS) {
        const microns = toMicrons(from, samples(from)[2]!);
        const { value, setting, outOfRange } = translateGrind(microns, to);
        assert.equal(setting, formatSetting(to, value));
        if (!outOfRange) assert.ok(Math.abs(toMicrons(to, value) - microns) <= resolution(to), `${from.name} → ${to.name}`);
      }
    }
  });

  test("sizes are put into words", () => {
    assert.equal(grindBand(150), "Extra fine");
    assert.equal(grindBand(250), "Fine");
    assert.equal(grindBand(400), "Fine");
    assert.equal(grindBand(401), "Medium-fine");
    assert.equal(grindBand(1100), "Coarse");
    assert.equal(grindBand(5000), "Extra coarse");
  });
});

describe("real settings, worked out by hand from the sources", () => {
  const get = (id: string) => grinderById(id)!;

  test("sizes", () => {
    // 24 of 40 clicks across 0–1090 µm.
    assert.equal(toMicrons(get("comandante-c40"), parseSetting(get("comandante-c40"), "24 clicks")!), 654);
    // Baratza's V60 setting, 15 of 40 across 250–1200 µm.
    assert.equal(toMicrons(get("baratza-encore"), parseSetting(get("baratza-encore"), "15")!), 606);
    // 2.2.0 is 88 clicks of 200 across 0–915 µm.
    assert.equal(parseSetting(get("1zpresso-jx-pro"), "2.2.0"), 88);
    assert.equal(toMicrons(get("1zpresso-jx-pro"), 88), 403);
    // 1.22 is 82 clicks of 160 across 0–1350 µm.
    assert.equal(parseSetting(get("kingrinder-k6"), "1.22"), 82);
    assert.equal(toMicrons(get("kingrinder-k6"), 82), 692);
    // 2.2 is the 8th mark (6 + 2); 5 marks past 1 across 275–1160 µm over 30 marks.
    assert.equal(parseSetting(get("fellow-ode-gen-2"), "2.2"), 8);
    assert.equal(toMicrons(get("fellow-ode-gen-2"), 8), 423);
    assert.equal(formatSetting(get("fellow-ode-gen-2"), 9), "3");
  });

  test("a Comandante recipe on other grinders", () => {
    // 654 µm: (654 − 250) / 23.75 ≈ 17 on an Encore; 654 / 915 × 200 ≈ 143 clicks (3.5.3) on a JX-Pro.
    assert.equal(translateGrind(654, get("baratza-encore")).setting, "17");
    assert.equal(translateGrind(654, get("1zpresso-jx-pro")).setting, "3.5.3");
    assert.equal(grindBand(654), "Medium");
  });

  test("Baratza's Encore ESP isn't the Encore", () => {
    assert.equal(findGrinder("Baratza Encore ESP"), undefined);
    assert.equal(findGrinder("my baratza encore")?.id, "baratza-encore");
  });
});

describe("settings that aren't one", () => {
  test("text after the number, or a range, isn't read as a setting", () => {
    const comandante = grinderById("comandante-c40")!;
    const encore = grinderById("baratza-encore")!;
    for (const text of ["2 turns", "24-26", "14 (medium)", "24 clicks, then 22"]) {
      assert.equal(parseSetting(comandante, text), null, text);
      assert.equal(parseSetting(encore, text), null, text);
    }
    assert.equal(parseSetting(comandante, "24 Clicks"), 24);
    assert.equal(parseSetting(comandante, " 24 "), 24);
    assert.equal(resolveGrind("Comandante C40", "2 turns"), null);
  });
});
