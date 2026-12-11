import { CardFilter, Side } from './expression';
import type { CardSnapshot } from './card';
import type { CardInstanceId, PlayerId, Zone, StackPosition, Phase, BattleRecord } from './primitives';

// ============================================================
// Shared Types
// ============================================================

export type SignalCause =
    | { kind: "PLAYER" }
    | { kind: "BATTLE"; sourceId: CardInstanceId }
    | { kind: "EFFECT"; sourceId: CardInstanceId }
    | { kind: "OVERFLOW" }
    | { kind: "RULE" };

export type RemovalMethod = 
    | "KO"
    | "TRASH_CARD"
    | "BOUNCE_TO_HAND"
    | "SEND_TO_DECK"
    | "SEND_TO_LIFE"
    | "DISPLACE"

// ============================================================
// Signals
// ============================================================

export type SignalType = GameSignal["type"];
export type SignalCauseType = SignalCause["kind"];

export type SignalOf<S extends SignalType> = Extract<GameSignal, { type: S }>;
export type ActivationOf<S extends SignalType> = Extract<SignalActivation, { signal: S }>;
export type OneOf<T> = T[];

export type SubjectMatch =
    | { kind: "ANY_OF"; filter: CardFilter }
    | { kind: "ALL_OF"; filter: CardFilter };

/**
 * SUBJECTS — the cards a signal is ABOUT, captured as of the instant immediately
 * before its cause took effect.
 *
 * Carried, never derived. A signal reports something that has already happened, so
 * by the time anything reads it the board has moved on; a subject is the only record
 * of what the card was when the thing happened to it. Every field on a snapshot that
 * a mutation can destroy — power with DON attached, the zone it left, whether it was
 * rested — is unrecoverable from live state a moment later.
 *
 * Signals are being converted to this by category. A signal type either carries
 * `subjects` (converted) or still names raw ids (not yet), and `signalSubjects` in
 * emitter.ts is the shrinking shim over the remainder.
 */
export type GameSignal =
    | { type: "CARDS_DRAWN"; subjects: CardSnapshot[]; controller: PlayerId; cause: SignalCause }
    // Card Movement
    | { type: "CARDS_SENT_TO_TRASH"; subjects: CardSnapshot[]; fromZone: Zone; controller: PlayerId; cause: SignalCause }
    | { type: "CARDS_SENT_TO_HAND"; subjects: CardSnapshot[]; fromZone: Zone; controller: PlayerId; cause: SignalCause }
    | { type: "CARDS_SENT_TO_DECK"; subjects: CardSnapshot[]; fromZone: Zone; position: StackPosition; controller: PlayerId; cause: SignalCause }
    | { type: "CARDS_SENT_TO_LIFE"; subjects: CardSnapshot[]; fromZone: Zone; position: StackPosition; controller: PlayerId; cause: SignalCause }
    | { type: "CARDS_SENT_TO_LOOK"; subjects: CardSnapshot[]; fromZone: Zone; controller: PlayerId; cause: SignalCause }
    | { type: "CARD_SENT_TO_TRIGGER"; subjects: CardSnapshot[]; fromZone: Zone; controller: PlayerId; cause: SignalCause }
    // | { type: "DECK_SHUFFLED"; controller: PlayerId; cause: SignalCause }

    | { type: "CARDS_SET_ACTIVE"; instanceIds: CardInstanceId[]; controller: PlayerId; cause: SignalCause}
    | { type: "CARDS_RESTED"; instanceIds: CardInstanceId[]; controller: PlayerId; cause: SignalCause}

    // DON!!
    | { type: "DON_ADDED"; instanceIds: CardInstanceId[]; rested: boolean; controller: PlayerId; cause: SignalCause }
    | { type: "DON_RESTED"; instanceIds: CardInstanceId[]; controller: PlayerId; cause: SignalCause }
    | { type: "DON_SET_ACTIVE"; instanceIds: CardInstanceId[]; controller: PlayerId; cause: SignalCause }
    | { type: "DON_RETURNED"; instanceIds: CardInstanceId[]; controller: PlayerId; cause: SignalCause }
    | { type: "DON_ATTACHED"; instanceIds: CardInstanceId[]; destinationId: CardInstanceId; controller: PlayerId; cause: SignalCause }
    | { type: "DON_DETACHED"; instanceIds: CardInstanceId[]; originId: CardInstanceId, controller: PlayerId; cause: SignalCause }

    // Life & Damage
    | { type: "DAMAGE_TAKEN"; instanceId: CardInstanceId; controller: PlayerId; cause: SignalCause }
    | { type: "LIFE_DAMAGED"; instanceId: CardInstanceId; controller: PlayerId; cause: SignalCause }
    | { type: "LETHAL_DAMAGE_TAKEN"; instanceId: CardInstanceId; controller: PlayerId; cause: SignalCause }
    // | { type: "LIFE_FLIPPED"; instanceId: CardInstanceId; controller: PlayerId; position: StackPosition; cause: SignalCause }
    // | { type: "LIFE_REORDERED"; controller: PlayerId; cause: SignalCause }

    // Card Plays
    | { type: "CHARACTER_PLAYED"; subjects: CardSnapshot[]; controller: PlayerId; fromZone: Zone; cause: SignalCause; }
    | { type: "STAGE_PLAYED"; subjects: CardSnapshot[]; controller: PlayerId; fromZone: Zone; cause: SignalCause; }
    | { type: "EVENT_PLAYED"; subjects: CardSnapshot[]; controller: PlayerId; fromZone: Zone; cause: SignalCause; }

    | { type: "CARD_REMOVED_FROM_FIELD"; subjects: CardSnapshot[]; controller: PlayerId; removalMethod: RemovalMethod; cause: SignalCause }

    // Phase Changes
    | { type: "PHASE_CHANGED"; prevPhase: Phase; nextPhase: Phase; cause: SignalCause }
    
    // Combat
    | { type: "ATTACK_DECLARED"; attackerId: CardInstanceId; defenderId: CardInstanceId; controller: PlayerId; cause: SignalCause }
    | { type: "ATTACK_REDIRECTED"; attackerId: CardInstanceId; fromDefenderId: CardInstanceId; toDefenderId: CardInstanceId; cause: SignalCause }
    | { type: "BLOCKER_DECLARED"; blockerId: CardInstanceId; attackerId: CardInstanceId; prevDefenderId: CardInstanceId; controller: PlayerId; cause: SignalCause }
    | { type: "COUNTER_PLAYED"; counterId: CardInstanceId; battle: BattleRecord; controller: PlayerId; cause: SignalCause }
    | { type: "BATTLE_RESOLVED"; battle: BattleRecord; attackerPower: number; defenderPower: number; outcome: "HIT" | "FAIL"; cause: SignalCause }

    // Generic
    | { type: "CARDS_REVEALED"; instanceId: CardInstanceId[]; controller: PlayerId; fromZone: Zone; revealedTo: Side; cause: SignalCause }

type ListenerFields = { activeZone?: OneOf<Zone>; causeKind?: OneOf<SignalCauseType>; source?: CardFilter; };

export type SignalActivation = ListenerFields & (
    | { signal: "CARDS_SENT_TO_TRASH"; subjectMatch: SubjectMatch; fromZone?: OneOf<Zone>; }
    
    | { signal: "CHARACTER_PLAYED"; subjectMatch: SubjectMatch; fromZone?: OneOf<Zone>; }
    
    | { signal: "PHASE_CHANGED"; phase: OneOf<Phase>; }
);