import { produce } from 'immer';
import type { CardSnapshot, EvalContext, GameSignal, GameState } from '../types';
import { getCardInstance, setGameEnd, stageEffect } from './mechanics';
import { carriedSubjects, matchesActivation } from './effects/activation';

export function emit(state: GameState, signal: GameSignal): GameState {
    state = produce(state, draft => {
        draft.gameLog.push({ kind: "SIGNAL", signal });
    });
    
    // lethal damage check
    if (signal.type === "LETHAL_DAMAGE_TAKEN" && (signal.cause.kind === "BATTLE" || signal.cause.kind === "EFFECT") && state.playerZones[signal.controller].life.length === 0) {
        const causeCard = getCardInstance(state, signal.cause.sourceId);
        if (!causeCard) throw new Error(`No card instance for card cause when resolving lethal damage`);
        return setGameEnd(state, causeCard.controller, "KNOCKOUT");
    }

    // deckout check
    for (const player of Object.keys(state.playerZones)) {
        if (state.playerZones[player].deck.length <= 0) {
            const twoPlayerWinner = state.turnOrder.filter(playerId => playerId !== player);
            return setGameEnd(state, twoPlayerWinner[0], "DECKOUT");
        }
    }

    state = stageListeners(state, signal);
    return state;
}


function stageListeners(state: GameState, signal: GameSignal): GameState {
    for (const instanceId of Object.keys(state.instances)) {
        const card = state.instances[instanceId];
        if (card.class === "DON") continue;
        const cardDef = state.definitions[card.cardId];
        if (cardDef.effectDefs === null || cardDef.effectDefs === undefined) {
            continue;
        }
        const ctx: EvalContext = { controller: card.controller, sourceId: instanceId };
        for (const effectId of Object.keys(cardDef.effectDefs)) {
            const effectDef = cardDef.effectDefs[effectId];
            const matched = effectDef.activations.filter(activation => matchesActivation(state, ctx, signal, activation));
            if (matched.length === 0) continue;
            const subjects = dedupeById(matched.flatMap(activation => carriedSubjects(state, ctx, signal, activation)));
            state = stageEffect(state, card.controller, instanceId, effectId, subjects);
        }
    }
    return state;
}

function dedupeById(subjects: CardSnapshot[]): CardSnapshot[] {
    const seen = new Set<string>();
    const result: CardSnapshot[] = [];
    for (const subject of subjects) {
        if (!seen.has(subject.instanceId)) {
            seen.add(subject.instanceId);
            result.push(subject);
        }
    }
    return result;
}