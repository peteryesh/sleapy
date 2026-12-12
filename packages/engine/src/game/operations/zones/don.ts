import { GameState, PlayerId, SignalCause, CardSnapshot, CardInstanceId, DonInstance, Zone, CardInstance, FrameOf } from "../../../types";
import { moveCard, getZoneArray, attachDon, detachDon, pushOperationFrame, getOpponent } from "../../mechanics";
import { emit } from "../../emitter";
import { EngineError, InvalidActionError } from "../../../errors";
import { getCardInstance } from "../../mechanics";
import { captureSnapshot } from "../../snapshot";
import { DON_DECK_SIZE } from "../../constants";
import { captureFrameTargets, captureTarget, captureTargets, TargetRule } from "../targets";

export function pushDonAdd(state: GameState, requester: PlayerId, playerId: PlayerId, count: number, rested: boolean, cause: SignalCause, bind?: string): GameState {
    return pushOperationFrame(state, { type: "DON_ADD", requester, playerId, count, rested, cause, bind });
}

export const donAdd = (state: GameState, frame: FrameOf<"DON_ADD">) => {
    const count = frame.remaining ?? frame.count;
    if (count < 0 || frame.count < 0) throw new EngineError(`Cannot request to add a negative amount of don`);
    if (!Number.isInteger(count) || !Number.isInteger(frame.count)) throw new EngineError(`Cannot add a non-integer number of don`);
    if (frame.requester !== frame.playerId && frame.cause.kind !== "EFFECT") throw new EngineError(`${frame.requester} attempted to add DON for ${frame.playerId} with a cause kind: ${frame.cause.kind}`);
    const donDeck = getZoneArray(state, frame.playerId, "DON_DECK");
    const donAddTargetRule: TargetRule = { classes: ["DON"], zones: ["DON_DECK"] };
    const requested = captureTargets(state, donDeck.slice(0, frame.count), donAddTargetRule);
    const applied = count <= frame.count ? requested.slice(0, count) : captureTargets(state, donDeck.slice(0, count), donAddTargetRule);
    if (applied.length === 0) return { state, result: { requested, applied } };
    for (const don of applied) {
        state = moveCard(state, don.instanceId, frame.rested ? "DON_RESTED" : "DON_ACTIVE", "TOP");
    }
    state = emit(state, { type: "DON_ADDED", subjects: applied, rested: frame.rested, controller: frame.playerId, cause: frame.cause });
    return { state, result: { requested, applied } };
}

export function pushDonRest(state: GameState, requester: PlayerId, playerId: PlayerId, count: number, cause: SignalCause, bind?: string): GameState {
    return pushOperationFrame(state, {type: "DON_REST", requester, playerId, count, cause, bind});
}

export const donRest = (state: GameState, frame: FrameOf<"DON_REST">) => {
    const count = frame.remaining ?? frame.count;
    if (count < 0 || frame.count < 0) throw new EngineError(`Cannot request to rest a negative amount of don`);
    if (!Number.isInteger(count) || !Number.isInteger(frame.count)) throw new EngineError(`Cannot rest a non-integer number of don`);
    if (frame.requester !== frame.playerId && frame.cause.kind !== "EFFECT") throw new EngineError(`${frame.requester} attempted to rest DON for ${frame.playerId} with a cause kind: ${frame.cause.kind}`);
    const activeDon = getZoneArray(state, frame.playerId, "DON_ACTIVE");
    if (count > activeDon.length || frame.count > activeDon.length) {
        throw new EngineError(`More DON requested to be rested than player ${frame.playerId} has active (count: ${frame.count}, remaining: ${frame.remaining ?? frame.count})`);
    }
    const restDonTargetRule: TargetRule = {classes: ["DON"], zones: ["DON_ACTIVE"]};
    const requested = captureTargets(state, activeDon.slice(0, frame.count), restDonTargetRule);
    const applied = count <= frame.count ? requested.slice(0, count) : captureTargets(state, activeDon.slice(0, count), restDonTargetRule);
    if (applied.length === 0) return { state, result: {requested, applied }};
    for (const don of applied) {
        state = moveCard(state, don.instanceId, "DON_RESTED", "TOP");
    }
    state = emit(state, { type: "DON_RESTED", subjects: applied, controller: frame.playerId, cause: frame.cause });
    return { state, result: {requested, applied }};
}

