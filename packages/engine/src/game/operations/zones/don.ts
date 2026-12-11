import { GameState, PlayerId, SignalCause, CardSnapshot, CardInstanceId, DonInstance, Zone, CardInstance, FrameOf } from "../../../types";
import { moveCard, getZoneArray, attachDon, detachDon, pushOperationFrame } from "../../mechanics";
import { emit } from "../../emitter";
import { EngineError, InvalidActionError } from "../../../errors";
import { getCardInstance } from "../../mechanics";
import { captureSnapshot } from "../../snapshot";
import { DON_DECK_SIZE } from "../../constants";

export function pushDonAdd(state: GameState, playerId: PlayerId, count: number, rested: boolean, cause: SignalCause, bind?: string): GameState {
    return pushOperationFrame(state, { type: "DON_ADD", playerId, count, rested, cause, bind });
}

export const donAdd = (state: GameState, frame: FrameOf<"DON_ADD">) => {
    const count = frame.remaining ?? frame.count;
    if (count < 0 || frame.count < 0) throw new EngineError(`Cannot request to add a negative amount of don`);
    if (!Number.isInteger(count) || !Number.isInteger(frame.count)) throw new EngineError(`Cannot add a non-integer number of don`);
    const donDeck = getZoneArray(state, frame.playerId, "DON_DECK");
    const requested = donDeck.slice(0, frame.count).map(id => captureSnapshot(state, id));
    const applied = count <= frame.count ? requested.slice(0, count) : donDeck.slice(0, count).map(id => captureSnapshot(state, id));
    if (applied.length === 0) return { state, result: { requested, applied } };
    for (const don of applied) {
        state = moveCard(state, don.instanceId, frame.rested ? "DON_RESTED" : "DON_ACTIVE", "TOP");
    }
    state = emit(state, { type: "DON_ADDED", subjects: applied, rested: frame.rested, controller: frame.playerId, cause: frame.cause });
    return { state, result: { requested, applied } };
}

export function pushDonRest(state: GameState, playerId: PlayerId, count: number, cause: SignalCause, bind?: string): GameState {
    return pushOperationFrame(state, {type: "DON_REST", playerId, count, cause, bind});
}

export const donRest = (state: GameState, frame: FrameOf<"DON_REST">) => {
    const count = frame.remaining ?? frame.count;
    if (count < 0 || frame.count < 0) throw new EngineError(`Cannot request to rest a negative amount of don`);
    if (!Number.isInteger(count) || !Number.isInteger(frame.count)) throw new EngineError(`Cannot rest a non-integer number of don`);
    const activeDon = getZoneArray(state, frame.playerId, "DON_ACTIVE");
    if (count > activeDon.length || frame.count > activeDon.length) {
        throw new EngineError(`More DON requested to be rested than player ${frame.playerId} has active (count: ${frame.count}, remaining: ${frame.remaining ?? frame.count})`);
    }
    const requested = activeDon.slice(0, frame.count).map(id => captureSnapshot(state, id));
    const applied = count <= frame.count ? requested.slice(0, count) : activeDon.slice(0, count).map(id => captureSnapshot(state, id));
    if (applied.length === 0) return { state, result: {requested, applied }};
    for (const don of applied) {
        state = moveCard(state, don.instanceId, "DON_RESTED", "TOP");
    }
    state = emit(state, { type: "DON_RESTED", subjects: applied, controller: frame.playerId, cause: frame.cause });
    return { state, result: {requested, applied }};
}

