import type { CardSnapshot, DecisionPoint, EffectContext, EffectOperation, EvalContext, GameState, PlayerId, TargetExpression } from "../../types";
import { evalAmountExpression, evalTargetExpression } from "../../evaluator";
import { pushDrawCards } from "../operations";
import { decrementCapacity, isValidSelection, targetOf } from "./selection";
import { getCardInstance, setDecisionPoint, getPlayersInTurnOrder, markEffectUsed, removeQueuedEffects, getOpponent } from "../mechanics";
import { captureSnapshot } from "../snapshot";

export function evalContextOf(effectContext: EffectContext): EvalContext {
    return {
        controller: effectContext.controller,
        sourceId: effectContext.sourceId,
        subjects: effectContext.subjects,
    };
}

// The adapter from EffectOperation data on a card definition to an operation call.
// Runs exactly one operation and returns state.
//
// It receives the operation, never the step, so it cannot reach the cursor, `bind`
// or `label` — advancing through the step list belongs to the stepper.
//
// Note that no operation takes a player argument: who acts is derived from the
// expressions via `self`, so an effect that makes the opponent act says so through
// its filters rather than through a parameter here.
export function executeResolution(state: GameState, effectContext: EffectContext, operation: EffectOperation): GameState {
    const targetExpression = targetOf(operation);
    if (targetExpression?.kind === "PLAYER_CHOICE_TARGET") {
        const clonedTargetExpression = structuredClone(targetExpression);
        for (const limit of clonedTargetExpression.limits) {
            if (effectContext.targets) {
                for (const target of effectContext.targets) {
                    decrementCapacity(state, target, limit);
                }
            }
        }
        let deciderId = effectContext.controller;
        if (clonedTargetExpression.chooser === "OPPONENT") {
            // get first player that is not the effect context player
            deciderId = state.config.playerIds.find(id => !(id === effectContext.controller))!;
        }
        const evalContext = evalContextOf(effectContext);
        const candidates = evalTargetExpression(state, evalContext, clonedTargetExpression);
        if (candidates.some(candidate => isValidSelection(state, evalContext, clonedTargetExpression, candidate.instanceId))) {
            const dp: DecisionPoint = {
                type: "EFFECT_TARGET",
                player: deciderId,
                constraint: clonedTargetExpression
            }
            return setDecisionPoint(state, dp);
        }
    }
    // mark this effect as used this turn for this player
    // if "once per turn" then check for all instances queued and remove them
    state = consumeEffect(state, effectContext);
    return resolveOperation(state, effectContext, operation);
}

export function resolveOperation(state: GameState, effectContext: EffectContext, operation: EffectOperation): GameState {
    const evalContext = evalContextOf(effectContext);
    switch (operation.type) {
        case "DRAW": {
            const amount = evalAmountExpression(state, evalContext, operation.amount);
            const playerId = operation.player === "OPPONENT"
                ? getOpponent(state, evalContext.controller)
                : evalContext.controller;
            state = pushDrawCards(state, evalContext.controller, playerId, amount, { kind: "EFFECT", sourceId: effectContext.sourceId });
            break;
        }
        case "REST":
            // get target list from resolveTargets
            const targets = resolveTargets(state, effectContext, operation.targetExpression);
            // pass the targets to the restCards verb
            break;
        case "ADD_TO_HAND":
        case "TRASH":
        case "KO":
        case "RETURN_DON":
        case "LIFE_TO_HAND":
        case "LIFE_TRASH":
        case "LIFE_FLIP":
        case "LOOK":
        case "REORDER":
            throw new Error(`Effect operation ${operation.type} is not yet implemented`);
        default:
            throw new Error(`Effect operation type not recognized`);
    }
    return state;
}

export function resolveTargets(state: GameState, effectContext: EffectContext, targetExpression: TargetExpression): CardSnapshot[] {
    switch(targetExpression.kind) {
        case "SELF_TARGET":
        case "SELECTOR_TARGET":
            return evalTargetExpression(state, evalContextOf(effectContext), targetExpression);
        case "PLAYER_CHOICE_TARGET":
            return effectContext.targets ?? [];
    }
}

export type PlayerTargetGroup = {
    playerId: PlayerId;
    targets: CardSnapshot[];
};

export function groupAndOrderTargetsByPlayer(state: GameState, targets: CardSnapshot[]): PlayerTargetGroup[] {
    const grouped = Object.fromEntries(
        state.config.playerIds.map(p => [p, [] as CardSnapshot[]])
    ) as Record<PlayerId, CardSnapshot[]>;

    for (const target of targets) {
        grouped[getCardInstance(state, target.instanceId).controller].push(target);
    }

    return getPlayersInTurnOrder(state)
        .map(p => ({ playerId: p, targets: grouped[p] }))
        .filter(group => group.targets.length > 0);
}

export function consumeEffect(state: GameState, effectContext: EffectContext): GameState {
    if(!effectContext.oncePerTurn) return state;
    state = markEffectUsed(state, effectContext.sourceId, effectContext.effectId);
    return removeQueuedEffects(state, effectContext.sourceId, effectContext.effectId);
}