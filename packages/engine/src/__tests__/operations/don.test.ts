import { describe, it, expect, beforeEach } from "vitest";
import type { GameState } from "../../types/state";
import type { FrameOf } from "../../types";
import {
    donAdd,
    pushDonAdd,
    donRest,
    pushDonRest,
    donSetActive,
    pushDonSetActive,
    donAttach,
    donDetach,
    donReturn,
    pushDonReturn,
    donRefresh,
} from "../../game/operations/zones/don";
import { InvalidActionError } from "../../errors";
import {
    createTestState, donAddFrame, donRestFrame, donReturnFrame, donSetActiveFrame, expectOnlyIn, makeCharacterInstance, makeDonInstance, makeLeaderInstance, makeZoneState,
    resetIds, snapshotsOf, zonesFromInstances,
} from "../helpers";
import { assertValidGameState } from "../invariants";

let state!: GameState;

beforeEach(() => {
    resetIds();
    state = createTestState();
});

// ---------------------------------------------------------------------------
// DON_ADD
// ---------------------------------------------------------------------------
//
// Two levels here, each asserting a different promise:
//   pushDonAdd  the request: pushes one frame and touches nothing else
//   donAdd      the handler: the move itself, and the result it reports
// The executor (pop order, binding) is covered in operator.test.ts. When DON is added
// during the game (1 on the first turn, 2 after, after the draw) is the phase's
// contract, not this operation's.
//
// Every count case runs for both destinations: `rested` decides the zone AND the
// instance's rested flag, and assertValidGameState checks the two agree.

const RULE = { kind: "RULE" } as const;
const DESTINATIONS = [
    { rested: false, zone: "DON_ACTIVE", key: "donActive", other: "donRested" },
    { rested: true, zone: "DON_RESTED", key: "donRested", other: "donActive" },
] as const;

describe("pushDonAdd", () => {
    it.each([false, true])("pushes exactly one DON_ADD frame carrying its arguments (rested: %s)", (rested) => {
        state = makeZoneState({ p1: { donDeck: 10 } });
        const next = pushDonAdd(state, "p1", 2, rested, RULE);
        expect(next.operationStack).toEqual([donAddFrame({ count: 2, rested })]);
    });
    it("carries bind onto the frame", () => {
        state = makeZoneState({ p1: { donDeck: 10 } });
        const next = pushDonAdd(state, "p1", 2, false, RULE, "added");
        expect(next.operationStack).toEqual([donAddFrame({ count: 2, bind: "added" })]);
    });
    it("never sets remaining, which only a replacement writes", () => {
        state = makeZoneState({ p1: { donDeck: 10 } });
        const next = pushDonAdd(state, "p1", 2, false, RULE);
        expect(next.operationStack[0]).not.toHaveProperty("remaining");
    });
    it("still pushes a frame for a count of 0", () => {
        state = makeZoneState({ p1: { donDeck: 10 } });
        const next = pushDonAdd(state, "p1", 0, false, RULE);
        expect(next.operationStack).toEqual([donAddFrame({ count: 0 })]);
    });
    it("pushes on top of a frame already on the stack", () => {
        state = makeZoneState({ p1: { donDeck: 10 }, p2: { donDeck: 10 } });
        let next = pushDonAdd(state, "p1", 1, false, RULE);
        next = pushDonAdd(next, "p2", 2, true, RULE);
        expect(next.operationStack).toEqual([donAddFrame(), donAddFrame({ playerId: "p2", count: 2, rested: true })]);
    });
    it("leaves every zone untouched", () => {
        state = makeZoneState({ p1: { donDeck: 8, donActive: 1, donRested: 1 } });
        const next = pushDonAdd(state, "p1", 2, false, RULE);
        expect(next.playerZones).toEqual(state.playerZones);
        expect(next.instances).toEqual(state.instances);
    });
});