export function pushDonSetActive(state: GameState, playerId: PlayerId, count: number, cause: SignalCause, bind?: string): GameState {
    return pushOperationFrame(state, { type: "DON_SET_ACTIVE", playerId, count, cause, bind });
}
export const donSetActive = (state: GameState, frame: FrameOf<"DON_SET_ACTIVE">) => {
    const count = frame.remaining ?? frame.count;
    if (count < 0 || frame.count < 0) throw new EngineError(`Cannot request to rest a negative amount of don`);
    if (!Number.isInteger(count) || !Number.isInteger(frame.count)) throw new EngineError(`Cannot rest a non-integer number of don`);
    const restedDon = getZoneArray(state, frame.playerId, "DON_RESTED");
    if (count > restedDon.length || frame.count > restedDon.length) {
        throw new EngineError(`More DON requested to be set active than player ${frame.playerId} has rested (count: ${frame.count}, remaining: ${frame.remaining ?? frame.count})`);
    }
    const requested = restedDon.slice(0, frame.count).map(id => captureSnapshot(state, id));
    const applied = count <= frame.count ? requested.slice(0, count) : restedDon.slice(0, count).map(id => captureSnapshot(state, id));
    if (applied.length === 0) return { state, result: {requested, applied }};
    for (const don of applied) {
        state = moveCard(state, don.instanceId, "DON_ACTIVE", "TOP");
    }
    state = emit(state, { type: "DON_SET_ACTIVE", subjects: applied, controller: frame.playerId, cause: frame.cause });
    return { state, result: {requested, applied }};
}

export function pushDonReturn(state: GameState, playerId: PlayerId, donIds: CardInstanceId[], cause: SignalCause, bind?: string): GameState {
    return pushOperationFrame(state, { type: "DON_RETURN", playerId, donIds, cause, bind });
}

export const donReturn = (state: GameState, frame: FrameOf<"DON_RETURN">) => {
    const donIds = frame.remaining ?? frame.donIds;
    const requested = frame.donIds.map(donId => snapshotDonReturnable(state, frame, donId));
    const applied = donIds.map(donId => snapshotDonReturnable(state, frame, donId));
    for (const don of applied) {
        if (don.attachedTo !== null) {
            state = detachDon(state, don.instanceId, "DON_DECK");
        }
        else {
            state = moveCard(state, don.instanceId, "DON_DECK", "TOP");
        }
    }
    if (applied.length === 0) return { state, result: { requested, applied } };
    state = emit(state, { type: "DON_RETURNED", subjects: applied, controller: frame.playerId, cause: frame.cause});
    return { state, result: { requested, applied } };
}

function snapshotDonReturnable(state: GameState, frame: FrameOf<"DON_RETURN">, donId: CardInstanceId): CardSnapshot {
    const snapshot = captureSnapshot(state, donId);
    if (snapshot.class !== "DON") throw new EngineError(`Cannot return non-DON instance ${donId} to DON deck`);
    if (snapshot.zoneAtCapture === "DON_DECK") throw new EngineError(`${donId} is located in the DON deck and cannot be returned`);
    if (snapshot.controller !== frame.playerId) throw new EngineError(`${frame.playerId} requested the DON of ${snapshot.controller} to be returned`);
    return snapshot;
}

/**
 * Attaches one or more DON to a target. It is the responsibility of the caller to check that the DON being attached are valid.
 * @param state - Game state
 * @param playerId - Player performing DON attachment
 * @param destinationId - The target to attach one or more DON to
 * @param donIds - One or more DON to be attached to the target
 * @param signalCause - The cause for DON attachment
 * @return Game state with the specified DON attached to the target
 */
