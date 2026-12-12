import { describe, it, expect, beforeEach } from "vitest";
import type { GameState } from "../types/state";
import { pushDrawCards } from "../game/operations/zones/hand";
import { executeOperation } from "../operator";
import {
    drawFrame, expectOnlyIn, makeEffectContext, makeZoneState, resetIds, runStack, snapshotsOf,
} from "./helpers";
import { assertValidGameState } from "./invariants";

// The executor's own contract, independent of any one operation: pop the top frame,
// run its handler, record the result when the frame carries bind. DRAW is the vehicle
// only because it is the first frame type; what a draw does is asserted in
// operations/hand.test.ts. Swap in any frame type without changing these promises.

let state!: GameState;

beforeEach(() => {
    resetIds();
});

const RULE = { kind: "RULE" } as const;
const EFFECT = { kind: "EFFECT", sourceId: "card-1" } as const;

describe("executeOperation", () => {
    describe("stack order", () => {
        it("pops the frame and runs its handler", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            const top = state.playerZones["p1"].deck[0];
            const next = executeOperation(pushDrawCards(state, "p1", "p1", 1, RULE));

            expect(next.operationStack).toEqual([]);
            expectOnlyIn(next, top, "p1", "HAND");
            assertValidGameState(next);
        });
        it("runs only the top frame", () => {
            state = makeZoneState();
            let next = pushDrawCards(state, "p1", "p1", 1, RULE);
            next = pushDrawCards(next, "p2", "p2", 1, RULE);
            next = executeOperation(next);

            expect(next.operationStack).toEqual([drawFrame()]);
            expect(next.playerZones["p2"].hand).toHaveLength(1);
            expect(next.playerZones["p1"].hand).toHaveLength(0);
        });
        it("drains frames last in, first out", () => {
            state = { ...makeZoneState({ p1: { deck: 5 } }), currentEffect: makeEffectContext() };
            const deck = state.playerZones["p1"].deck;
            let next = pushDrawCards(state, "p1", "p1", 1, EFFECT, "first");
            next = pushDrawCards(next, "p1", "p1", 1, EFFECT, "second");
            next = runStack(next);

            expect(next.currentEffect!.locals["second"].applied.map(s => s.instanceId)).toEqual([deck[0]]);
            expect(next.currentEffect!.locals["first"].applied.map(s => s.instanceId)).toEqual([deck[1]]);
        });
        it("throws on an empty stack", () => {
            state = makeZoneState();
            expect(() => executeOperation(state)).toThrow(Error);
        });
    });

    describe("binding", () => {
        it("records the whole result under bind on the current effect", () => {
            state = { ...makeZoneState({ p1: { deck: 5 } }), currentEffect: makeEffectContext() };
            const top = state.playerZones["p1"].deck.slice(0, 2);
            const next = executeOperation(pushDrawCards(state, "p1", "p1", 2, EFFECT, "drawn"));

            expect(next.currentEffect!.locals).toEqual({
                drawn: { requested: snapshotsOf(state, top), applied: snapshotsOf(state, top) },
            });
        });
        it("records an empty result when the operation did nothing", () => {
            state = { ...makeZoneState({ p1: { deck: 0 } }), currentEffect: makeEffectContext() };
            const next = executeOperation(pushDrawCards(state, "p1", "p1", 2, EFFECT, "drawn"));

            expect(next.currentEffect!.locals).toEqual({ drawn: { requested: [], applied: [] } });
        });
        it("leaves locals untouched when the frame has no bind", () => {
            state = { ...makeZoneState({ p1: { deck: 5 } }), currentEffect: makeEffectContext() };
            const next = executeOperation(pushDrawCards(state, "p1", "p1", 2, EFFECT));

            expect(next.currentEffect!.locals).toEqual({});
        });
        it("throws when a frame carries bind but no effect is resolving", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            expect(() => executeOperation(pushDrawCards(state, "p1", "p1", 1, RULE, "drawn"))).toThrow(Error);
        });
    });
});
