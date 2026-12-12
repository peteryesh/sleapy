import type { EffectDef, EffectId } from "../types/effect";
import type { CardId } from "../types/primitives";

export const op04: Record<CardId, Record<EffectId, EffectDef>> = {
    // King — [On Play] Draw 1 card.
    "OP04-045": {
        onPlay: {
            activations: [{ signal: "CHARACTER_PLAYED", subjectMatch: { kind: "ANY_OF", filter: { kind: "THIS" } } }],
            oncePerTurn: false,
            steps: [
                { kind: "RESOLUTION", operation: { type: "DRAW", player: "SELF", amount: { kind: "LITERAL", value: 1 } } },
            ],
        },
    },
};