export function donAttach(state: GameState, playerId: PlayerId, donIds: CardInstanceId[], destinationId: CardInstanceId, fromDonZone: Zone, signalCause: SignalCause): GameState {
    for (const donId of donIds) {
        const don = getCardInstance(state, donId);
        if (don.class !== "DON") throw new InvalidActionError(`Cannot attach non-DON instance ${donId} as a DON`);
        if (fromDonZone !== "DON_ACTIVE" && fromDonZone !== "DON_RESTED") throw new InvalidActionError(`Invalid fromDonZone ${fromDonZone} for attaching DON ${donId}, expected DON_ACTIVE or DON_RESTED`);
        if (fromDonZone === "DON_ACTIVE" && don.currentZone !== "DON_ACTIVE") throw new InvalidActionError(`Attempting to attach DON ${donId} from ${don.currentZone}, expected DON_ACTIVE`);
        if (fromDonZone === "DON_RESTED" && don.currentZone !== "DON_RESTED") throw new InvalidActionError(`Attempting to attach DON ${donId} from ${don.currentZone}, expected DON_RESTED`);

        const targetCard = getCardInstance(state, destinationId);
        if (targetCard.class !== "LEADER" && targetCard.class !== "CHARACTER") throw new InvalidActionError(`Cannot attach DON to instance ${destinationId} of class ${targetCard.class}, expected LEADER or CHARACTER`);
        if (don.controller !== targetCard.controller) throw new InvalidActionError(`${donId} cannot be attached to ${destinationId} as they are controlled by different players`);
        state = attachDon(state, donId, destinationId);
    }
    return emit(state, { type: "DON_ATTACHED", instanceIds: donIds, destinationId: destinationId, controller: playerId, cause: signalCause })
}

/**
 * Detaches one or more DON from a target.
 * @param state - Game state
 * @param playerId - Player performing DON detachment
 * @param originId - The card to detach the DON from
 * @param donIds - One or more DON to be detached
 * @param signalCause - The cause for DON detachment
 * @return Game state with the specified DON detached from the target
 */
export function donDetach(state: GameState, playerId: PlayerId, originId: CardInstanceId, donIds: CardInstanceId[], signalCause: SignalCause): GameState {
    const originCard = getCardInstance(state, originId);
    if (!(originCard.class === "LEADER" || originCard.class === "CHARACTER")) throw new InvalidActionError(`Attempting to detach DON from invalid DON attachment origin ${originId}`); 
    for (const donId of donIds) {
        if (!(originCard.attachedDon.includes(donId))) throw new InvalidActionError(`DON ${donId} is not attached to the origin card ${originId}`)
        state = detachDon(state, donId, "DON_RESTED");
    }
    return emit(state, { type: "DON_DETACHED", instanceIds: donIds, originId: originId, controller: playerId, cause: signalCause })
}

// Consider status effects that cause DON to not be refreshed
export function donRefresh(state: GameState, playerId: PlayerId): GameState {
    const attachedDonInstances = getAllAttachedDonInstances(state, playerId);
    const seen = new Set<CardInstanceId>();
    for (const donInstance of attachedDonInstances) {
        if (donInstance.attachedTo && !seen.has(donInstance.attachedTo)) {
            seen.add(donInstance.attachedTo);
            const originCard = getCardInstance(state, donInstance.attachedTo);
            if (originCard.class !== "LEADER" && originCard.class !== "CHARACTER") throw new InvalidActionError(`Invalid DON attachment origin ${donInstance.attachedTo} for attached DON ${donInstance.instanceId}`);
            if (playerId !== originCard.controller) throw new InvalidActionError(`Cannot refresh attached DON ${donInstance.instanceId} for player ${playerId} as it is attached to a card controlled by a different player`);
            state = donDetach(state, originCard.controller, originCard.instanceId, originCard.attachedDon, { kind: "RULE" });
        }
    }
    const donToRefresh = getZoneArray(state, playerId, "DON_RESTED");
    if (donToRefresh.length === 0) return state;
    let refreshedDon = [];
    for (const donId of donToRefresh) {
        // STATUS EFFECT: if don is frozen, do not refresh it
        state = moveCard(state, donId, "DON_ACTIVE", "TOP");
        refreshedDon.push(donId);
    }
    return emit(state, { type: "DON_SET_ACTIVE", subjects: [], controller: playerId, cause: { kind: "RULE" } });
    
}

function getAllAttachedDonInstances(state: GameState, playerId: PlayerId): DonInstance[] {
    return (Object.values(state.instances) as CardInstance[]).filter((instance): instance is DonInstance => instance.class === "DON" && instance.controller === playerId && instance.attachedTo !== null);
}