describe("donAdd (handler)", () => {
    function run(frame: FrameOf<"DON_ADD">) {
        const out = donAdd(state, frame);
        assertValidGameState(out.state);
        return out;
    }

    describe.each(DESTINATIONS)("count against DON deck size (rested: $rested)", ({ rested, zone, key }) => {
        it("adds the top DON", () => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            const donDeck = state.playerZones["p1"].donDeck;
            const { state: next, result } = run(donAddFrame({ count: 1, rested }));

            expectOnlyIn(next, donDeck[0], "p1", zone);
            expect(next.playerZones["p1"].donDeck).toEqual(donDeck.slice(1));
            expect(result).toEqual({ requested: snapshotsOf(state, [donDeck[0]]), applied: snapshotsOf(state, [donDeck[0]]) });
        });
        it("adds the top n DON, the last added on top", () => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            const donDeck = state.playerZones["p1"].donDeck;
            const top = donDeck.slice(0, 2);
            const { state: next, result } = run(donAddFrame({ count: 2, rested }));

            for (const id of top) expectOnlyIn(next, id, "p1", zone);
            expect(next.playerZones["p1"][key]).toEqual([...top].reverse());
            expect(next.playerZones["p1"].donDeck).toEqual(donDeck.slice(2));
            expect(result).toEqual({ requested: snapshotsOf(state, top), applied: snapshotsOf(state, top) });
        });
        it("adds the whole DON deck when count equals its size", () => {
            state = makeZoneState({ p1: { donDeck: 3 } });
            const donDeck = state.playerZones["p1"].donDeck;
            const { state: next, result } = run(donAddFrame({ count: 3, rested }));

            expect(next.playerZones["p1"].donDeck).toEqual([]);
            expect(next.playerZones["p1"][key]).toEqual([...donDeck].reverse());
            expect(result).toEqual({ requested: snapshotsOf(state, donDeck), applied: snapshotsOf(state, donDeck) });
        });
        it("adds only what the DON deck holds when count exceeds it", () => {
            state = makeZoneState({ p1: { donDeck: 2 } });
            const donDeck = state.playerZones["p1"].donDeck;
            const { state: next, result } = run(donAddFrame({ count: 5, rested }));

            expect(next.playerZones["p1"].donDeck).toEqual([]);
            expect(next.playerZones["p1"][key]).toEqual([...donDeck].reverse());
            // requested is what the DON deck could supply, not the number asked for
            expect(result).toEqual({ requested: snapshotsOf(state, donDeck), applied: snapshotsOf(state, donDeck) });
        });
        it("changes nothing and reports nothing for a count of 0", () => {
            state = makeZoneState({ p1: { donDeck: 10, donActive: 1, donRested: 1 } });
            const { state: next, result } = run(donAddFrame({ count: 0, rested }));

            expect(next.playerZones).toEqual(state.playerZones);
            expect(next.instances).toEqual(state.instances);
            expect(result).toEqual({ requested: [], applied: [] });
        });
        it("changes nothing and reports nothing when the DON deck is empty", () => {
            state = makeZoneState({ p1: { donDeck: 0, donActive: 1, donRested: 1 } });
            const { state: next, result } = run(donAddFrame({ count: 2, rested }));

            expect(next.playerZones).toEqual(state.playerZones);
            expect(next.instances).toEqual(state.instances);
            expect(result).toEqual({ requested: [], applied: [] });
        });
    });

    describe.each(DESTINATIONS)("destination (rested: $rested)", ({ rested, key, other }) => {
        it("sets each added DON's rested flag to match the destination", () => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            const top = state.playerZones["p1"].donDeck.slice(0, 3);
            const { state: next } = run(donAddFrame({ count: 3, rested }));

            for (const id of top) expect(next.instances[id]).toMatchObject({ rested });
        });
        it("keeps the DON already in the destination, in order, beneath the added DON", () => {
            state = makeZoneState({ p1: { donDeck: 10, donActive: 2, donRested: 2 } });
            const donDeck = state.playerZones["p1"].donDeck;
            const existing = state.playerZones["p1"][key];
            const { state: next } = run(donAddFrame({ count: 2, rested }));

            expect(next.playerZones["p1"][key]).toEqual([donDeck[1], donDeck[0], ...existing]);
        });
        it("leaves the other DON zone untouched", () => {
            state = makeZoneState({ p1: { donDeck: 10, donActive: 2, donRested: 2 } });
            const { state: next } = run(donAddFrame({ count: 2, rested }));

            expect(next.playerZones["p1"][other]).toEqual(state.playerZones["p1"][other]);
            for (const id of state.playerZones["p1"][other]) expect(next.instances[id]).toEqual(state.instances[id]);
        });
    });

    describe("who adds and what else is kept", () => {
        it("adds for p2 without touching p1", () => {
            state = makeZoneState({ p1: { donDeck: 10, donActive: 1 }, p2: { donDeck: 10, donActive: 1 } });
            const p2DonDeck = state.playerZones["p2"].donDeck;
            const { state: next } = run(donAddFrame({ playerId: "p2", count: 2 }));

            expect(next.playerZones["p1"]).toEqual(state.playerZones["p1"]);
            expectOnlyIn(next, p2DonDeck[0], "p2", "DON_ACTIVE");
            expectOnlyIn(next, p2DonDeck[1], "p2", "DON_ACTIVE");
            expect(next.playerZones["p2"].donDeck).toEqual(p2DonDeck.slice(2));
        });
        it("leaves the main deck and hand untouched", () => {
            state = makeZoneState({ p1: { deck: 5, hand: 2, donDeck: 10 } });
            const { state: next } = run(donAddFrame({ count: 2 }));

            expect(next.playerZones["p1"].deck).toEqual(state.playerZones["p1"].deck);
            expect(next.playerZones["p1"].hand).toEqual(state.playerZones["p1"].hand);
        });
    });

    describe("result", () => {
        it.each([false, true])("reports snapshots captured before the move (rested: %s)", (rested) => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            const { result } = run(donAddFrame({ count: 3, rested }));

            for (const snapshot of [...result.requested, ...result.applied]) {
                expect(snapshot).toMatchObject({ zoneAtCapture: "DON_DECK", rested: false });
            }
        });
        it("reports DON in DON deck order, top first", () => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            const top = state.playerZones["p1"].donDeck.slice(0, 3);
            const { result } = run(donAddFrame({ count: 3 }));

            expect(result.requested.map(s => s.instanceId)).toEqual(top);
            expect(result.applied.map(s => s.instanceId)).toEqual(top);
        });
    });

    // remaining is written only by a replacement, on the frame already on the stack.
    // requested always describes the original request; applied describes what happened.
    // remaining may be lower OR higher than count, so applied is not a subset of requested.
    describe("a frame modified by a replacement (remaining)", () => {
        it("requests the original count but adds only the remaining DON", () => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            const donDeck = state.playerZones["p1"].donDeck;
            const { state: next, result } = run(donAddFrame({ count: 3, remaining: 1 }));

            expectOnlyIn(next, donDeck[0], "p1", "DON_ACTIVE");
            expect(next.playerZones["p1"].donDeck).toEqual(donDeck.slice(1));
            expect(result).toEqual({
                requested: snapshotsOf(state, donDeck.slice(0, 3)),
                applied: snapshotsOf(state, donDeck.slice(0, 1)),
            });
        });
        it("adds exactly the request when remaining equals count", () => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            const donDeck = state.playerZones["p1"].donDeck;
            const { state: next, result } = run(donAddFrame({ count: 3, remaining: 3 }));

            expect(next.playerZones["p1"].donDeck).toEqual(donDeck.slice(3));
            expect(result).toEqual({
                requested: snapshotsOf(state, donDeck.slice(0, 3)),
                applied: snapshotsOf(state, donDeck.slice(0, 3)),
            });
        });
        it("adds nothing at remaining 0 but still reports what was requested", () => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            const donDeck = state.playerZones["p1"].donDeck;
            const { state: next, result } = run(donAddFrame({ count: 3, remaining: 0 }));

            expect(next.playerZones).toEqual(state.playerZones);
            expect(result).toEqual({ requested: snapshotsOf(state, donDeck.slice(0, 3)), applied: [] });
        });
        it("adds the raised amount when remaining exceeds count, still reporting the original request", () => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            const donDeck = state.playerZones["p1"].donDeck;
            const { state: next, result } = run(donAddFrame({ count: 2, remaining: 4 }));

            expect(next.playerZones["p1"].donDeck).toEqual(donDeck.slice(4));
            expect(next.playerZones["p1"].donActive).toEqual([...donDeck.slice(0, 4)].reverse());
            expect(result).toEqual({
                requested: snapshotsOf(state, donDeck.slice(0, 2)),
                applied: snapshotsOf(state, donDeck.slice(0, 4)),
            });
        });
        it("adds only what the DON deck holds when a raised remaining exceeds it", () => {
            state = makeZoneState({ p1: { donDeck: 3 } });
            const donDeck = state.playerZones["p1"].donDeck;
            const { state: next, result } = run(donAddFrame({ count: 2, remaining: 5 }));

            expect(next.playerZones["p1"].donDeck).toEqual([]);
            expect(result).toEqual({
                requested: snapshotsOf(state, donDeck.slice(0, 2)),
                applied: snapshotsOf(state, donDeck),
            });
        });
    });

    describe("invalid frames", () => {
        it("throws for a player that does not exist", () => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            expect(() => donAdd(state, donAddFrame({ playerId: "p3" }))).toThrow(Error);
        });
        it("throws for a negative count", () => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            expect(() => donAdd(state, donAddFrame({ count: -1 }))).toThrow(Error);
        });
        it("throws for a negative count even when remaining is set", () => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            expect(() => donAdd(state, donAddFrame({ count: -1, remaining: 2 }))).toThrow(Error);
        });
        it("throws for a negative remaining", () => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            expect(() => donAdd(state, donAddFrame({ count: 3, remaining: -1 }))).toThrow(Error);
        });
        it.each([NaN, 1.5, Infinity])("throws for a count of %s", (count) => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            expect(() => donAdd(state, donAddFrame({ count }))).toThrow(Error);
        });
        it.each([NaN, 1.5, Infinity])("throws for a remaining of %s", (remaining) => {
            state = makeZoneState({ p1: { donDeck: 10 } });
            expect(() => donAdd(state, donAddFrame({ count: 3, remaining }))).toThrow(Error);
        });
    });

    // Asserted on signal type only; signal contents are still changing.
    describe("signals", () => {
        it.todo("emits DON_ADDED after the move");
        it.todo("emits no signals when applied is empty (count 0, empty DON deck, remaining 0)");
    });
});

// ---------------------------------------------------------------------------
// DON_REST
// ---------------------------------------------------------------------------
//
// Two levels here, each asserting a different promise:
//   pushDonRest  the request: pushes one frame and touches nothing else
//   donRest      the handler: the move itself, and the result it reports
// The executor (pop order, binding) is covered in operator.test.ts.
//
// Unlike DRAW and DON_ADD, the count is EXACT: asking to rest more DON than are active
// throws instead of resting what exists. A rest is a payment or a targeted action, so
// whether it can be paid is checked before the push; a frame that cannot be paid is a
// bug upstream.

