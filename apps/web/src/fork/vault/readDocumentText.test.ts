/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDocument } from "pdfjs-dist";

import { readImageTexts } from "../documents/readImageText";
import { isPdf, readDocumentText, readPagesText } from "./readDocumentText";

vi.mock("../documents/readImageText", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    readImageTexts: vi.fn(),
}));
vi.mock("pdfjs-dist", () => ({ getDocument: vi.fn() }));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs", () => ({ WorkerMessageHandler: {} }));
vi.mock("mammoth/mammoth.browser.min.js", () => ({
    default: { extractRawText: vi.fn().mockResolvedValue({ value: "  Word text  " }) },
}));

const file = (name: string, type: string, content: string = "x"): File => new File([content], name, { type });

/** A PDF whose pages carry these text items. */
function pdfWithPages(pages: Array<Array<{ str: string; hasEOL?: boolean }>>): { destroy: ReturnType<typeof vi.fn> } {
    const doc = {
        numPages: pages.length,
        getPage: vi.fn(async (n: number) => ({ getTextContent: async () => ({ items: pages[n - 1] }) })),
    };
    const loading = { promise: Promise.resolve(doc), destroy: vi.fn().mockResolvedValue(undefined) };
    vi.mocked(getDocument).mockReturnValue(loading as any);
    return loading;
}

describe("readDocumentText", () => {
    beforeEach(() => {
        vi.mocked(readImageTexts).mockReset();
        vi.mocked(getDocument).mockReset();
    });

    it("reads a picture with text recognition", async () => {
        vi.mocked(readImageTexts).mockResolvedValue(["Rundfunkbeitrag"]);
        expect(await readDocumentText(file("letter.jpg", "image/jpeg"))).toBe("Rundfunkbeitrag");
    });

    it("reads the text layer of a PDF, page by page", async () => {
        const loading = pdfWithPages([
            [{ str: "Steuerbescheid", hasEOL: true }, { str: "2025" }],
            [],
            [{ str: "Seite 3" }],
        ]);
        expect(await readDocumentText(file("bescheid.pdf", "application/pdf"))).toBe("Steuerbescheid\n2025\n\nSeite 3");
        expect(loading.destroy).toHaveBeenCalled();
    });

    it("gives no text for a scanned PDF", async () => {
        pdfWithPages([[]]);
        expect(await readDocumentText(file("scan.pdf", ""))).toBeUndefined();
    });

    it("reads a Word file", async () => {
        expect(await readDocumentText(file("brief.docx", ""))).toBe("Word text");
    });

    it("reads web pages and text files", async () => {
        expect(await readDocumentText(file("page.html", "text/html", "<p>Hello <b>there</b></p>"))).toBe("Hello there");
        expect(await readDocumentText(file("notes.md", "", "# Miete\n"))).toBe("# Miete");
    });

    it("gives no text for other kinds of file, or when reading fails", async () => {
        expect(await readDocumentText(file("archive.zip", "application/zip"))).toBeUndefined();
        expect(await readDocumentText(file("binary.txt", "text/plain", "a\0b"))).toBeUndefined();
    });
});

describe("readPagesText", () => {
    it("joins the text of the pages in order, leaving out pages without text", async () => {
        vi.mocked(readImageTexts).mockResolvedValue(["Page one", undefined, "Page three"]);
        const pages = [file("1.jpg", "image/jpeg"), file("2.jpg", "image/jpeg"), file("3.jpg", "image/jpeg")];
        expect(await readPagesText(pages)).toBe("Page one\n\nPage three");
    });

    it("gives no text when no page has any", async () => {
        vi.mocked(readImageTexts).mockResolvedValue([undefined]);
        expect(await readPagesText([file("1.jpg", "image/jpeg")])).toBeUndefined();
    });
});

describe("isPdf", () => {
    it("knows a PDF by its type or its name", () => {
        expect(isPdf(file("a.bin", "application/pdf"))).toBe(true);
        expect(isPdf(file("A.PDF", ""))).toBe(true);
        expect(isPdf(file("a.png", "image/png"))).toBe(false);
    });
});
