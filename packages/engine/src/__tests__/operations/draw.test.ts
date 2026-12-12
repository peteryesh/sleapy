import { describe, it, expect, beforeEach } from "vitest";
import type { GameState } from "../../types/state";
import type { FrameOf, PlayerId } from "../../types";
import { pushOperationFrame } from "../../game/mechanics";
import { executeOperation } from "../../operator";
import {
    _cardsMoveToHand,
    drawCards,
    pushDrawCards,
} from "../../game/operations/zones/hand";
import {
    createTestState, drawFrame, EFFECT_CAUSE, expectOnlyIn, NON_EFFECT_CAUSES, makeCharacterInstance, makeDonInstance, makeLeaderInstance,
    makeCorruptSourceBoard, makeZoneState, resetIds, snapshotsOf, type SourceCorruption, zonesFromInstances,
} from "../helpers";
import { captureSnapshot } from "../../game/snapshot";
import { assertValidGameState } from "../invariants";

let state!: GameState;

beforeEach(() => {
    resetIds();
    state = createTestState();
});

// ---------------------------------------------------------------------------
// _cardsMoveToHand
// ---------------------------------------------------------------------------
//
// The move every to-hand operation shares. Its guards cannot be reached through DRAW (a
// deck never holds DON or a leader, and DRAW only reads ids from the deck), so they are
// covered here directly. Each throw case is built so that exactly ONE guard can trip:
// the assertion is only on the error type, so an input that trips an earlier guard
// would pass for the wrong reason.

describe("_cardsMoveToHand", () => {
    const RULE = { kind: "RULE" } as const;

    function boardOf(...instances: ReturnType<typeof makeCharacterInstance>[]): GameState {
        return createTestState(
            ["p1", "p2"],
            Object.fromEntries(instances.map(instance => [instance.instanceId, instance])),
            zonesFromInstances(instances),
        );
    }

    describe("moves", () => {
        it("moves a card from the deck to the hand", () => {
            state = makeZoneState({ p1: { deck: 3 } });
            const top = state.playerZones["p1"].deck[0];
            const next = _cardsMoveToHand(state, "p1", snapshotsOf(state, [top]), "DECK", RULE);

            expectOnlyIn(next, top, "p1", "HAND");
            assertValidGameState(next);
        });
        it.each(["TRASH", "LIFE"] as const)("moves a card from %s to the hand", (zone) => {
            const card = makeCharacterInstance({ controller: "p1", currentZone: zone });
            state = boardOf(card, makeCharacterInstance({ controller: "p2" }));
            const next = _cardsMoveToHand(state, "p1", snapshotsOf(state, [card.instanceId]), zone, RULE);

            expectOnlyIn(next, card.instanceId, "p1", "HAND");
            assertValidGameState(next);
        });
        it("moves several cards, each onto the top of the hand in list order", () => {
            state = makeZoneState({ p1: { deck: 5, hand: 1 } });
            const deck = state.playerZones["p1"].deck;
            const hand = state.playerZones["p1"].hand;
            const ids = [deck[2], deck[0], deck[4]];
            const next = _cardsMoveToHand(state, "p1", snapshotsOf(state, ids), "DECK", RULE);

            expect(next.playerZones["p1"].hand).toEqual([deck[4], deck[0], deck[2], ...hand]);
            expect(next.playerZones["p1"].deck).toEqual([deck[1], deck[3]]);
            assertValidGameState(next);
        });
        it("moves nothing for an empty list", () => {
            state = makeZoneState({ p1: { deck: 3, hand: 1 } });
            const next = _cardsMoveToHand(state, "p1", [], "DECK", RULE);

            expect(next.playerZones).toEqual(state.playerZones);
            expect(next.instances).toEqual(state.instances);
        });
    });

    describe("guards", () => {
        it("throws for a subject with no instanceId", () => {
            state = makeZoneState({ p1: { deck: 3 } });
            const subject = { ...captureSnapshot(state, state.playerZones["p1"].deck[0]), instanceId: "" };
            expect(() => _cardsMoveToHand(state, "p1", [subject], "DECK", RULE)).toThrow(Error);
        });
        it("throws when the card is not in fromZone", () => {
            // validly in TRASH, so only the zone guard can trip for fromZone DECK
            const card = makeCharacterInstance({ controller: "p1", currentZone: "TRASH" });
            state = boardOf(card, makeCharacterInstance({ controller: "p1" }), makeCharacterInstance({ controller: "p2" }));
            expect(() => _cardsMoveToHand(state, "p1", snapshotsOf(state, [card.instanceId]), "DECK", RULE)).toThrow(Error);
        });
        it("throws when the card is in the other player's fromZone", () => {
            state = makeZoneState({ p1: { deck: 3 }, p2: { deck: 3 } });
            const p2Top = state.playerZones["p2"].deck[0];
            expect(() => _cardsMoveToHand(state, "p1", snapshotsOf(state, [p2Top]), "DECK", RULE)).toThrow(Error);
        });
        it("throws for DON", () => {
            // in its own fromZone, so only the class guard can trip
            const don = makeDonInstance({ controller: "p1", currentZone: "DON_DECK" });
            state = boardOf(don);
            expect(() => _cardsMoveToHand(state, "p1", snapshotsOf(state, [don.instanceId]), "DON_DECK", RULE)).toThrow(Error);
        });
        it("throws for a leader", () => {
            const leader = makeLeaderInstance({ controller: "p1" });
            state = boardOf(leader);
            expect(() => _cardsMoveToHand(state, "p1", snapshotsOf(state, [leader.instanceId]), "LEADER", RULE)).toThrow(Error);
        });
        it("throws when a later subject is invalid, after earlier ones were valid", () => {
            state = makeZoneState({ p1: { deck: 3 }, p2: { deck: 3 } });
            const ids = [state.playerZones["p1"].deck[0], state.playerZones["p2"].deck[0]];
            expect(() => _cardsMoveToHand(state, "p1", snapshotsOf(state, ids), "DECK", RULE)).toThrow(Error);
        });
    });
});

