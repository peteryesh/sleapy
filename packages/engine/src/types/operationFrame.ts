import { CardSnapshot, CardInstanceId, EffectId, GameState, PlayerId, SignalCause, Side, Zone } from ".";

export type FrameOf<T extends OperationFrame["type"]> = Extract<OperationFrame, { type: T }>;

export type OperationFrame =
    | { type: "DRAW"; requester: PlayerId; playerId: PlayerId; count: number; cause: SignalCause; remaining?: number; bind?: string }
    | { type: "DON_ADD"; requester: PlayerId; playerId: PlayerId; count: number; rested: boolean; cause: SignalCause; remaining?: number; bind?: string }
    | { type: "DON_REST"; requester: PlayerId; playerId: PlayerId; count: number; cause: SignalCause; remaining?: number; bind?: string }
    | { type: "DON_SET_ACTIVE"; requester: PlayerId; playerId: PlayerId; count: number; cause: SignalCause; remaining?: number; bind?: string }
    | { type: "DON_RETURN"; requester: PlayerId; targets: CardInstanceId[]; cause: SignalCause; remaining?: CardInstanceId[]; bind?: string }
    | { type: "DON_ATTACH"; requester: PlayerId; targets: CardInstanceId[]; destinationId: CardInstanceId; fromDonZone: Zone; cause: SignalCause; remaining?: CardInstanceId[]; bind?: string }

export type OperationResult = { applied: CardSnapshot[], requested: CardSnapshot[] };