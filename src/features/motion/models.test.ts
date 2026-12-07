import { describe, expect, it } from "vitest";
import { parseManifest } from "./models";

describe("parseManifest", () => {
  it("accepts a valid manifest and defaults units to mm", () => {
    const m = parseManifest({ schema: 1, parts: [{ file: "a.stl" }, { file: "b.stl", axis: "ra", opacity: 0.3 }] });
    expect(m?.units).toBe("mm");
    expect(m?.parts.map((p) => p.file)).toEqual(["a.stl", "b.stl"]);
  });

  it("rejects non-manifests (e.g. the SPA fallback page parsed as something else)", () => {
    expect(parseManifest(null)).toBeNull();
    expect(parseManifest("<html>")).toBeNull();
    expect(parseManifest({ schema: 2, parts: [{ file: "a.stl" }] })).toBeNull();
    expect(parseManifest({ schema: 1, units: "in", parts: [{ file: "a.stl" }] })).toBeNull();
    expect(parseManifest({ schema: 1, parts: [] })).toBeNull();
  });

  it("drops parts that point outside the model folder", () => {
    const m = parseManifest({
      schema: 1,
      parts: [{ file: "../x.stl" }, { file: "/etc/x.stl" }, { file: "https://evil/x.stl" }, { file: "ok.stl" }, { axis: "ra" }],
    });
    expect(m?.parts.map((p) => p.file)).toEqual(["ok.stl"]);
  });
});
