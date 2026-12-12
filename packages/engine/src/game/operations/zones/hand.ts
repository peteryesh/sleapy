import { EngineError, InvalidActionError } from "../../../errors";
import { CardSnapshot, GameState, PlayerId, SignalCause, CardInstanceId, Zone, StackPosition, FrameOf, Side } from "../../../types";
import { emit } from "../../emitter";
import { getCardInstance, getOpponent, getZoneArray, moveCard, pushOperationFrame } from "../../mechanics";
import { captureSnapshot } from "../../snapshot";
import { captureTargets, TargetRule } from "../targets";


export function _cardsMoveToHand(state: GameState, playerId: PlayerId, subjects: CardSnapshot[], fromZone: Zone, signalCause: SignalCause): GameState {
    for (const subject of subjects) {
        const id = subject.instanceId;
        const zone = getZoneArray(state, playerId, fromZone);
        if (!subject.instanceId) throw new InvalidActionError(`Card subject ${subject.instanceId} has no cardId`);
        if (!zone.includes(id)) throw new InvalidActionError(`${id} not found in zone ${fromZone} of player ${playerId}`);
        if (subject.class === "DON" || subject.class === "LEADER") throw new InvalidActionError(`${id} has a card class of ${subject.class} cannot be added to hand`);
        state = moveCard(state, id, "HAND", "TOP");
    }
    return emit(state, { type: "CARDS_SENT_TO_HAND", subjects: subjects, fromZone: fromZone, controller: playerId, cause: signalCause });
}

/**
 * Draws one or more cards to a player's hand. Order is not important but is maintained for replay purposes.
 * Note: end result should be top card in hand is most recent card drawn.
 * @param state - Game state
 * @param playerId - Player to draw cards for
 * @param count - Number of cards to draw
 * @param signalCause - Reason for drawing cards (game rule or card effect)
 * @returns Game state with cards drawn from the deck and placed into the target player's hand
 */
export function pushDrawCards(state: GameState, requester: PlayerId, playerId: PlayerId, count: number, cause: SignalCause, bind?: string): GameState {
    return pushOperationFrame(state, { type: "DRAW", requester, playerId, count, cause, bind });
}

export const drawCards = (state: GameState, frame: FrameOf<"DRAW">) => {
    const count = frame.remaining ?? frame.count;
    if (count < 0 || frame.count < 0) throw new EngineError(`Cannot draw a negative number of cards: ${count}`);
    if (!Number.isInteger(count) || !Number.isInteger(frame.count)) throw new EngineError(`Cannot draw a non-integer number of cards`);
    if (frame.requester !== frame.playerId && frame.cause.kind !== "EFFECT") throw new EngineError(`${frame.requester} attempted to draw for ${frame.playerId} with a cause kind: ${frame.cause.kind}`);
    const deck = getZoneArray(state, frame.playerId, "DECK");
    const drawTargetRule: TargetRule = {classes: ["CHARACTER", "STAGE", "EVENT"], zones: ["DECK"]};
    const requested = captureTargets(state, deck.slice(0, frame.count), drawTargetRule);
    const applied = count <= frame.count ? requested.slice(0, count) : captureTargets(state, deck.slice(0, count), drawTargetRule);
    if (applied.length === 0) return { state, result: { requested, applied } };
    state = _cardsMoveToHand(state, frame.playerId, applied, "DECK", frame.cause);
    state = emit(state, {type: "CARDS_DRAWN", subjects: applied, controller: frame.playerId, cause: frame.cause});
    return { state, result: { requested, applied } };
}

export function sendTrashToHand(state: GameState, playerId: PlayerId, instanceIds: CardInstanceId[], signalCause: SignalCause): GameState {
    return _cardsMoveToHand(state, playerId, instanceIds.map(id => captureSnapshot(state, id)), "TRASH", signalCause);
}

// Meant to send a single card from life to hand (top or bottom)
export function sendLifeToHand(state: GameState, playerId: PlayerId, lifePosition: StackPosition, signalCause: SignalCause): GameState {
    const lifeZone = getZoneArray(state, playerId, "LIFE");
    const lifeCardId = lifePosition === "TOP" ? lifeZone[0] : lifeZone.at(-1);
    if (!lifeCardId) return state;

    return _cardsMoveToHand(state, playerId, [captureSnapshot(state, lifeCardId)], "LIFE", signalCause);
}