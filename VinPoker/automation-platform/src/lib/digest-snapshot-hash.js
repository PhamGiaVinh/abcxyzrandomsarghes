import { sha256 } from "./stable-json.js";
import { digestSnapshotVector } from "./digest-snapshot-vector.js";

export function digestCanonicalSnapshotContentV2(payload) {
  return sha256(digestSnapshotVector(payload));
}
