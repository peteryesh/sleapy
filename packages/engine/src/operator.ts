import { FrameOf, GameState, OperationFrame, OperationResult } from "./types";
import { drawCards } from "./game/operations/zones/hand";
import { bindLocal, peekOperationFrame, popOperationFrame } from "./game/mechanics";

export type OperationHandler<T extends OperationFrame["type"]> = (state: GameState, frame: FrameOf<T>) => { state: GameState; result: OperationResult };

export const OPERATION_HANDLERS: { [T in OperationFrame["type"]]: OperationHandler<T> } = {
    DRAW: (state, frame) => drawCards(state, frame),
};

export function executeOperation(state: GameState): GameState {
    const frame = peekOperationFrame(state);
    if (!frame) throw new Error("Operation stack is empty but length > 0");
    state = popOperationFrame(state);
    const op = OPERATION_HANDLERS[frame.type](state, frame);
    state = op.state;
    if (frame.bind) {
        state = bindLocal(state, frame.bind, op.result);
    }
    return state;
}