describe("pushDonRest", () => {
    const RULE = { kind: "RULE" } as const;

    it("pushes exactly one DON_REST frame carrying its arguments", () => {
        state = makeZoneState({ p1: { donActive: 5 } });
        const next = pushDonRest(state, "p1", 2, RULE);
        expect(next.operationStack).toEqual([donRestFrame({ count: 2 })]);
    });
    it("carries bind onto the frame", () => {
        state = makeZoneState({ p1: { donActive: 5 } });
        const next = pushDonRest(state, "p1", 2, RULE, "rested");
        expect(next.operationStack).toEqual([donRestFrame({ count: 2, bind: "rested" })]);
    });
    it("never sets remaining, which only a replacement writes", () => {
        state = makeZoneState({ p1: { donActive: 5 } });
        const next = pushDonRest(state, "p1", 2, RULE);
        expect(next.operationStack[0]).not.toHaveProperty("remaining");
    });
    it("still pushes a frame for a count of 0", () => {
        state = makeZoneState({ p1: { donActive: 5 } });
        const next = pushDonRest(state, "p1", 0, RULE);
        expect(next.operationStack).toEqual([donRestFrame({ count: 0 })]);
    });
    it("pushes on top of a frame already on the stack", () => {
        state = makeZoneState({ p1: { donActive: 5 }, p2: { donActive: 5 } });
        let next = pushDonRest(state, "p1", 1, RULE);
        next = pushDonRest(next, "p2", 2, RULE);
        expect(next.operationStack).toEqual([donRestFrame(), donRestFrame({ playerId: "p2", count: 2 })]);
    });
    it("leaves every zone untouched", () => {
        state = makeZoneState({ p1: { donDeck: 3, donActive: 4, donRested: 1 } });
        const next = pushDonRest(state, "p1", 2, RULE);
        expect(next.playerZones).toEqual(state.playerZones);
        expect(next.instances).toEqual(state.instances);
    });
});

describe("donRest (handler)", () => {
    function run(frame: FrameOf<"DON_REST">) {
        const out = donRest(state, frame);
        assertValidGameState(out.state);
        return out;
    }

    describe("count against active DON", () => {
        it("rests the top active DON", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            const active = state.playerZones["p1"].donActive;
            const { state: next, result } = run(donRestFrame({ count: 1 }));

            expectOnlyIn(next, active[0], "p1", "DON_RESTED");
            expect(next.playerZones["p1"].donActive).toEqual(active.slice(1));
            expect(result).toEqual({ requested: snapshotsOf(state, [active[0]]), applied: snapshotsOf(state, [active[0]]) });
        });
        it("rests the top n active DON, the last rested on top", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            const active = state.playerZones["p1"].donActive;
            const top = active.slice(0, 3);
            const { state: next, result } = run(donRestFrame({ count: 3 }));

            for (const id of top) expectOnlyIn(next, id, "p1", "DON_RESTED");
            expect(next.playerZones["p1"].donRested).toEqual([...top].reverse());
            expect(next.playerZones["p1"].donActive).toEqual(active.slice(3));
            expect(result).toEqual({ requested: snapshotsOf(state, top), applied: snapshotsOf(state, top) });
        });
        it("rests every active DON when count equals the active count", () => {
            state = makeZoneState({ p1: { donActive: 3 } });
            const active = state.playerZones["p1"].donActive;
            const { state: next, result } = run(donRestFrame({ count: 3 }));

            expect(next.playerZones["p1"].donActive).toEqual([]);
            expect(next.playerZones["p1"].donRested).toEqual([...active].reverse());
            expect(result).toEqual({ requested: snapshotsOf(state, active), applied: snapshotsOf(state, active) });
        });
        it("throws when count exceeds the active DON", () => {
            state = makeZoneState({ p1: { donActive: 2 } });
            expect(() => donRest(state, donRestFrame({ count: 3 }))).toThrow(Error);
        });
        it("throws when no DON are active and count is positive", () => {
            state = makeZoneState({ p1: { donActive: 0, donRested: 2 } });
            expect(() => donRest(state, donRestFrame({ count: 1 }))).toThrow(Error);
        });
        it("changes nothing and reports nothing for a count of 0", () => {
            state = makeZoneState({ p1: { donActive: 3, donRested: 1 } });
            const { state: next, result } = run(donRestFrame({ count: 0 }));

            expect(next.playerZones).toEqual(state.playerZones);
            expect(next.instances).toEqual(state.instances);
            expect(result).toEqual({ requested: [], applied: [] });
        });
        it("changes nothing and reports nothing for a count of 0 with no DON active", () => {
            state = makeZoneState({ p1: { donActive: 0, donRested: 1 } });
            const { state: next, result } = run(donRestFrame({ count: 0 }));

            expect(next.playerZones).toEqual(state.playerZones);
            expect(result).toEqual({ requested: [], applied: [] });
        });
    });

    describe("destination", () => {
        it("flags each rested DON as rested", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            const top = state.playerZones["p1"].donActive.slice(0, 3);
            const { state: next } = run(donRestFrame({ count: 3 }));

            for (const id of top) expect(next.instances[id]).toMatchObject({ rested: true });
        });
        it("keeps the DON already rested, in order, beneath the newly rested DON", () => {
            state = makeZoneState({ p1: { donActive: 4, donRested: 2 } });
            const active = state.playerZones["p1"].donActive;
            const rested = state.playerZones["p1"].donRested;
            const { state: next } = run(donRestFrame({ count: 2 }));

            expect(next.playerZones["p1"].donRested).toEqual([active[1], active[0], ...rested]);
        });
        it("leaves the DON that stay active untouched and in order", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            const active = state.playerZones["p1"].donActive;
            const { state: next } = run(donRestFrame({ count: 2 }));

            expect(next.playerZones["p1"].donActive).toEqual(active.slice(2));
            for (const id of active.slice(2)) expect(next.instances[id]).toEqual(state.instances[id]);
        });
        it("leaves the DON deck untouched", () => {
            state = makeZoneState({ p1: { donDeck: 5, donActive: 3 } });
            const { state: next } = run(donRestFrame({ count: 2 }));

            expect(next.playerZones["p1"].donDeck).toEqual(state.playerZones["p1"].donDeck);
        });
    });

    describe("who rests and what else is kept", () => {
        it("rests for p2 without touching p1", () => {
            state = makeZoneState({ p1: { donActive: 3, donRested: 1 }, p2: { donActive: 3 } });
            const p2Active = state.playerZones["p2"].donActive;
            const { state: next } = run(donRestFrame({ playerId: "p2", count: 2 }));

            expect(next.playerZones["p1"]).toEqual(state.playerZones["p1"]);
            expectOnlyIn(next, p2Active[0], "p2", "DON_RESTED");
            expectOnlyIn(next, p2Active[1], "p2", "DON_RESTED");
            expect(next.playerZones["p2"].donActive).toEqual(p2Active.slice(2));
        });
        it("never touches DON attached to a card, which are not in DON_ACTIVE", () => {
            const base = makeCharacterInstance({ controller: "p1", currentZone: "CHARACTERS" });
            const attached = { ...makeDonInstance({ controller: "p1" }), currentZone: null, attachedTo: base.instanceId };
            const character = { ...base, attachedDon: [attached.instanceId] };
            const active = [makeDonInstance({ controller: "p1", currentZone: "DON_ACTIVE" })];
            const decks = [makeCharacterInstance({ controller: "p1" }), makeCharacterInstance({ controller: "p2" })];
            const instances = [character, attached, ...active, ...decks];
            state = createTestState(
                ["p1", "p2"],
                Object.fromEntries(instances.map(instance => [instance.instanceId, instance])),
                zonesFromInstances(instances),
            );
            const { state: next } = run(donRestFrame({ count: 1 }));

            expect(next.instances[attached.instanceId]).toEqual(state.instances[attached.instanceId]);
            expect(next.instances[character.instanceId]).toEqual(state.instances[character.instanceId]);
        });
    });

    describe("result", () => {
        it("reports snapshots captured before the move", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            const { result } = run(donRestFrame({ count: 3 }));

            for (const snapshot of [...result.requested, ...result.applied]) {
                expect(snapshot).toMatchObject({ zoneAtCapture: "DON_ACTIVE", rested: false });
            }
        });
        it("reports DON in active-zone order, top first", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            const top = state.playerZones["p1"].donActive.slice(0, 3);
            const { result } = run(donRestFrame({ count: 3 }));

            expect(result.requested.map(s => s.instanceId)).toEqual(top);
            expect(result.applied.map(s => s.instanceId)).toEqual(top);
        });
    });

    // remaining is written only by a replacement, on the frame already on the stack.
    // requested always describes the original request; applied describes what happened.
    // The exact-count rule applies to both: neither may exceed the active DON.
    describe("a frame modified by a replacement (remaining)", () => {
        it("requests the original count but rests only the remaining DON", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            const active = state.playerZones["p1"].donActive;
            const { state: next, result } = run(donRestFrame({ count: 3, remaining: 1 }));

            expectOnlyIn(next, active[0], "p1", "DON_RESTED");
            expect(next.playerZones["p1"].donActive).toEqual(active.slice(1));
            expect(result).toEqual({
                requested: snapshotsOf(state, active.slice(0, 3)),
                applied: snapshotsOf(state, active.slice(0, 1)),
            });
        });
        it("rests exactly the request when remaining equals count", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            const active = state.playerZones["p1"].donActive;
            const { state: next, result } = run(donRestFrame({ count: 3, remaining: 3 }));

            expect(next.playerZones["p1"].donActive).toEqual(active.slice(3));
            expect(result).toEqual({
                requested: snapshotsOf(state, active.slice(0, 3)),
                applied: snapshotsOf(state, active.slice(0, 3)),
            });
        });
        it("rests nothing at remaining 0 but still reports what was requested", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            const active = state.playerZones["p1"].donActive;
            const { state: next, result } = run(donRestFrame({ count: 3, remaining: 0 }));

            expect(next.playerZones).toEqual(state.playerZones);
            expect(result).toEqual({ requested: snapshotsOf(state, active.slice(0, 3)), applied: [] });
        });
        it("rests the raised amount when remaining exceeds count, still reporting the original request", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            const active = state.playerZones["p1"].donActive;
            const { state: next, result } = run(donRestFrame({ count: 2, remaining: 4 }));

            expect(next.playerZones["p1"].donActive).toEqual(active.slice(4));
            expect(next.playerZones["p1"].donRested).toEqual([...active.slice(0, 4)].reverse());
            expect(result).toEqual({
                requested: snapshotsOf(state, active.slice(0, 2)),
                applied: snapshotsOf(state, active.slice(0, 4)),
            });
        });
        it("throws when a raised remaining exceeds the active DON", () => {
            state = makeZoneState({ p1: { donActive: 3 } });
            expect(() => donRest(state, donRestFrame({ count: 2, remaining: 5 }))).toThrow(Error);
        });
        // The original request was already unpayable; a replacement lowering it does
        // not make the frame valid after the fact.
        it("throws when count exceeds the active DON even if remaining fits", () => {
            state = makeZoneState({ p1: { donActive: 2 } });
            expect(() => donRest(state, donRestFrame({ count: 3, remaining: 1 }))).toThrow(Error);
        });
    });

    describe("invalid frames", () => {
        it("throws for a player that does not exist", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            expect(() => donRest(state, donRestFrame({ playerId: "p3" }))).toThrow(Error);
        });
        it("throws for a negative count", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            expect(() => donRest(state, donRestFrame({ count: -1 }))).toThrow(Error);
        });
        it("throws for a negative count even when remaining is set", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            expect(() => donRest(state, donRestFrame({ count: -1, remaining: 2 }))).toThrow(Error);
        });
        it("throws for a negative remaining", () => {
            state = makeZoneState({ p1: { donActive: 5 } });
            expect(() => donRest(state, donRestFrame({ count: 3, remaining: -1 }))).toThrow(Error);
        });
        it.each([NaN, 1.5, Infinity])("throws for a count of %s", (count) => {
            state = makeZoneState({ p1: { donActive: 5 } });
            expect(() => donRest(state, donRestFrame({ count }))).toThrow(Error);
        });
        it.each([NaN, 1.5, Infinity])("throws for a remaining of %s", (remaining) => {
            state = makeZoneState({ p1: { donActive: 5 } });
            expect(() => donRest(state, donRestFrame({ count: 3, remaining }))).toThrow(Error);
        });
    });

    // Asserted on signal type only; signal contents are still changing.
    describe("signals", () => {
        it.todo("emits DON_RESTED after the move");
        it.todo("emits no signals when applied is empty (count 0, remaining 0)");
    });
});

