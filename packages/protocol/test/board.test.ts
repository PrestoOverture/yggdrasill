import { expect, test } from "bun:test";
import { placeBoardSamples, sampleSchema } from "../src/index.js";

function sample(id: string) {
  return { id, text: id, layer: "intent" } as const;
}

test("sample places follow array order on legacy boards and support empty features", () => {
  const samples = [sample("z"), sample("a")];
  expect(placeBoardSamples(samples)).toEqual([
    { ...samples[0], place: 0 },
    { ...samples[1], place: 1 },
  ]);
  expect(placeBoardSamples([])).toEqual([]);
});

test("sample places keep gaps and assign missing and duplicate places after the highest place", () => {
  const samples = Object.freeze([
    Object.freeze(sample("missing")),
    Object.freeze({ ...sample("first"), place: 3 }),
    Object.freeze({ ...sample("duplicate"), place: 3 }),
    Object.freeze({ ...sample("highest"), place: 9 }),
    Object.freeze({ ...sample("lowest"), place: 0 }),
  ]);
  const positioned = placeBoardSamples(samples);
  expect(positioned).toEqual(samples.map((entry, index) => ({ ...entry, place: [10, 3, 11, 9, 0][index] })));
  expect(placeBoardSamples(samples)).toEqual(positioned);
  expect(placeBoardSamples(positioned)).toEqual(positioned);
  expect(samples.map(entry => entry.place)).toEqual([undefined, 3, 3, 9, 0]);
});

test("malformed stored sample places are read as unplaced", () => {
  const places = [-1, 0.5, "2", null, 4];
  const samples = places.map((place, index) => sampleSchema.parse({ ...sample(String(index)), place }));
  expect(placeBoardSamples(samples).map(entry => entry.place)).toEqual([5, 6, 7, 8, 4]);
});

test("sample place allocation refuses to write an unsafe integer", () => {
  const highest = { ...sample("highest"), place: Number.MAX_SAFE_INTEGER };
  expect(placeBoardSamples([highest])).toEqual([highest]);
  expect(() => placeBoardSamples([highest, sample("new")])).toThrow(RangeError);
});
