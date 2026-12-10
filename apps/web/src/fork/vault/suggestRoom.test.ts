/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { countName, suggestRoom } from "./suggestRoom";

const rooms = [
    { roomId: "!tax", name: "Steuer" },
    { roomId: "!doctor", name: "Arzt" },
    { roomId: "!dentist", name: "Zahnarzt" },
    { roomId: "!bill", name: "Rechnung" },
    { roomId: "!car", name: "Kfz" },
];

describe("countName", () => {
    it("ignores case and counts a long name inside longer words", () => {
        expect(countName("STEUERBESCHEID für die Einkommensteuer", "Steuer")).toBe(2);
    });

    it("counts a short name only as a whole word", () => {
        expect(countName("Kfz-Steuer", "Kfz")).toBe(1);
        expect(countName("Kfzx", "Kfz")).toBe(0);
    });

    it("finds nothing for an empty name", () => {
        expect(countName("anything", "  ")).toBe(0);
    });

    it("takes a name with special characters literally", () => {
        expect(countName("Miete (kalt)", "Miete (kalt)")).toBe(1);
        expect(countName("Mieteekalt", "Miete.kalt")).toBe(0);
    });
});

describe("suggestRoom", () => {
    it("picks the room whose name appears most often", () => {
        expect(suggestRoom("Finanzamt: Steuerbescheid, Steuer-ID, Rechnung", rooms)).toBe("!tax");
    });

    it("prefers the longer name on a tie", () => {
        expect(suggestRoom("Ihr Zahnarzt", rooms)).toBe("!dentist");
        expect(suggestRoom("Rechnung vom Arzt", rooms)).toBe("!bill");
    });

    it("suggests nothing without text or without a match", () => {
        expect(suggestRoom(undefined, rooms)).toBeUndefined();
        expect(suggestRoom("Sehr geehrte Damen und Herren", rooms)).toBeUndefined();
    });
});