// ---------------------------------------------------------------------------
// DON_SET_ACTIVE
// ---------------------------------------------------------------------------
//
// Two levels here, each asserting a different promise:
//   pushDonSetActive  the request: pushes one frame and touches nothing else
//   donSetActive      the handler: the move itself, and the result it reports
// The executor (pop order, binding) is covered in operator.test.ts.
//
// Like DON_REST, the count is EXACT: asking to set more DON active than are rested
// throws instead of setting what exists. Availability is checked before the push; a
// frame that asks for more is a bug upstream.

describe("pushDonSetActive", () => {
    const RULE = { kind: "RULE" } as const;

    it("pushes exactly one DON_SET_ACTIVE frame carrying its arguments", () => {
        state = makeZoneState({ p1: { donRested: 5 } });
        const next = pushDonSetActive(state, "p1", 2, RULE);
        expect(next.operationStack).toEqual([donSetActiveFrame({ count: 2 })]);
    });
    it("carries bind onto the frame", () => {
        state = makeZoneState({ p1: { donRested: 5 } });
        const next = pushDonSetActive(state, "p1", 2, RULE, "stood");
        expect(next.operationStack).toEqual([donSetActiveFrame({ count: 2, bind: "stood" })]);
    });
    it("never sets remaining, which only a replacement writes", () => {
        state = makeZoneState({ p1: { donRested: 5 } });
        const next = pushDonSetActive(state, "p1", 2, RULE);
        expect(next.operationStack[0]).not.toHaveProperty("remaining");
    });
    it("still pushes a frame for a count of 0", () => {
        state = makeZoneState({ p1: { donRested: 5 } });
        const next = pushDonSetActive(state, "p1", 0, RULE);
        expect(next.operationStack).toEqual([donSetActiveFrame({ count: 0 })]);
    });
    it("pushes on top of a frame already on the stack", () => {
        state = makeZoneState({ p1: { donRested: 5 }, p2: { donRested: 5 } });
        let next = pushDonSetActive(state, "p1", 1, RULE);
        next = pushDonSetActive(next, "p2", 2, RULE);
        expect(next.operationStack).toEqual([donSetActiveFrame(), donSetActiveFrame({ playerId: "p2", count: 2 })]);
    });
    it("leaves every zone untouched", () => {
        state = makeZoneState({ p1: { donDeck: 3, donActive: 1, donRested: 4 } });
        const next = pushDonSetActive(state, "p1", 2, RULE);
        expect(next.playerZones).toEqual(state.playerZones);
        expect(next.instances).toEqual(state.instances);
    });
});

