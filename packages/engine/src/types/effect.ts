import type { CardInstanceId, PlayerId, Zone, Keyword, StackPosition, LifeOrientation } from './primitives';
import type { SignalActivation } from './signal';
import type { CardSnapshot } from './card';
import type { CardFilter, Condition, AmountExpression, TargetExpression, Side } from './expression';
import { OperationResult } from './operationFrame';

export type EffectId = string;

// Effect as it is stored on the database
// Effect is stored on the definition as Record<EffectId, EffectDef>
export type EffectDef = {
    condition?: Condition;
    steps: EffectStep[];
    activations: SignalActivation[];
    oncePerTurn: boolean;
}

export type EffectContext = {
    condition?: Condition;
    steps: EffectStep[];
    oncePerTurn: boolean;
    controller: PlayerId;
    effectId: EffectId;
    sourceId: CardInstanceId;
    subjects: CardSnapshot[];
    cursor: number;
    targets: CardSnapshot[] | null; // the resolved targets of the current step, snapshotted before its operation; null when no step has resolved targets
    locals: Record<string, OperationResult>;
}

export type EffectFrame = Record<PlayerId, EffectContext[]>;

export type EffectStep =
    | RequirementStep
    | PaymentStep
    | ResolutionStep;

interface BaseStep {
    label?: string;
}

export interface RequirementStep extends BaseStep {
    kind: "REQUIREMENT";
    requirement: Condition;
}

export interface PaymentStep extends BaseStep {
    kind: "PAYMENT";
    operation: CostOperation;
    optional: boolean;
}

export interface ResolutionStep extends BaseStep {
    kind: "RESOLUTION";
    operation: EffectOperation;
}

export type CostOperation = Extract<EffectOperation, { type: typeof COST_OPERATIONS[number] }>;

const COST_OPERATIONS = [
    "REST", "TRASH", "ADD_TO_HAND", "RETURN_DON", "LIFE_TO_HAND", "LIFE_TRASH", "LIFE_FLIP"
] as const satisfies readonly EffectOperation["type"][];

export type EffectOperation = (
    // Procedural game operations
    | { type: "REORDER"; from: "LOOK"; to: Zone; toPos: StackPosition }
    | { type: "LOOK"; from: Zone; fromPos?: StackPosition; amount: AmountExpression }
    | { type: "DRAW"; amount: AmountExpression, player: Side }
    // Operations that are able to be used as a cost for effect
    | { type: "ADD_TO_HAND"; targetExpression: TargetExpression; reveal?: boolean }
    | { type: "REST"; targetExpression: TargetExpression }
    | { type: "TRASH"; targetExpression: TargetExpression }
    | { type: "KO"; targetExpression: TargetExpression }
    | { type: "RETURN_DON"; targetExpression: TargetExpression }
    | { type: "LIFE_TO_HAND"; amount: AmountExpression; lifePos: StackPosition }
    | { type: "LIFE_TRASH"; amount: AmountExpression; lifePos: StackPosition }
    | { type: "LIFE_FLIP"; amount: AmountExpression; lifePos: StackPosition; orientation: LifeOrientation }
) & { bind?: string };

export type TargetedOperation = Extract<EffectOperation, { targetExpression: TargetExpression }>;


// export type EffectValue =
//     | { kind: "CARDS"; value: CardInstanceId[] }
//     | { kind: "SNAPSHOTS"; value: CardSnapshot[] }
//     | { kind: "NUMBER"; value: number }
//     | { kind: "BOOL"; value: boolean }


// Status Effects
export type StatusEffectDef = {
    effectId: EffectId;
    type: StatusEffectType;
    modification: Modification;
    expiration: EffectDuration | null;
    affects?: CardFilter;
}

export type StatusEffect = {
    playerId: PlayerId;
    effectId: EffectId;
    instanceId: CardInstanceId;
    type: StatusEffectType;
    modification: Modification;
    expiration: EffectDuration | null;
    affects?: CardFilter;
}

export type EffectDuration =
    | { expiration: "END_OF_BATTLE" }
    | { expiration: "END_OF_REFRESH" }
    | { expiration: "END_OF_MAIN" }
    | { expiration: "END_OF_TURN" }
    | { expiration: "START_OF_NEXT_TURN" }
    | { expiration: "END_OF_NEXT_TURN" }
    | { expiration: "END_OF_OPP_NEXT_MAIN" }
    | { expiration: "END_OF_OPP_NEXT_TURN" }

export type Modification =
    | { type: "KEYWORD"; keyword: Keyword }
    | { type: "POWER"; amount: AmountExpression }
    | { type: "BASE_POWER"; value: AmountExpression }
    | { type: "COST"; amount: AmountExpression }
    | { type: "BASE_COST"; value: AmountExpression }
    | { type: "BASE_COUNTER"; value: AmountExpression }
    // add statuses here (cannot attack, cannot rest, cannot block, can attack active, etc.)

export type StatusEffectType =
    | { type: "INNATE" } // Keywords
    | { type: "PROJECTION" } // Sits on card definition, affects all other cards
    | { type: "MARK" } // Lives in state, has an expiration and is resistant to suppression