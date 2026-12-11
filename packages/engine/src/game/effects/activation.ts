import type { GameState, EvalContext, SignalType, SignalOf, ActivationOf, OneOf, SignalCause, CardFilter, SubjectMatch, CardSnapshot, SignalActivation, GameSignal, Zone } from "../../types";
import { evalCardFilter } from "../../evaluator";
import { captureSnapshot } from "../snapshot";
import { getCardInstance } from "../mechanics";

type ActivationMatcher<S extends SignalType> = (
    state: GameState,
    ctx: EvalContext,
    signal: SignalOf<S>,
    activation: ActivationOf<S>
) => boolean;

export function matchesActivation(state: GameState, ctx: EvalContext, signal: GameSignal, activation: SignalActivation): boolean {
    if (activation.signal !== signal.type) return false;
    if (!isActiveZone(state, ctx, activation.activeZone)) return false;
    if (!matchesOneOf(activation.causeKind, signal.cause.kind)) return false;
    if (!matchesSource(state, ctx, signal.cause, activation.source)) return false;
    const matcher = ACTIVATION_MATCHERS[signal.type] as ActivationMatcher<SignalType>;
    return matcher(state, ctx, signal, activation);
}

export function carriedSubjects(state: GameState, ctx: EvalContext, signal: GameSignal, activation: SignalActivation): CardSnapshot[] {
    if(!("subjectMatch" in activation)) return [];
    if(!("subjects" in signal)) throw new Error(`Activation has subjectMatch but signal has no subjects`);
    return passingSubjects(state, ctx, signal.subjects, activation.subjectMatch);
}

const ACTIVATION_MATCHERS: { [S in SignalType]: ActivationMatcher<S> } = {
    CARDS_SENT_TO_TRASH: (state, ctx, signal, activation) => {
        return matchesOneOf(activation.fromZone, signal.fromZone)
            && subjectsMatch(state, ctx, signal.subjects, activation.subjectMatch);
    },
    CARDS_SENT_TO_HAND: notImplemented("CARDS_SENT_TO_HAND"),
    CARDS_SENT_TO_DECK: notImplemented("CARDS_SENT_TO_DECK"),
    CARDS_SENT_TO_LIFE: notImplemented("CARDS_SENT_TO_LIFE"),
    CARDS_SENT_TO_LOOK: notImplemented("CARDS_SENT_TO_LOOK"),
    CARD_SENT_TO_TRIGGER: notImplemented("CARD_SENT_TO_TRIGGER"),
    CARDS_SET_ACTIVE: notImplemented("CARDS_SET_ACTIVE"),
    CARDS_RESTED: notImplemented("CARDS_RESTED"),
    DON_ADDED: notImplemented("DON_ADDED"),
    DON_RESTED: notImplemented("DON_RESTED"),
    DON_SET_ACTIVE: notImplemented("DON_SET_ACTIVE"),
    DON_RETURNED: notImplemented("DON_RETURNED"),
    DON_ATTACHED: notImplemented("DON_ATTACHED"),
    DON_DETACHED: notImplemented("DON_DETACHED"),
    DAMAGE_TAKEN: notImplemented("DAMAGE_TAKEN"),
    LIFE_DAMAGED: notImplemented("LIFE_DAMAGED"),
    LETHAL_DAMAGE_TAKEN: notImplemented("LETHAL_DAMAGE_TAKEN"),
    CHARACTER_PLAYED: (state, ctx, signal, activation) => {
        return matchesOneOf(activation.fromZone, signal.fromZone)
            && subjectsMatch(state, ctx, signal.subjects, activation.subjectMatch);
    },
    STAGE_PLAYED: notImplemented("STAGE_PLAYED"),
    EVENT_PLAYED: notImplemented("EVENT_PLAYED"),
    CARD_REMOVED_FROM_FIELD: notImplemented("CARD_REMOVED_FROM_FIELD"),
    PHASE_CHANGED: (state, ctx, signal, activation) => {
        return matchesOneOf(activation.phase, signal.nextPhase)
    },
    ATTACK_DECLARED: notImplemented("ATTACK_DECLARED"),
    ATTACK_REDIRECTED: notImplemented("ATTACK_REDIRECTED"),
    BLOCKER_DECLARED: notImplemented("BLOCKER_DECLARED"),
    COUNTER_PLAYED: notImplemented("COUNTER_PLAYED"),
    BATTLE_RESOLVED: notImplemented("BATTLE_RESOLVED"),
    CARDS_REVEALED: notImplemented("CARDS_REVEALED"),
    CARDS_DRAWN: notImplemented("CARDS_DRAWN"),
};

// generic function to check if a signal field matches one of the accepted values in the activation
// a missing field implies that any is accepted
function matchesOneOf<T>(accepted: OneOf<T> | undefined, actual: T): boolean {
    return accepted === undefined || accepted.includes(actual);
}

function matchesSource(state: GameState, ctx: EvalContext, cause: SignalCause, source: CardFilter | undefined): boolean {
    if (source === undefined) return true;
    if (!("sourceId" in cause)) return false;
    return evalCardFilter(state, ctx, captureSnapshot(state, cause.sourceId), source);
}

function passingSubjects(state: GameState, ctx: EvalContext, subjects: CardSnapshot[], match: SubjectMatch): CardSnapshot[] {
    return subjects.filter(subject => evalCardFilter(state, ctx, subject, match.filter));
}

function subjectsMatch(state: GameState, ctx: EvalContext, subjects: CardSnapshot[], match: SubjectMatch): boolean {
    const passing = passingSubjects(state, ctx, subjects, match);
    switch (match.kind) {
        case "ANY_OF":
            return passing.length > 0;
        case "ALL_OF":
            return subjects.length > 0 && passing.length === subjects.length;
    }
}

function isActiveZone(state: GameState, ctx: EvalContext, activeZone: OneOf<Zone> | undefined): boolean {
    if (activeZone === undefined) return true;
    const card = getCardInstance(state, ctx.sourceId);
    return card.currentZone !== null &&activeZone.includes(card.currentZone);
}

function notImplemented(type: SignalType): () => never {
    return () => {
        throw new Error(`Activation matcher for signal type ${type} is not implemented`);
    }
}