describe("donSetActive (handler)", () => {
    function run(frame: FrameOf<"DON_SET_ACTIVE">) {
        const out = donSetActive(state, frame);
        assertValidGameState(out.state);
        return out;
    }

    describe("count against rested DON", () => {
        it("sets the top rested DON active", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            const rested = state.playerZones["p1"].donRested;
            const { state: next, result } = run(donSetActiveFrame({ count: 1 }));

            expectOnlyIn(next, rested[0], "p1", "DON_ACTIVE");
            expect(next.playerZones["p1"].donRested).toEqual(rested.slice(1));
            expect(result).toEqual({ requested: snapshotsOf(state, [rested[0]]), applied: snapshotsOf(state, [rested[0]]) });
        });
        it("sets the top n rested DON active, the last set on top", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            const rested = state.playerZones["p1"].donRested;
            const top = rested.slice(0, 3);
            const { state: next, result } = run(donSetActiveFrame({ count: 3 }));

            for (const id of top) expectOnlyIn(next, id, "p1", "DON_ACTIVE");
            expect(next.playerZones["p1"].donActive).toEqual([...top].reverse());
            expect(next.playerZones["p1"].donRested).toEqual(rested.slice(3));
            expect(result).toEqual({ requested: snapshotsOf(state, top), applied: snapshotsOf(state, top) });
        });
        it("sets every rested DON active when count equals the rested count", () => {
            state = makeZoneState({ p1: { donRested: 3 } });
            const rested = state.playerZones["p1"].donRested;
            const { state: next, result } = run(donSetActiveFrame({ count: 3 }));

            expect(next.playerZones["p1"].donRested).toEqual([]);
            expect(next.playerZones["p1"].donActive).toEqual([...rested].reverse());
            expect(result).toEqual({ requested: snapshotsOf(state, rested), applied: snapshotsOf(state, rested) });
        });
        it("throws when count exceeds the rested DON", () => {
            state = makeZoneState({ p1: { donRested: 2 } });
            expect(() => donSetActive(state, donSetActiveFrame({ count: 3 }))).toThrow(Error);
        });
        it("throws when no DON are rested and count is positive", () => {
            state = makeZoneState({ p1: { donRested: 0, donActive: 2 } });
            expect(() => donSetActive(state, donSetActiveFrame({ count: 1 }))).toThrow(Error);
        });
        it("changes nothing and reports nothing for a count of 0", () => {
            state = makeZoneState({ p1: { donRested: 3, donActive: 1 } });
            const { state: next, result } = run(donSetActiveFrame({ count: 0 }));

            expect(next.playerZones).toEqual(state.playerZones);
            expect(next.instances).toEqual(state.instances);
            expect(result).toEqual({ requested: [], applied: [] });
        });
        it("changes nothing and reports nothing for a count of 0 with no DON rested", () => {
            state = makeZoneState({ p1: { donRested: 0, donActive: 1 } });
            const { state: next, result } = run(donSetActiveFrame({ count: 0 }));

            expect(next.playerZones).toEqual(state.playerZones);
            expect(result).toEqual({ requested: [], applied: [] });
        });
    });

    describe("destination", () => {
        it("clears the rested flag on each DON set active", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            const top = state.playerZones["p1"].donRested.slice(0, 3);
            const { state: next } = run(donSetActiveFrame({ count: 3 }));

            for (const id of top) expect(next.instances[id]).toMatchObject({ rested: false });
        });
        it("keeps the DON already active, in order, beneath the DON newly set active", () => {
            state = makeZoneState({ p1: { donRested: 4, donActive: 2 } });
            const rested = state.playerZones["p1"].donRested;
            const active = state.playerZones["p1"].donActive;
            const { state: next } = run(donSetActiveFrame({ count: 2 }));

            expect(next.playerZones["p1"].donActive).toEqual([rested[1], rested[0], ...active]);
        });
        it("leaves the DON that stay rested untouched and in order", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            const rested = state.playerZones["p1"].donRested;
            const { state: next } = run(donSetActiveFrame({ count: 2 }));

            expect(next.playerZones["p1"].donRested).toEqual(rested.slice(2));
            for (const id of rested.slice(2)) expect(next.instances[id]).toEqual(state.instances[id]);
        });
        it("leaves the DON deck untouched", () => {
            state = makeZoneState({ p1: { donDeck: 5, donRested: 3 } });
            const { state: next } = run(donSetActiveFrame({ count: 2 }));

            expect(next.playerZones["p1"].donDeck).toEqual(state.playerZones["p1"].donDeck);
        });
    });

    describe("who sets active and what else is kept", () => {
        it("sets active for p2 without touching p1", () => {
            state = makeZoneState({ p1: { donRested: 3, donActive: 1 }, p2: { donRested: 3 } });
            const p2Rested = state.playerZones["p2"].donRested;
            const { state: next } = run(donSetActiveFrame({ playerId: "p2", count: 2 }));

            expect(next.playerZones["p1"]).toEqual(state.playerZones["p1"]);
            expectOnlyIn(next, p2Rested[0], "p2", "DON_ACTIVE");
            expectOnlyIn(next, p2Rested[1], "p2", "DON_ACTIVE");
            expect(next.playerZones["p2"].donRested).toEqual(p2Rested.slice(2));
        });
        it("never touches DON attached to a card, which are not in DON_RESTED", () => {
            const base = makeCharacterInstance({ controller: "p1", currentZone: "CHARACTERS" });
            const attached = { ...makeDonInstance({ controller: "p1" }), currentZone: null, attachedTo: base.instanceId };
            const character = { ...base, attachedDon: [attached.instanceId] };
            const rested = [makeDonInstance({ controller: "p1", currentZone: "DON_RESTED" })];
            const decks = [makeCharacterInstance({ controller: "p1" }), makeCharacterInstance({ controller: "p2" })];
            const instances = [character, attached, ...rested, ...decks];
            state = createTestState(
                ["p1", "p2"],
                Object.fromEntries(instances.map(instance => [instance.instanceId, instance])),
                zonesFromInstances(instances),
            );
            const { state: next } = run(donSetActiveFrame({ count: 1 }));

            expect(next.instances[attached.instanceId]).toEqual(state.instances[attached.instanceId]);
            expect(next.instances[character.instanceId]).toEqual(state.instances[character.instanceId]);
        });
    });

    describe("result", () => {
        it("reports snapshots captured before the move", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            const { result } = run(donSetActiveFrame({ count: 3 }));

            for (const snapshot of [...result.requested, ...result.applied]) {
                expect(snapshot).toMatchObject({ zoneAtCapture: "DON_RESTED", rested: true });
            }
        });
        it("reports DON in rested-zone order, top first", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            const top = state.playerZones["p1"].donRested.slice(0, 3);
            const { result } = run(donSetActiveFrame({ count: 3 }));

            expect(result.requested.map(s => s.instanceId)).toEqual(top);
            expect(result.applied.map(s => s.instanceId)).toEqual(top);
        });
    });

    // remaining is written only by a replacement, on the frame already on the stack.
    // requested always describes the original request; applied describes what happened.
    // The exact-count rule applies to both: neither may exceed the rested DON.
    describe("a frame modified by a replacement (remaining)", () => {
        it("requests the original count but sets only the remaining DON active", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            const rested = state.playerZones["p1"].donRested;
            const { state: next, result } = run(donSetActiveFrame({ count: 3, remaining: 1 }));

            expectOnlyIn(next, rested[0], "p1", "DON_ACTIVE");
            expect(next.playerZones["p1"].donRested).toEqual(rested.slice(1));
            expect(result).toEqual({
                requested: snapshotsOf(state, rested.slice(0, 3)),
                applied: snapshotsOf(state, rested.slice(0, 1)),
            });
        });
        it("sets exactly the request active when remaining equals count", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            const rested = state.playerZones["p1"].donRested;
            const { state: next, result } = run(donSetActiveFrame({ count: 3, remaining: 3 }));

            expect(next.playerZones["p1"].donRested).toEqual(rested.slice(3));
            expect(result).toEqual({
                requested: snapshotsOf(state, rested.slice(0, 3)),
                applied: snapshotsOf(state, rested.slice(0, 3)),
            });
        });
        it("sets nothing active at remaining 0 but still reports what was requested", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            const rested = state.playerZones["p1"].donRested;
            const { state: next, result } = run(donSetActiveFrame({ count: 3, remaining: 0 }));

            expect(next.playerZones).toEqual(state.playerZones);
            expect(result).toEqual({ requested: snapshotsOf(state, rested.slice(0, 3)), applied: [] });
        });
        it("sets the raised amount active when remaining exceeds count, still reporting the original request", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            const rested = state.playerZones["p1"].donRested;
            const { state: next, result } = run(donSetActiveFrame({ count: 2, remaining: 4 }));

            expect(next.playerZones["p1"].donRested).toEqual(rested.slice(4));
            expect(next.playerZones["p1"].donActive).toEqual([...rested.slice(0, 4)].reverse());
            expect(result).toEqual({
                requested: snapshotsOf(state, rested.slice(0, 2)),
                applied: snapshotsOf(state, rested.slice(0, 4)),
            });
        });
        it("throws when a raised remaining exceeds the rested DON", () => {
            state = makeZoneState({ p1: { donRested: 3 } });
            expect(() => donSetActive(state, donSetActiveFrame({ count: 2, remaining: 5 }))).toThrow(Error);
        });
        it("throws when count exceeds the rested DON even if remaining fits", () => {
            state = makeZoneState({ p1: { donRested: 2 } });
            expect(() => donSetActive(state, donSetActiveFrame({ count: 3, remaining: 1 }))).toThrow(Error);
        });
    });

    describe("invalid frames", () => {
        it("throws for a player that does not exist", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            expect(() => donSetActive(state, donSetActiveFrame({ playerId: "p3" }))).toThrow(Error);
        });
        it("throws for a negative count", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            expect(() => donSetActive(state, donSetActiveFrame({ count: -1 }))).toThrow(Error);
        });
        it("throws for a negative count even when remaining is set", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            expect(() => donSetActive(state, donSetActiveFrame({ count: -1, remaining: 2 }))).toThrow(Error);
        });
        it("throws for a negative remaining", () => {
            state = makeZoneState({ p1: { donRested: 5 } });
            expect(() => donSetActive(state, donSetActiveFrame({ count: 3, remaining: -1 }))).toThrow(Error);
        });
        it.each([NaN, 1.5, Infinity])("throws for a count of %s", (count) => {
            state = makeZoneState({ p1: { donRested: 5 } });
            expect(() => donSetActive(state, donSetActiveFrame({ count }))).toThrow(Error);
        });
        it.each([NaN, 1.5, Infinity])("throws for a remaining of %s", (remaining) => {
            state = makeZoneState({ p1: { donRested: 5 } });
            expect(() => donSetActive(state, donSetActiveFrame({ count: 3, remaining }))).toThrow(Error);
        });
    });

    // Asserted on signal type only; signal contents are still changing.
    describe("signals", () => {
        it.todo("emits its set-active signal after the move");
        it.todo("emits no signals when applied is empty (count 0, remaining 0)");
    });
});

