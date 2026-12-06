import { produce } from 'immer';
import type { GameState } from './types/state';
import type { GameAction } from './types/action';
import { validate } from './validator';
import { InvalidActionError, assertNever } from './errors';
import { 
    applyActivateEffect,
    applyPlayCard,
    applyAttachDon,
    applyDeclareAttack,
    applyDeclareBlocker,
    applyPlayCounter,
    applyCompleteBattle,
    applyNextPhase,
    applyActivateTrigger,
    applySelectDisplaceOnField,
    applySelectNextEffect,
    applySelectTarget
} from './game/actions/main';
import { applySelectFirstPlayer, applyKeepHand, applyMulligan } from './game/actions/start';
import { removeDecisionPoint } from './game/mechanics';
import { advance } from './conductor';

export { InvalidActionError } from './errors';

export function reducer(state: GameState, action: GameAction): GameState {
    if (state.winner !== null) {
        throw new InvalidActionError('Game is already finished');
    }

    const error = validate(state, action);
    if (error) throw new InvalidActionError(error);

    state = produce(state, draft => {
        draft.gameLog.push({ kind: "ACTION", action });
    });

    switch (action.type) {
        case 'SELECT_FIRST_PLAYER':
            state = applySelectFirstPlayer(state, action);
            break;
        case 'KEEP_HAND':
            state = applyKeepHand(state, action);
            break;
        case 'MULLIGAN':
            state = applyMulligan(state, action);
            break;
        case 'PLAY_CARD':
            state = applyPlayCard(state, action);
            break;
        case 'SELECT_DISPLACE_ON_FIELD':
            state = applySelectDisplaceOnField(state, action);
            break;
        case 'SELECT_NEXT_EFFECT':
            state = applySelectNextEffect(state, action);
            break;
        case 'SELECT_TARGET':
            state = applySelectTarget(state, action);
            break;
        case 'ATTACH_DON':
            state = applyAttachDon(state, action);
            break;
        case 'DECLARE_ATTACK':
            state = applyDeclareAttack(state, action);
            break;
        case 'DECLARE_BLOCKER':
            state = applyDeclareBlocker(state, action);
            break;
        case 'PLAY_COUNTER':
            state = applyPlayCounter(state, action);
            break;
        case 'COMPLETE_BATTLE':
            state = applyCompleteBattle(state, action);
            break;
        case 'ACTIVATE_TRIGGER':
            state = applyActivateTrigger(state, action);
            break;
        case 'ACTIVATE_EFFECT':
            state = applyActivateEffect(state, action);
            break;
        case 'NEXT_PHASE':
            state = applyNextPhase(state, action);
            break;
        case 'SELECT_NEXT_EFFECT':
            state = applySelectNextEffect(state, action);
            break;
        case 'SELECT_TARGET':
            state = applySelectTarget(state, action);
            break;
        case 'SUBMIT_REORDER':
            throw new InvalidActionError(`${action.type} is not yet implemented`);
        default:
            return assertNever(action);
    }
    state = removeDecisionPoint(state); // Action consumes decision point
    return advance(state); // Advance state until next decision point
}