import { FrameOf, GameState, OperationFrame, OperationResult } from "./types";
import { donAdd, donAttach, donRest, donReturn, donSetActive, drawCards } from "./game/operations";
import { bindLocal, peekOperationFrame, popOperationFrame } from "./game/mechanics";

export type OperationHandler<T extends OperationFrame["type"]> = (state: GameState, frame: FrameOf<T>) => { state: GameState; result: OperationResult };

export function runHandler<K extends OperationFrame["type"]>(state: GameState, type: K, frame: FrameOf<K>) {
    return OPERATION_HANDLERS[type](state, frame);
}

export const OPERATION_HANDLERS: { [T in OperationFrame["type"]]: OperationHandler<T> } = {
    DRAW: drawCards,
    DON_ADD: donAdd,
    DON_REST: donRest,
    DON_SET_ACTIVE: donSetActive,
    DON_RETURN: donReturn,
    DON_ATTACH: donAttach,
};

export function executeOperation(state: GameState): GameState {
    const frame = peekOperationFrame(state);
    if (!frame) throw new Error("Operation stack is empty but length > 0");
    state = popOperationFrame(state);
    const op = runHandler(state, frame.type, frame);
    state = op.state;
    if (frame.bind) {
        state = bindLocal(state, frame.bind, op.result);
    }
    return state;
}