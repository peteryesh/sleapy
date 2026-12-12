import { EngineError } from "../../errors";
import { CardClass, CardInstanceId, CardSnapshot, GameState, PlayerId, Side, Zone } from "../../types";
import { captureSnapshot } from "../snapshot";

export type TargetRule = {
    classes: CardClass[];                  // what the operation can act on
    zones: (Zone | null)[];                // where it may come from; null = attached
};

export function captureTarget(state: GameState, id: CardInstanceId, rule: TargetRule): CardSnapshot {
    const snapshot = captureSnapshot(state, id);
    if (!rule.classes.includes(snapshot.class)) {
        throw new EngineError(`${snapshot.instanceId} with class ${snapshot.class} not included in allowed classes: ${rule.classes.join(", ")}`);
    }
    if (!rule.zones.includes(snapshot.zoneAtCapture)) {
        throw new EngineError(`${snapshot.instanceId} in zone ${snapshot.zoneAtCapture} not included in allowed zones: ${rule.zones.map(z => z ?? "attached").join(", ")}`);
    }
    return snapshot;
}

// One list: resolve, validate and snapshot each id, before any mutation.
export function captureTargets(state: GameState, ids: CardInstanceId[], rule: TargetRule): CardSnapshot[] {
    const snapshots: CardSnapshot[] = [];
    const seen = new Set<CardInstanceId>();
    for (const instanceId of ids) {
        if (seen.has(instanceId)) throw new EngineError(`Duplicate instance id found: ${instanceId}`);
        seen.add(instanceId);
        const snapshot = captureTarget(state, instanceId, rule);
        snapshots.push(snapshot);
    }
    return snapshots;
}

// A frame: validates the original request AND remaining, returns both.
export function captureFrameTargets(
    state: GameState,
    frame: { targets: CardInstanceId[]; remaining?: CardInstanceId[] },
    rule: TargetRule
): { requested: CardSnapshot[]; applied: CardSnapshot[] } {
    const requested = captureTargets(state, frame.targets, { classes: rule.classes, zones: rule.zones });
    const applied = frame.remaining ? captureTargets(state, frame.remaining, { classes: rule.classes, zones: rule.zones }) : requested;
    return { requested, applied };
}