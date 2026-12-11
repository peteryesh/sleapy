import { produce } from "immer";
import { CardInstanceId, CardSnapshot, EffectContext, EffectId, GameState, OperationResult, PlayerId, UsedEffect } from "../../types";
import { getCardDef } from "./helpers";

// Builds the effect in its FINAL shape at staging. There is no lighter intermediate
// form to promote from later — see the note on EffectContext for why the reference
// split was removed.
//
// `steps`, `condition` and `oncePerTurn` are read straight off the card definition,
// which is immutable for the life of the game, so this allocates a small object and
// nothing more.
//
// `subjects` arrives already filtered by the activation's SubjectMatch and is stored
// verbatim. Storing it here rather than re-deriving it at resolution is the point: by
// then the board has moved on, and re-running the filter would read a post-mutation
// world. What the effect carries is what satisfied the filter at signal time.
export function stageEffect(state: GameState, controller: PlayerId, sourceId: CardInstanceId, effectId: EffectId, subjects: CardSnapshot[]): GameState {
    const cardDef = getCardDef(state, sourceId);
    if (!cardDef.effectDefs) throw new Error(`${sourceId} does not have an effect on its card definition on ${cardDef.id}`);
    const effectDef = cardDef.effectDefs[effectId];
    if (!effectDef) throw new Error(`${cardDef.id} has no effect ${effectId}`);
    const effectContext: EffectContext = {
        controller: controller,
        effectId: effectId,
        sourceId: sourceId,
        condition: effectDef.condition,
        steps: effectDef.steps,
        oncePerTurn: effectDef.oncePerTurn,
        subjects: subjects,
        cursor: 0,
        targets: null,
        locals: {},
    };
    return produce(state, draft => {
        draft.stagingFrame[controller].push(effectContext);
    })
}

export function commitEffectFrame(state: GameState): GameState {
    return produce(state, draft => {
        draft.effectQueue.push(draft.stagingFrame);
        draft.stagingFrame = Object.fromEntries(state.config.playerIds.map(id => [id, []]));
    });
}

export function removeCurrentFrame(state: GameState): GameState {
    return produce(state, draft => {
        draft.effectQueue.shift();
    });
}

// Move an already-built effect out of the queue and make it current. No transform:
// the object in the frame IS the object that resolves.
//
// The index is computed against `state` rather than `draft` on purpose. Immer hands
// back proxies for drafted elements, so `draft.array.indexOf(original)` would never
// match; reading the plain array first lets object identity do the work. Identity is
// also what makes this exact — matching on `instanceId` alone picked the wrong entry
// whenever one card staged two effects.
export function promoteEffect(state: GameState, effectContext: EffectContext): GameState {
    if (!state.effectQueue[0]) throw new Error(`No effect frame found in the queue`);
    if (state.operationStack.length > 0) throw new Error(`Cannot promote an effect while an operation is in progress`);
    const playerId = effectContext.controller;
    const idx = state.effectQueue[0][playerId].indexOf(effectContext);
    if (idx < 0) throw new Error(`Effect ${effectContext.effectId} on ${effectContext.sourceId} is not in the current frame for ${playerId}`);
    return produce(state, draft => {
        draft.effectQueue[0][playerId].splice(idx, 1);
        draft.currentEffect = effectContext;
    });
}

/**
 * Resolve a CHOOSE_NEXT_EFFECT selection against the current frame. Returns the chosen
 * effect, or a string saying why the selection is not available.
 *
 * ONE implementation for two callers with different error contracts — `validate`
 * returns the string, `applyChooseNextEffect` throws it. They must agree exactly, or
 * an action passes validation and then fails to apply.
 *
 * `index` is the key; the ids are a consistency check on top of it. That ordering
 * matters: indexing alone would silently promote the wrong effect if a client sent a
 * stale index, whereas the id comparison turns that into a rejection.
 */
export function selectQueuedEffect(
    state: GameState,
    playerId: PlayerId,
    index: number,
    instanceId: CardInstanceId,
    effectId: EffectId,
): EffectContext | string {
    const frame = state.effectQueue[0]?.[playerId] ?? [];
    const chosen = frame[index];
    if (!chosen) return `No effect awaiting resolution at index ${index} for ${playerId}`;
    if (chosen.sourceId !== instanceId || chosen.effectId !== effectId) {
        return `Effect at index ${index} is ${chosen.effectId} on ${chosen.sourceId}, not ${effectId} on ${instanceId}`;
    }
    return chosen;
}

export function clearCurrentEffect(state: GameState): GameState {
    return produce(state, draft => {
        draft.currentEffect = null;
    });
}

export function advanceEffectCursor(state: GameState): GameState {
    return produce(state, draft => {
        if (!draft.currentEffect) throw new Error(`Cannot advance the cursor with no current effect`);
        draft.currentEffect.cursor += 1;
    });
}

export function pushTarget(state: GameState, snapshot: CardSnapshot): GameState {
    return produce(state, draft => {
        if (!draft.currentEffect) throw new Error(`Cannot push a target with no current effect`);
        if (!draft.currentEffect.targets) draft.currentEffect.targets = [];
        draft.currentEffect.targets.push(snapshot);
    });
}

export function clearTargets(state: GameState) {
    return produce(state, draft => {
        if (!draft.currentEffect) throw new Error(`No effect context to clear`);
        draft.currentEffect.targets = null;
    });
}

export function bindLocal(state: GameState, name: string, value: OperationResult): GameState {
    return produce(state, draft => {
        if (!draft.currentEffect) throw new Error(`No effect context to bind local ${name}`);
        draft.currentEffect.locals[name] = value;
    });
}

export function isEffectUsedThisTurn(state: GameState, instanceId: CardInstanceId, effectId: EffectId): boolean {
    return state.effectsUsedThisTurn.some(used => used.instanceId === instanceId && used.effectId === effectId);
}

// Idempotent: entries are unique per (instanceId, effectId), so marking an effect that
// is already used returns the same state. That also makes it safe to call once per
// RESOLUTION step — only the first call records anything.
export function markEffectUsed(state: GameState, instanceId: CardInstanceId, effectId: EffectId): GameState {
    if (isEffectUsedThisTurn(state, instanceId, effectId)) return state;
    return produce(state, draft => {
        draft.effectsUsedThisTurn.push({instanceId: instanceId, effectId: effectId} as UsedEffect);
    });
}

export function removeQueuedEffects(state: GameState, instanceId: CardInstanceId, effectId: EffectId): GameState {
    return produce(state, draft => {
        for (const frame of [...draft.effectQueue, draft.stagingFrame]) {
            for (const playerId of Object.keys(frame)) {
                if(frame[playerId].some(ctx => isSameEffect(ctx, instanceId, effectId))) {
                    frame[playerId] = frame[playerId].filter(ctx => !isSameEffect(ctx, instanceId, effectId));
                }
            }
        }
    });
}

const isSameEffect = (ctx: EffectContext, instanceId: CardInstanceId, effectId: EffectId) =>
    ctx.sourceId === instanceId && ctx.effectId === effectId;