export function pushDonSetActive(state: GameState, requester: PlayerId, playerId: PlayerId, count: number, cause: SignalCause, bind?: string): GameState {
    return pushOperationFrame(state, { type: "DON_SET_ACTIVE", requester, playerId, count, cause, bind });
}
export const donSetActive = (state: GameState, frame: FrameOf<"DON_SET_ACTIVE">) => {
    const count = frame.remaining ?? frame.count;
    if (count < 0 || frame.count < 0) throw new EngineError(`Cannot request to rest a negative amount of don`);
    if (!Number.isInteger(count) || !Number.isInteger(frame.count)) throw new EngineError(`Cannot rest a non-integer number of don`);
    if (frame.cause.kind !== "EFFECT" && frame.requester !== frame.playerId) throw new EngineError(`${frame.requester} attempted to set DON active for ${frame.playerId} with a cause kind: ${frame.cause.kind}`);
    const restedDon = getZoneArray(state, frame.playerId, "DON_RESTED");
    if (count > restedDon.length || frame.count > restedDon.length) {
        throw new EngineError(`More DON requested to be set active than player ${frame.playerId} has rested (count: ${frame.count}, remaining: ${frame.remaining ?? frame.count})`);
    }
    const donSetActiveTargetRule: TargetRule = { classes: ["DON"], zones: ["DON_RESTED"] };
    const requested = captureTargets(state, restedDon.slice(0, frame.count), donSetActiveTargetRule);
    const applied = count <= frame.count ? requested.slice(0, count) : captureTargets(state, restedDon.slice(0, count), donSetActiveTargetRule);
    if (applied.length === 0) return { state, result: {requested, applied }};
    for (const don of applied) {
        state = moveCard(state, don.instanceId, "DON_ACTIVE", "TOP");
    }
    state = emit(state, { type: "DON_SET_ACTIVE", subjects: applied, controller: frame.playerId, cause: frame.cause });
    return { state, result: {requested, applied }};
}

export function pushDonReturn(state: GameState, requester: PlayerId, targets: CardInstanceId[], cause: SignalCause, bind?: string): GameState {
    return pushOperationFrame(state, { type: "DON_RETURN", requester, targets, cause, bind });
}

export const donReturn = (state: GameState, frame: FrameOf<"DON_RETURN">) => {
    const donReturnTargetRule: TargetRule = { classes: ["DON"], zones: ["DON_ACTIVE", "DON_RESTED", null] };
    const { requested, applied } = captureFrameTargets(state, frame, donReturnTargetRule);
    for (const don of applied) {
        if (don.attachedTo !== null) {
            state = detachDon(state, don.instanceId, "DON_DECK");
        }
        else {
            state = moveCard(state, don.instanceId, "DON_DECK", "TOP");
        }
    }
    if (applied.length === 0) return { state, result: { requested, applied } };
    for (const controller of [frame.requester, getOpponent(state, frame.requester)]) {
        const subjects = applied.filter(don => don.controller === controller);
        if (subjects.length === 0) continue;
        state = emit(state, { type: "DON_RETURNED", subjects, controller, cause: frame.cause });
    }
    return { state, result: { requested, applied } };
}

export function pushDonAttach(state: GameState, requester: PlayerId, targets: CardInstanceId[], destinationId: CardInstanceId, fromDonZone: Zone, cause: SignalCause, bind?: string): GameState {
    return pushOperationFrame(state, { type: "DON_ATTACH", requester, targets, destinationId, fromDonZone, cause, bind });
}

export const donAttach = (state: GameState, frame: FrameOf<"DON_ATTACH">) => {
    const destinationTargetRule: TargetRule = { classes: ["LEADER", "CHARACTER"], zones: ["LEADER", "CHARACTERS"] };
    const targetCard = captureTarget(state, frame.destinationId, destinationTargetRule);
    if (frame.fromDonZone !== "DON_ACTIVE" && frame.fromDonZone !== "DON_RESTED") throw new EngineError(`donAttach: attempting to attach DON from a non-DON zone ${frame.fromDonZone}`);
    const donAttachTargetRule: TargetRule = { classes: ["DON"], zones: [frame.fromDonZone] };
    const { requested, applied } = captureFrameTargets(state, frame, donAttachTargetRule);
    for (const don of requested) {
        if (don.controller !== targetCard.controller) throw new InvalidActionError(`donAttach: ${don.instanceId} cannot be attached to ${frame.destinationId} as they are controlled by different players`);
    }
    for (const don of applied) {
        if (don.controller !== targetCard.controller) throw new InvalidActionError(`donAttach: ${don.instanceId} cannot be attached to ${frame.destinationId} as they are controlled by different players`);
        state = attachDon(state, don.instanceId, frame.destinationId);
    }
    if (applied.length === 0) return { state, result: { requested, applied } };
    state = emit(state, { type: "DON_ATTACHED", subjects: applied, destinationId: targetCard.instanceId, controller: targetCard.controller, cause: frame.cause });
    return { state, result: { requested, applied } };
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