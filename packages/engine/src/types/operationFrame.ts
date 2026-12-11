import { CardSnapshot, CardInstanceId, EffectId, GameState, PlayerId, SignalCause } from ".";

export type FrameOf<T extends OperationFrame["type"]> = Extract<OperationFrame, { type: T }>;

export type OperationFrame =
    | { type: "DRAW"; playerId: PlayerId; count: number; cause: SignalCause, remaining?: number, bind?: string }

export type OperationResult = { applied: CardSnapshot[], requested: CardSnapshot[] };