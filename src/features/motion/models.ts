import * as THREE from "three";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import type { Chain } from "./scene";

/**
 * Optional display models for a connected robot: meshes (binary or ASCII STL)
 * served next to the UI at `models/<robot name>/manifest.json`. Each part is
 * drawn in the robot base frame, or in the joint frame of `axis` (at q = 0),
 * so it moves with that joint. Coordinates are in the manifest's units (mm).
 * The meshes are for display only: picking still selects the joint they move
 * with, but the engine's collision model is unchanged.
 */
export interface ModelPart {
  file: string;
  /** Axis id whose joint frame carries the part; absent = robot base. */
  axis?: string;
  /** CSS colour, e.g. "#2e2e33". */
  color?: string;
  /** 0..1; below 1 the part is drawn translucent. */
  opacity?: number;
  metalness?: number;
  roughness?: number;
}

export interface ModelManifest {
  schema: 1;
  robot?: string;
  units?: "mm" | "m";
  parts: ModelPart[];
}

/** URL of a robot's model folder (relative to where the UI is served). */
export function modelDir(robot: string): string {
  return `${import.meta.env.BASE_URL}models/${encodeURIComponent(robot)}/`;
}

/** Validate a parsed manifest; null when it is not one (e.g. the SPA's index.html). */
export function parseManifest(raw: unknown): ModelManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Partial<ModelManifest>;
  if (m.schema !== 1 || !Array.isArray(m.parts)) return null;
  if (m.units !== undefined && m.units !== "mm" && m.units !== "m") return null;
  const parts = m.parts.filter(
    (p): p is ModelPart =>
      !!p &&
      typeof p.file === "string" &&
      p.file.length > 0 &&
      !p.file.includes("..") &&
      !/^[a-z]+:|^\//i.test(p.file) &&
      (p.axis === undefined || typeof p.axis === "string"),
  );
  return parts.length ? { schema: 1, robot: m.robot, units: m.units ?? "mm", parts } : null;
}

/** Fetch a robot's manifest; null when it has none. */
export async function loadManifest(robot: string, signal?: AbortSignal): Promise<ModelManifest | null> {
  try {
    const res = await fetch(`${modelDir(robot)}manifest.json`, { signal });
    if (!res.ok) return null;
    return parseManifest(await res.json());
  } catch {
    return null; // missing, not JSON (SPA fallback page) or aborted
  }
}

/**
 * Load every part of `manifest` and attach it to `chain` (base parts to the
 * root, others to their joint). Parts naming an unknown axis or failing to
 * load are skipped. Returns the attached objects (empty when none loaded).
 */
export async function attachModels(
  chain: Chain,
  manifest: ModelManifest,
  dir: string,
  signal?: AbortSignal,
): Promise<THREE.Object3D[]> {
  const loader = new STLLoader();
  const unit = (manifest.units === "m" ? 1000 : 1) * chain.scale;
  const loaded = await Promise.all(
    manifest.parts.map(async (p) => {
      const parent = p.axis === undefined ? chain.root : chain.joints.get(p.axis)?.joint;
      if (!parent) return null;
      try {
        const res = await fetch(dir + p.file, { signal });
        if (!res.ok) return null;
        const geom = loader.parse(await res.arrayBuffer());
        return { p, parent, geom };
      } catch {
        return null;
      }
    }),
  );
  const out: THREE.Object3D[] = [];
  if (signal?.aborted) {
    loaded.forEach((l) => l?.geom.dispose());
    return out;
  }
  for (const l of loaded) {
    if (!l) continue;
    const { p, parent, geom } = l;
    const opacity = typeof p.opacity === "number" ? Math.min(1, Math.max(0, p.opacity)) : 1;
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(p.color ?? "#b0b4ba"),
      metalness: p.metalness ?? 0.1,
      roughness: p.roughness ?? 0.6,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity >= 1,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = `model:${p.file}`;
    mesh.scale.setScalar(unit);
    if (p.axis !== undefined) mesh.userData.axisId = p.axis;
    // Translucent parts (envelopes) are drawn last and do not block picking.
    if (opacity < 1) {
      mesh.renderOrder = 1;
      mesh.raycast = () => {};
    }
    parent.add(mesh);
    out.push(mesh);
  }
  return out;
}
