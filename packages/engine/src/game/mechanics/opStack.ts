import { produce } from "immer";
import { GameState, OperationFrame } from "../../types";

export function pushOperationFrame(state: GameState, frame: OperationFrame): GameState {
    return produce(state, draft => {
        draft.operationStack.push(frame);
    });
}

export function popOperationFrame(state: GameState): GameState {
    if (state.operationStack.length === 0) return state;
    return produce(state, draft => {
        draft.operationStack.pop();
    });
}

export function peekOperationFrame(state: GameState): OperationFrame | null {
    if (state.operationStack.length === 0) return null;
    return state.operationStack[state.operationStack.length - 1];
}