describe("donAttach", () => {
    it("attach multiple active don to a character", () => {
        const char = makeCharacterInstance({ controller: "p1", currentZone: "CHARACTERS" });
        const d1 = { ...makeDonInstance({ controller: "p1" }), currentZone: "DON_ACTIVE" as const };
        const d2 = { ...makeDonInstance({ controller: "p1" }), currentZone: "DON_ACTIVE" as const };
        state = createTestState(["p1", "p2"], {
            [char.instanceId]: char,
            [d1.instanceId]: d1,
            [d2.instanceId]: d2,
        }, {
            p1: { characters: [char.instanceId], donActive: [d1.instanceId, d2.instanceId] },
        });

        const next = donAttach(state, "p1", [d1.instanceId, d2.instanceId], char.instanceId, "DON_ACTIVE", { kind: "RULE" });

        // Don active decremented by N attached
        expect(next.playerZones["p1"].donActive).toHaveLength(0);
        // Don ids are in character's attachedDon array
        const attachedDon = (next.instances[char.instanceId] as { attachedDon: string[] }).attachedDon;
        expect(attachedDon).toContain(d1.instanceId);
        expect(attachedDon).toContain(d2.instanceId);
        assertValidGameState(next);
    });
    it("attach multiple rested don to a character", () => {
        const char = makeCharacterInstance({ controller: "p1", currentZone: "CHARACTERS" });
        const d1 = { ...makeDonInstance({ controller: "p1" }), currentZone: "DON_RESTED" as const, rested: true };
        const d2 = { ...makeDonInstance({ controller: "p1" }), currentZone: "DON_RESTED" as const, rested: true };
        state = createTestState(["p1", "p2"], {
            [char.instanceId]: char,
            [d1.instanceId]: d1,
            [d2.instanceId]: d2,
        }, {
            p1: { characters: [char.instanceId], donRested: [d1.instanceId, d2.instanceId] },
        });

        const next = donAttach(state, "p1", [d1.instanceId, d2.instanceId], char.instanceId, "DON_RESTED", { kind: "RULE" });

        // Don rested decremented by N attached
        expect(next.playerZones["p1"].donRested).toHaveLength(0);
        // Don ids are in character's attachedDon array
        const attachedDon = (next.instances[char.instanceId] as { attachedDon: string[] }).attachedDon;
        expect(attachedDon).toContain(d1.instanceId);
        expect(attachedDon).toContain(d2.instanceId);
        assertValidGameState(next);
    });
});

describe("donDetach", () => {
    it("detach multiple don from a character", () => {
        const char = makeCharacterInstance({ controller: "p1", currentZone: "CHARACTERS" });
        const d1 = { ...makeDonInstance({ controller: "p1" }), currentZone: null as null, attachedTo: char.instanceId };
        const d2 = { ...makeDonInstance({ controller: "p1" }), currentZone: null as null, attachedTo: char.instanceId };
        const charWithDon = { ...char, attachedDon: [d1.instanceId, d2.instanceId] } as typeof char & { attachedDon: string[] };
        state = createTestState(["p1", "p2"], {
            [charWithDon.instanceId]: charWithDon,
            [d1.instanceId]: d1,
            [d2.instanceId]: d2,
        }, {
            p1: { characters: [charWithDon.instanceId] },
        });

        const next = donDetach(state, "p1", char.instanceId, [d1.instanceId, d2.instanceId], { kind: "RULE" });

        // Don rested incremented by N detached
        expect(next.playerZones["p1"].donRested).toContain(d1.instanceId);
        expect(next.playerZones["p1"].donRested).toContain(d2.instanceId);
        // Don ids detached do not exist in the character's attachedDon
        const attachedDon = (next.instances[char.instanceId] as { attachedDon: string[] }).attachedDon;
        expect(attachedDon).toHaveLength(0);
        // Don ids do not exist in don active
        assertValidGameState(next);
    });
});

// ---------------------------------------------------------------------------
// DON_RETURN
// ---------------------------------------------------------------------------
//
// Two levels here, each asserting a different promise:
//   pushDonReturn  the request: pushes one frame and touches nothing else
//   donReturn      the handler: the move itself, and the result it reports
// The executor (pop order, binding) is covered in operator.test.ts.
//
// The first id-targeted operation: the frame carries ids, the handler resolves them and
// snapshots before mutating. Like DON_REST it is EXACT: every id must be a DON of the
// requesting player that is not already in the DON deck, or the frame throws. Duplicate
// ids are not checked, by convention, so they are not tested.

