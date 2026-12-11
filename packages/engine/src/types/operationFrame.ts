import { CardSnapshot, CardInstanceId, EffectId, GameState, PlayerId, SignalCause } from ".";

export type FrameOf<T extends OperationFrame["type"]> = Extract<OperationFrame, { type: T }>;

export type OperationFrame =
    | { type: "DRAW"; playerId: PlayerId; count: number; cause: SignalCause; remaining?: number; bind?: string }
    | { type: "DON_ADD"; playerId: PlayerId; count: number; rested: boolean; cause: SignalCause; remaining?: number; bind?: string }
    | { type: "DON_REST"; playerId: PlayerId; count: number; cause: SignalCause; remaining?: number; bind?: string }
    | { type: "DON_SET_ACTIVE"; playerId: PlayerId; count: number; cause: SignalCause; remaining?: number; bind?: string }
    | { type: "DON_RETURN"; playerId: PlayerId; donIds: CardInstanceId[]; cause: SignalCause; remaining?: CardInstanceId[]; bind?: string }

export type OperationResult = { applied: CardSnapshot[], requested: CardSnapshot[] };