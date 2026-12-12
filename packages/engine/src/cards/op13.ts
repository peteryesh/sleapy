import type { EffectDef, EffectId } from "../types/effect";
import type { CardId } from "../types/primitives";

export const op13: Record<CardId, Record<EffectId, EffectDef>> = {
    // Izo — [On Play] Draw 2 cards.
    "OP13-041": {
        onPlay: {
            activations: [{ signal: "CHARACTER_PLAYED", subjectMatch: { kind: "ANY_OF", filter: { kind: "THIS" } } }],
            oncePerTurn: false,
            steps: [
                { kind: "RESOLUTION", operation: { type: "DRAW", player: "SELF", amount: { kind: "LITERAL", value: 2 } } },
            ],
        },
    },
};