// p1 holds DON in every returnable position, plus a DON deck to return onto; p2 holds
// one active DON so cross-player cases have something real to name. Both players get a
// main deck so the emitter does not declare DECKOUT.
function makeReturnBoard() {
    const active = [makeDonInstance({ controller: "p1", currentZone: "DON_ACTIVE" }), makeDonInstance({ controller: "p1", currentZone: "DON_ACTIVE" })];
    const rested = [makeDonInstance({ controller: "p1", currentZone: "DON_RESTED" }), makeDonInstance({ controller: "p1", currentZone: "DON_RESTED" })];
    const deck = [makeDonInstance({ controller: "p1", currentZone: "DON_DECK" }), makeDonInstance({ controller: "p1", currentZone: "DON_DECK" })];

    const characterBase = makeCharacterInstance({ controller: "p1", currentZone: "CHARACTERS" });
    const onCharacter = [0, 1].map(() => ({ ...makeDonInstance({ controller: "p1" }), currentZone: null, attachedTo: characterBase.instanceId }));
    const character = { ...characterBase, attachedDon: onCharacter.map(d => d.instanceId) };

    const leaderBase = makeLeaderInstance({ controller: "p1" });
    const onLeader = [{ ...makeDonInstance({ controller: "p1" }), currentZone: null, attachedTo: leaderBase.instanceId }];
    const leader = { ...leaderBase, attachedDon: onLeader.map(d => d.instanceId) };

    const p2Active = [makeDonInstance({ controller: "p2", currentZone: "DON_ACTIVE" })];
    const mainDecks = [makeCharacterInstance({ controller: "p1" }), makeCharacterInstance({ controller: "p2" })];

    const instances = [...active, ...rested, ...deck, character, ...onCharacter, leader, ...onLeader, ...p2Active, ...mainDecks];
    const state = createTestState(
        ["p1", "p2"],
        Object.fromEntries(instances.map(instance => [instance.instanceId, instance])),
        zonesFromInstances(instances),
    );
    const ids = (list: { instanceId: string }[]) => list.map(i => i.instanceId);
    return {
        state,
        active: ids(active),
        rested: ids(rested),
        deck: ids(deck),
        character: character.instanceId,
        onCharacter: ids(onCharacter),
        leader: leader.instanceId,
        onLeader: ids(onLeader),
        p2Active: ids(p2Active),
        nonDon: character.instanceId,
    };
}

describe("pushDonReturn", () => {
    const RULE = { kind: "RULE" } as const;

    it("pushes exactly one DON_RETURN frame carrying its arguments", () => {
        const board = makeReturnBoard();
        const next = pushDonReturn(board.state, "p1", board.active, RULE);
        expect(next.operationStack).toEqual([donReturnFrame({ donIds: board.active })]);
    });
    it("carries bind onto the frame", () => {
        const board = makeReturnBoard();
        const next = pushDonReturn(board.state, "p1", board.active, RULE, "returned");
        expect(next.operationStack).toEqual([donReturnFrame({ donIds: board.active, bind: "returned" })]);
    });
    it("never sets remaining, which only a replacement writes", () => {
        const board = makeReturnBoard();
        const next = pushDonReturn(board.state, "p1", board.active, RULE);
        expect(next.operationStack[0]).not.toHaveProperty("remaining");
    });
    it("still pushes a frame for an empty list", () => {
        const board = makeReturnBoard();
        const next = pushDonReturn(board.state, "p1", [], RULE);
        expect(next.operationStack).toEqual([donReturnFrame({ donIds: [] })]);
    });
    it("pushes on top of a frame already on the stack", () => {
        const board = makeReturnBoard();
        let next = pushDonReturn(board.state, "p1", board.active, RULE);
        next = pushDonReturn(next, "p2", board.p2Active, RULE);
        expect(next.operationStack).toEqual([
            donReturnFrame({ donIds: board.active }),
            donReturnFrame({ playerId: "p2", donIds: board.p2Active }),
        ]);
    });
    it("does not validate the ids, which is the handler's job", () => {
        const board = makeReturnBoard();
        expect(() => pushDonReturn(board.state, "p1", [board.nonDon, "missing"], RULE)).not.toThrow();
    });
    it("leaves every zone untouched", () => {
        const board = makeReturnBoard();
        const next = pushDonReturn(board.state, "p1", [...board.active, ...board.onCharacter], RULE);
        expect(next.playerZones).toEqual(board.state.playerZones);
        expect(next.instances).toEqual(board.state.instances);
    });
});