// ---------------------------------------------------------------------------
// DRAW
// ---------------------------------------------------------------------------
//
// Two levels here, each asserting a different promise:
//   pushDrawCards     the request: pushes one frame and touches nothing else
//   drawCards         the handler: the draw itself, and the result it reports
// The executor (pop order, binding) is covered in operator.test.ts.
//
// Deck-out is not asserted here. It belongs to the damage/rule-processing rework, and
// makeZoneState gives both players a deck so it does not fire by accident.

const RULE = { kind: "RULE" } as const;

describe("pushDrawCards", () => {
    it("pushes exactly one DRAW frame carrying its arguments", () => {
        state = makeZoneState();
        const next = pushDrawCards(state, "p1", "p1", 2, RULE);
        expect(next.operationStack).toEqual([drawFrame({ count: 2 })]);
    });
    it("carries bind onto the frame", () => {
        state = makeZoneState();
        const next = pushDrawCards(state, "p1", "p1", 2, RULE, "drawn");
        expect(next.operationStack).toEqual([drawFrame({ count: 2, bind: "drawn" })]);
    });
    it("never sets remaining, which only a replacement writes", () => {
        state = makeZoneState();
        const next = pushDrawCards(state, "p1", "p1", 2, RULE);
        expect(next.operationStack[0]).not.toHaveProperty("remaining");
    });
    it("still pushes a frame for a count of 0", () => {
        state = makeZoneState();
        const next = pushDrawCards(state, "p1", "p1", 0, RULE);
        expect(next.operationStack).toEqual([drawFrame({ count: 0 })]);
    });
    it("pushes on top of a frame already on the stack", () => {
        state = makeZoneState();
        let next = pushDrawCards(state, "p1", "p1", 1, RULE);
        next = pushDrawCards(next, "p2", "p2", 3, RULE);
        expect(next.operationStack).toEqual([drawFrame(), drawFrame({ playerId: "p2", count: 3 })]);
    });
    it("leaves every zone untouched", () => {
        state = makeZoneState({ p1: { deck: 5, hand: 2 } });
        const next = pushDrawCards(state, "p1", "p1", 3, RULE);
        expect(next.playerZones).toEqual(state.playerZones);
        expect(next.instances).toEqual(state.instances);
    });
});

