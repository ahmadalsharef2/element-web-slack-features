/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
    cleanDocumentText,
    contentForIndex,
    contentFromIndex,
    DOCUMENT_TEXT_KEY,
    documentTextContent,
    MAX_DOCUMENT_TEXT_LENGTH,
} from "./documentText";

describe("cleanDocumentText", () => {
    it("drops trailing spaces and runs of empty lines", () => {
        expect(cleanDocumentText("  Finanzamt   \n\n\n\nBescheid  \n")).toBe("Finanzamt\n\nBescheid");
    });

    it("cuts text that is too long for an event", () => {
        expect(cleanDocumentText("a".repeat(MAX_DOCUMENT_TEXT_LENGTH + 10))).toHaveLength(MAX_DOCUMENT_TEXT_LENGTH);
    });
});

describe("documentTextContent", () => {
    it("adds the text under its key", () => {
        expect(documentTextContent("Bescheid ")).toEqual({ [DOCUMENT_TEXT_KEY]: "Bescheid" });
    });

    it("adds nothing without text", () => {
        expect(documentTextContent(undefined)).toEqual({});
        expect(documentTextContent(" \n ")).toEqual({});
    });
});

describe("contentForIndex and contentFromIndex", () => {
    it("leave content without text alone", () => {
        const content = { msgtype: "m.text", body: "hello" };
        expect(contentForIndex(content)).toBe(content);
        expect(contentFromIndex(content)).toBe(content);
    });

    it("put the text in body, keeping the file name, and back again", () => {
        const content = { msgtype: "m.image", body: "letter.jpg", [DOCUMENT_TEXT_KEY]: "Steuerbescheid 2025" };
        const indexed = contentForIndex(content);

        expect(indexed.body).toBe("Steuerbescheid 2025");
        expect(indexed.filename).toBe("letter.jpg");
        expect(contentFromIndex(indexed)).toEqual(content);
    });

    it("keep a caption before the text, and back again", () => {
        const content = {
            msgtype: "m.image",
            body: "From the tax office",
            filename: "letter.jpg",
            [DOCUMENT_TEXT_KEY]: "Steuerbescheid 2025",
        };
        const indexed = contentForIndex(content);

        expect(indexed.body).toBe("From the tax office\n\nSteuerbescheid 2025");
        expect(indexed.filename).toBe("letter.jpg");
        expect(contentFromIndex(indexed)).toEqual(content);
    });
});