describe("donReturn (handler)", () => {
    function run(state: GameState, frame: FrameOf<"DON_RETURN">) {
        const out = donReturn(state, frame);
        assertValidGameState(out.state);
        return out;
    }

    describe("sources", () => {
        it("returns an active DON to the top of the DON deck", () => {
            const board = makeReturnBoard();
            const { state: next, result } = run(board.state, donReturnFrame({ donIds: [board.active[0]] }));

            expectOnlyIn(next, board.active[0], "p1", "DON_DECK");
            expect(next.playerZones["p1"].donDeck).toEqual([board.active[0], ...board.deck]);
            expect(next.playerZones["p1"].donActive).toEqual(board.active.slice(1));
            expect(result).toEqual({ requested: snapshotsOf(board.state, [board.active[0]]), applied: snapshotsOf(board.state, [board.active[0]]) });
        });
        it("returns a rested DON to the top of the DON deck", () => {
            const board = makeReturnBoard();
            const { state: next } = run(board.state, donReturnFrame({ donIds: [board.rested[0]] }));

            expectOnlyIn(next, board.rested[0], "p1", "DON_DECK");
            expect(next.playerZones["p1"].donRested).toEqual(board.rested.slice(1));
        });
        it("returns a DON attached to a character, detaching it", () => {
            const board = makeReturnBoard();
            const { state: next } = run(board.state, donReturnFrame({ donIds: [board.onCharacter[0]] }));

            expectOnlyIn(next, board.onCharacter[0], "p1", "DON_DECK");
            expect(next.instances[board.onCharacter[0]]).toMatchObject({ attachedTo: null });
            expect(next.instances[board.character]).toMatchObject({ attachedDon: [board.onCharacter[1]] });
        });
        it("returns a DON attached to a leader, detaching it", () => {
            const board = makeReturnBoard();
            const { state: next } = run(board.state, donReturnFrame({ donIds: board.onLeader }));

            expectOnlyIn(next, board.onLeader[0], "p1", "DON_DECK");
            expect(next.instances[board.onLeader[0]]).toMatchObject({ attachedTo: null });
            expect(next.instances[board.leader]).toMatchObject({ attachedDon: [] });
        });
        it("returns DON from every source in one frame, each onto the top in list order", () => {
            const board = makeReturnBoard();
            const ids = [board.active[0], board.rested[0], board.onCharacter[0], board.onLeader[0]];
            const { state: next } = run(board.state, donReturnFrame({ donIds: ids }));

            for (const id of ids) expectOnlyIn(next, id, "p1", "DON_DECK");
            expect(next.playerZones["p1"].donDeck).toEqual([...ids].reverse().concat(board.deck));
        });
        it("changes nothing and reports nothing for an empty list", () => {
            const board = makeReturnBoard();
            const { state: next, result } = run(board.state, donReturnFrame({ donIds: [] }));

            expect(next.playerZones).toEqual(board.state.playerZones);
            expect(next.instances).toEqual(board.state.instances);
            expect(result).toEqual({ requested: [], applied: [] });
        });
    });

    describe("what else is kept", () => {
        it("leaves DON that were not named where they were", () => {
            const board = makeReturnBoard();
            const { state: next } = run(board.state, donReturnFrame({ donIds: [board.active[0], board.onCharacter[0]] }));

            for (const id of [board.active[1], ...board.rested, board.onCharacter[1], ...board.onLeader]) {
                expect(next.instances[id]).toEqual(board.state.instances[id]);
            }
            expect(next.playerZones["p1"].donRested).toEqual(board.rested);
        });
        it("returns p2's DON without touching p1", () => {
            const board = makeReturnBoard();
            const { state: next } = run(board.state, donReturnFrame({ playerId: "p2", donIds: board.p2Active }));

            expect(next.playerZones["p1"]).toEqual(board.state.playerZones["p1"]);
            expectOnlyIn(next, board.p2Active[0], "p2", "DON_DECK");
        });
    });

    describe("result", () => {
        it("reports snapshots captured before the move, keeping each DON's source", () => {
            const board = makeReturnBoard();
            const { result } = run(board.state, donReturnFrame({ donIds: [board.active[0], board.rested[0], board.onCharacter[0]] }));

            expect(result.applied[0]).toMatchObject({ zoneAtCapture: "DON_ACTIVE", rested: false, attachedTo: null });
            expect(result.applied[1]).toMatchObject({ zoneAtCapture: "DON_RESTED", rested: true, attachedTo: null });
            // the attachment is exactly what the move destroys
            expect(result.applied[2]).toMatchObject({ zoneAtCapture: null, attachedTo: board.character });
        });
        it("reports DON in the order the frame named them", () => {
            const board = makeReturnBoard();
            const ids = [board.onCharacter[0], board.active[1], board.rested[0]];
            const { result } = run(board.state, donReturnFrame({ donIds: ids }));

            expect(result.requested.map(s => s.instanceId)).toEqual(ids);
            expect(result.applied.map(s => s.instanceId)).toEqual(ids);
        });
    });

    // remaining is written only by a replacement, on the frame already on the stack.
    // requested always describes the original request; applied describes what happened.
    describe("a frame modified by a replacement (remaining)", () => {
        it("requests the original list but returns only the remaining DON", () => {
            const board = makeReturnBoard();
            const { state: next, result } = run(board.state, donReturnFrame({ donIds: board.active, remaining: [board.active[1]] }));

            expectOnlyIn(next, board.active[1], "p1", "DON_DECK");
            expect(next.playerZones["p1"].donActive).toEqual([board.active[0]]);
            expect(result).toEqual({
                requested: snapshotsOf(board.state, board.active),
                applied: snapshotsOf(board.state, [board.active[1]]),
            });
        });
        it("returns nothing for an empty remaining but still reports what was requested", () => {
            const board = makeReturnBoard();
            const { state: next, result } = run(board.state, donReturnFrame({ donIds: board.active, remaining: [] }));

            expect(next.playerZones).toEqual(board.state.playerZones);
            expect(result).toEqual({ requested: snapshotsOf(board.state, board.active), applied: [] });
        });
        it("returns a remaining list that differs from the request", () => {
            const board = makeReturnBoard();
            const { state: next, result } = run(board.state, donReturnFrame({ donIds: [board.active[0]], remaining: [board.rested[0]] }));

            expectOnlyIn(next, board.rested[0], "p1", "DON_DECK");
            expectOnlyIn(next, board.active[0], "p1", "DON_ACTIVE");
            expect(result).toEqual({
                requested: snapshotsOf(board.state, [board.active[0]]),
                applied: snapshotsOf(board.state, [board.rested[0]]),
            });
        });
    });

    // Every id is checked in BOTH lists: a replacement cannot make an invalid request
    // valid after the fact, and cannot introduce an invalid id of its own.
    describe("invalid frames", () => {
        const cases = [
            ["a card that is not DON", (b: ReturnType<typeof makeReturnBoard>) => b.nonDon],
            ["an id with no instance", () => "missing"],
            ["the other player's DON", (b: ReturnType<typeof makeReturnBoard>) => b.p2Active[0]],
            ["a DON already in the DON deck", (b: ReturnType<typeof makeReturnBoard>) => b.deck[0]],
        ] as const;

        it.each(cases)("throws for %s in the request", (_, pick) => {
            const board = makeReturnBoard();
            expect(() => donReturn(board.state, donReturnFrame({ donIds: [board.active[0], pick(board)] }))).toThrow(Error);
        });
        it.each(cases)("throws for %s in remaining", (_, pick) => {
            const board = makeReturnBoard();
            expect(() => donReturn(board.state, donReturnFrame({ donIds: [board.active[0]], remaining: [pick(board)] }))).toThrow(Error);
        });
        it.each(cases)("throws for %s in the request even when remaining leaves it out", (_, pick) => {
            const board = makeReturnBoard();
            expect(() => donReturn(board.state, donReturnFrame({ donIds: [board.active[0], pick(board)], remaining: [board.active[0]] }))).toThrow(Error);
        });
        it("throws for a player that does not exist", () => {
            const board = makeReturnBoard();
            expect(() => donReturn(board.state, donReturnFrame({ playerId: "p3", donIds: [board.active[0]] }))).toThrow(Error);
        });
    });

    // Asserted on signal type only; signal contents are still changing.
    describe("signals", () => {
        it.todo("emits DON_RETURNED after the move");
        it.todo("emits no signals when applied is empty (empty list, empty remaining)");
    });
});

describe("donRefresh", () => {
    it("detaches all attached don and moves all rested don to active", () => {
        const char1 = makeCharacterInstance({ controller: "p1", currentZone: "CHARACTERS" });
        const char2 = makeCharacterInstance({ controller: "p1", currentZone: "CHARACTERS" });
        const dAttached1 = { ...makeDonInstance({ controller: "p1" }), currentZone: null as null, attachedTo: char1.instanceId };
        const dAttached2 = { ...makeDonInstance({ controller: "p1" }), currentZone: null as null, attachedTo: char1.instanceId };
        const dAttached3 = { ...makeDonInstance({ controller: "p1" }), currentZone: null as null, attachedTo: char2.instanceId };
        const dActive =    { ...makeDonInstance({ controller: "p1" }), currentZone: "DON_ACTIVE" as const };
        const dRested =    { ...makeDonInstance({ controller: "p1" }), currentZone: "DON_RESTED" as const, rested: true };
        const char1WithDon = { ...char1, attachedDon: [dAttached1.instanceId, dAttached2.instanceId] } as typeof char1 & { attachedDon: string[] };
        const char2WithDon = { ...char2, attachedDon: [dAttached3.instanceId] } as typeof char2 & { attachedDon: string[] };
        state = createTestState(["p1", "p2"], {
            [char1WithDon.instanceId]: char1WithDon,
            [char2WithDon.instanceId]: char2WithDon,
            [dAttached1.instanceId]: dAttached1,
            [dAttached2.instanceId]: dAttached2,
            [dAttached3.instanceId]: dAttached3,
            [dActive.instanceId]: dActive,
            [dRested.instanceId]: dRested,
        }, {
            p1: { characters: [char1WithDon.instanceId, char2WithDon.instanceId], donActive: [dActive.instanceId], donRested: [dRested.instanceId] },
        });

        const next = donRefresh(state, "p1");

        // All don end up in don active
        expect(next.playerZones["p1"].donActive).toHaveLength(5);
        expect(next.playerZones["p1"].donRested).toHaveLength(0);
        // Both characters have no attached don
        expect((next.instances[char1.instanceId] as { attachedDon: string[] }).attachedDon).toHaveLength(0);
        expect((next.instances[char2.instanceId] as { attachedDon: string[] }).attachedDon).toHaveLength(0);
        assertValidGameState(next);
    });
});