describe("drawCards (handler)", () => {
    function run(frame: FrameOf<"DRAW">) {
        const out = drawCards(state, frame);
        assertValidGameState(out.state);
        return out;
    }

    describe("count against deck size", () => {
        it("draws the top card", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            const deck = state.playerZones["p1"].deck;
            const { state: next, result } = run(drawFrame({ count: 1 }));

            expectOnlyIn(next, deck[0], "p1", "HAND");
            expect(next.playerZones["p1"].deck).toEqual(deck.slice(1));
            expect(result).toEqual({ requested: snapshotsOf(state, [deck[0]]), applied: snapshotsOf(state, [deck[0]]) });
        });
        it("draws the top n cards, the most recent on top of the hand", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            const deck = state.playerZones["p1"].deck;
            const top = deck.slice(0, 3);
            const { state: next, result } = run(drawFrame({ count: 3 }));

            for (const id of top) expectOnlyIn(next, id, "p1", "HAND");
            expect(next.playerZones["p1"].hand).toEqual([...top].reverse());
            expect(next.playerZones["p1"].deck).toEqual(deck.slice(3));
            expect(result).toEqual({ requested: snapshotsOf(state, top), applied: snapshotsOf(state, top) });
        });
        it("draws the whole deck when count equals its size", () => {
            state = makeZoneState({ p1: { deck: 3 } });
            const deck = state.playerZones["p1"].deck;
            const { state: next, result } = run(drawFrame({ count: 3 }));

            expect(next.playerZones["p1"].deck).toEqual([]);
            expect(next.playerZones["p1"].hand).toEqual([...deck].reverse());
            expect(result).toEqual({ requested: snapshotsOf(state, deck), applied: snapshotsOf(state, deck) });
        });
        it("draws only what the deck holds when count exceeds it", () => {
            state = makeZoneState({ p1: { deck: 2 } });
            const deck = state.playerZones["p1"].deck;
            const { state: next, result } = run(drawFrame({ count: 5 }));

            expect(next.playerZones["p1"].deck).toEqual([]);
            expect(next.playerZones["p1"].hand).toEqual([...deck].reverse());
            // requested is what the deck could supply, not the number asked for
            expect(result).toEqual({ requested: snapshotsOf(state, deck), applied: snapshotsOf(state, deck) });
        });
        it("changes nothing and reports nothing for a count of 0", () => {
            state = makeZoneState({ p1: { deck: 5, hand: 2 } });
            const { state: next, result } = run(drawFrame({ count: 0 }));

            expect(next.playerZones).toEqual(state.playerZones);
            expect(next.instances).toEqual(state.instances);
            expect(result).toEqual({ requested: [], applied: [] });
        });
        it("changes nothing and reports nothing when the deck is empty", () => {
            state = makeZoneState({ p1: { deck: 0, hand: 2 } });
            const { state: next, result } = run(drawFrame({ count: 3 }));

            expect(next.playerZones).toEqual(state.playerZones);
            expect(next.instances).toEqual(state.instances);
            expect(result).toEqual({ requested: [], applied: [] });
        });
    });

    describe("who draws and what else is kept", () => {
        it("keeps the existing hand, in order, beneath the drawn cards", () => {
            state = makeZoneState({ p1: { deck: 5, hand: 2 } });
            const deck = state.playerZones["p1"].deck;
            const hand = state.playerZones["p1"].hand;
            const { state: next } = run(drawFrame({ count: 2 }));

            expect(next.playerZones["p1"].hand).toEqual([deck[1], deck[0], ...hand]);
        });
        it("draws for p2 without touching p1", () => {
            state = makeZoneState({ p1: { deck: 5, hand: 1 }, p2: { deck: 5, hand: 1 } });
            const p2Deck = state.playerZones["p2"].deck;
            const { state: next } = run(drawFrame({ playerId: "p2", count: 2 }));

            expect(next.playerZones["p1"]).toEqual(state.playerZones["p1"]);
            expectOnlyIn(next, p2Deck[0], "p2", "HAND");
            expectOnlyIn(next, p2Deck[1], "p2", "HAND");
            expect(next.playerZones["p2"].deck).toEqual(p2Deck.slice(2));
        });
    });

    describe("result", () => {
        it("reports snapshots captured before the move", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            const { result } = run(drawFrame({ count: 3 }));

            for (const snapshot of [...result.requested, ...result.applied]) {
                expect(snapshot.zoneAtCapture).toBe("DECK");
            }
        });
        it("reports cards in deck order, top first", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            const top = state.playerZones["p1"].deck.slice(0, 3);
            const { result } = run(drawFrame({ count: 3 }));

            expect(result.requested.map(s => s.instanceId)).toEqual(top);
            expect(result.applied.map(s => s.instanceId)).toEqual(top);
        });
    });

    // remaining is written only by a replacement, on the frame already on the stack.
    // requested always describes the original request; applied describes what happened.
    // remaining may be lower OR higher than count, so applied is not a subset of requested.
    describe("a frame modified by a replacement (remaining)", () => {
        it("requests the original count but draws only the remaining cards", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            const deck = state.playerZones["p1"].deck;
            const { state: next, result } = run(drawFrame({ count: 3, remaining: 1 }));

            expectOnlyIn(next, deck[0], "p1", "HAND");
            expect(next.playerZones["p1"].deck).toEqual(deck.slice(1));
            expect(result).toEqual({
                requested: snapshotsOf(state, deck.slice(0, 3)),
                applied: snapshotsOf(state, deck.slice(0, 1)),
            });
        });
        it("draws exactly the request when remaining equals count", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            const deck = state.playerZones["p1"].deck;
            const { state: next, result } = run(drawFrame({ count: 3, remaining: 3 }));

            expect(next.playerZones["p1"].deck).toEqual(deck.slice(3));
            expect(result).toEqual({
                requested: snapshotsOf(state, deck.slice(0, 3)),
                applied: snapshotsOf(state, deck.slice(0, 3)),
            });
        });
        it("draws nothing at remaining 0 but still reports what was requested", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            const deck = state.playerZones["p1"].deck;
            const { state: next, result } = run(drawFrame({ count: 3, remaining: 0 }));

            expect(next.playerZones).toEqual(state.playerZones);
            expect(result).toEqual({ requested: snapshotsOf(state, deck.slice(0, 3)), applied: [] });
        });
        it("draws the raised amount when remaining exceeds count, still reporting the original request", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            const deck = state.playerZones["p1"].deck;
            const { state: next, result } = run(drawFrame({ count: 2, remaining: 4 }));

            expect(next.playerZones["p1"].deck).toEqual(deck.slice(4));
            expect(next.playerZones["p1"].hand).toEqual([...deck.slice(0, 4)].reverse());
            expect(result).toEqual({
                requested: snapshotsOf(state, deck.slice(0, 2)),
                applied: snapshotsOf(state, deck.slice(0, 4)),
            });
        });
        it("draws only what the deck holds when a raised remaining exceeds it", () => {
            state = makeZoneState({ p1: { deck: 3 } });
            const deck = state.playerZones["p1"].deck;
            const { state: next, result } = run(drawFrame({ count: 2, remaining: 5 }));

            expect(next.playerZones["p1"].deck).toEqual([]);
            expect(result).toEqual({
                requested: snapshotsOf(state, deck.slice(0, 2)),
                applied: snapshotsOf(state, deck),
            });
        });
    });

    describe("invalid frames", () => {
        it("throws for a player that does not exist", () => {
            state = makeZoneState();
            expect(() => drawCards(state, drawFrame({ playerId: "p3" }))).toThrow(Error);
        });
        // slice(0, -1) is "all but the last", so an unvalidated negative count draws
        // most of the deck.
        it("throws for a negative count", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            expect(() => drawCards(state, drawFrame({ count: -1 }))).toThrow(Error);
        });
        it("throws for a negative count even when remaining is set", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            expect(() => drawCards(state, drawFrame({ count: -1, remaining: 2 }))).toThrow(Error);
        });
        it("throws for a negative remaining", () => {
            state = makeZoneState({ p1: { deck: 5 } });
            expect(() => drawCards(state, drawFrame({ count: 3, remaining: -1 }))).toThrow(Error);
        });
        // Non-integers slip past a sign check and slice quietly: NaN slices to [] (a
        // silent no-op), 1.5 truncates to 1, Infinity draws the whole deck.
        it.each([NaN, 1.5, Infinity])("throws for a count of %s", (count) => {
            state = makeZoneState({ p1: { deck: 5 } });
            expect(() => drawCards(state, drawFrame({ count }))).toThrow(Error);
        });
        it.each([NaN, 1.5, Infinity])("throws for a remaining of %s", (remaining) => {
            state = makeZoneState({ p1: { deck: 5 } });
            expect(() => drawCards(state, drawFrame({ count: 3, remaining }))).toThrow(Error);
        });
    });


    // requester is who asked; playerId is whose deck. Outside an effect a player only
    // ever draws for themself, so a mismatch is an engine bug. Run through the executor,
    // so these hold wherever the check lives (handler or executeOperation).
    describe("requester against playerId", () => {
        const execute = (frame: FrameOf<"DRAW">) => executeOperation(pushOperationFrame(state, frame));

        it.each(NON_EFFECT_CAUSES)("throws when one player requests another's draw under $kind", (cause) => {
            state = makeZoneState({ p1: { deck: 5 }, p2: { deck: 5 } });
            expect(() => execute(drawFrame({ requester: "p1", playerId: "p2", count: 1, cause }))).toThrow(Error);
        });
        it.each(NON_EFFECT_CAUSES)("draws from the requester's own deck under $kind", (cause) => {
            state = makeZoneState({ p1: { deck: 5 }, p2: { deck: 5 } });
            const top = state.playerZones["p2"].deck[0];
            const next = execute(drawFrame({ requester: "p2", playerId: "p2", count: 1, cause }));

            expectOnlyIn(next, top, "p2", "HAND");
        });
        it("lets an effect make another player draw from their own deck", () => {
            state = makeZoneState({ p1: { deck: 5, hand: 1 }, p2: { deck: 5 } });
            const top = state.playerZones["p2"].deck.slice(0, 2);
            const next = execute(drawFrame({ requester: "p1", playerId: "p2", count: 2, cause: EFFECT_CAUSE }));

            for (const id of top) expectOnlyIn(next, id, "p2", "HAND");
            expect(next.playerZones["p1"]).toEqual(state.playerZones["p1"]);
        });
        it("lets an effect draw for its own requester", () => {
            state = makeZoneState({ p1: { deck: 5 }, p2: { deck: 5 } });
            const top = state.playerZones["p1"].deck[0];
            const next = execute(drawFrame({ requester: "p1", playerId: "p1", count: 1, cause: EFFECT_CAUSE }));

            expectOnlyIn(next, top, "p1", "HAND");
        });
    });

    // drawCards reads the top ids of the deck and captures them through captureTargets
    // (class, zone, duplicates). A legal board never fails these checks, so each board
    // here breaks exactly one, at a chosen depth. Only the ids actually read are
    // validated: the top frame.count ids always (requested), and the top `remaining`
    // ids when remaining raises the move. A bad card below both is never read.
    //
    // These assert that the operation throws, not which check fires. Where the bad card
    // is also moved, later code backstops capture (moveCard for a wrong zone,
    // _cardsMoveToHand for DON or a leader). "remaining stops short" is the case where
    // the card is read but never moved, so only capture can catch it.
    describe("validating the cards it reads", () => {
        const deckCard = (controller: PlayerId) => makeCharacterInstance({ controller, currentZone: "DECK" });
        const CORRUPTIONS: { label: string; corruption: (at: number) => SourceCorruption }[] = [
            { label: "a DON in the deck", corruption: at => ({ kind: "INTRUDER", at, make: c => makeDonInstance({ controller: c, currentZone: "DECK" }) }) },
            { label: "a leader in the deck", corruption: at => ({ kind: "INTRUDER", at, make: c => ({ ...makeLeaderInstance({ controller: c }), currentZone: "DECK" }) }) },
            { label: "a card whose instance names another zone", corruption: at => ({ kind: "WRONG_ZONE", at, zone: "TRASH" }) },
            { label: "the same id twice", corruption: at => ({ kind: "DUPLICATE", at }) },
        ];
        const execute = (s: GameState, frame: FrameOf<"DRAW">) => executeOperation(pushOperationFrame(s, frame));

        describe.each(CORRUPTIONS)("with $label", ({ corruption }) => {
            const board = (at: number) => makeCorruptSourceBoard("deck", deckCard, corruption(at));

            it("throws when it sits near the top of the deck", () => {
                // A duplicate needs an id above it, so the shallowest depth is 1.
                expect(() => execute(board(1), drawFrame({ count: 2 }))).toThrow(Error);
            });
            it("throws when it is the last card the count reaches", () => {
                expect(() => execute(board(2), drawFrame({ count: 3 }))).toThrow(Error);
            });
            it("does not throw when it sits just below the count", () => {
                const s = board(3);
                const top = s.playerZones["p1"].deck.slice(0, 3);
                const next = execute(s, drawFrame({ count: 3 }));

                expect(next.playerZones["p1"].hand).toEqual(expect.arrayContaining(top));
            });
            it("throws when the original count reaches it, even though remaining stops short", () => {
                expect(() => execute(board(2), drawFrame({ count: 3, remaining: 1 }))).toThrow(Error);
            });
            it("throws when a raised remaining reaches it, even though the original count stops short", () => {
                expect(() => execute(board(2), drawFrame({ count: 1, remaining: 3 }))).toThrow(Error);
            });
            it("does not throw when it sits below both count and remaining", () => {
                const s = board(3);
                const top = s.playerZones["p1"].deck.slice(0, 2);
                const next = execute(s, drawFrame({ count: 1, remaining: 2 }));

                expect(next.playerZones["p1"].hand).toEqual(expect.arrayContaining(top));
            });
            it("does not throw for a count of 0", () => {
                expect(() => execute(board(1), drawFrame({ count: 0 }))).not.toThrow();
            });
        });
    });

    // Asserted on signal type only; signal contents are still changing. Order between
    // signals is free; what matters is that both land after the move.
    describe("signals", () => {
        it.todo("emits CARDS_DRAWN and CARDS_SENT_TO_HAND, both after the move");
        it.todo("emits no signals when applied is empty (count 0, empty deck, remaining 0)");
    });
});
