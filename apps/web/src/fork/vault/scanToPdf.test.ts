/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";

import { jpegPagesToPdf, photoToJpegPage } from "./scanToPdf";

/** The PDF as text; the JPEG bytes in these tests are plain ASCII, so offsets in the text are byte offsets. */
async function pdfText(blob: Blob): Promise<string> {
    return new TextDecoder("latin1").decode(await blob.arrayBuffer());
}

const page = (marker: string, width = 100, height = 200): { jpeg: Uint8Array; width: number; height: number } => ({
    jpeg: new TextEncoder().encode(marker),
    width,
    height,
});

describe("jpegPagesToPdf", () => {
    it("makes one page per picture, each holding its JPEG unchanged", async () => {
        const blob = jpegPagesToPdf([page("FIRSTJPEG"), page("SECONDJPEG", 300, 150)]);
        const pdf = await pdfText(blob);

        expect(blob.type).toBe("application/pdf");
        expect(pdf.startsWith("%PDF-1.4\n")).toBe(true);
        expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
        expect(pdf).toContain("/Kids [3 0 R 6 0 R] /Count 2");
        expect(pdf).toContain("/Width 100 /Height 200");
        expect(pdf).toContain("/Filter /DCTDecode /Length 9 >>\nstream\nFIRSTJPEG\nendstream");
        expect(pdf).toContain("stream\nSECONDJPEG\nendstream");
        // A4 wide, and as high as the photo's shape asks
        expect(pdf).toContain("/MediaBox [0 0 595.28 1190.56]");
        expect(pdf).toContain("/MediaBox [0 0 595.28 297.64]");
    });

    it("points the cross-reference table at the start of every object", async () => {
        const pdf = await pdfText(jpegPagesToPdf([page("A"), page("B")]));

        const xrefAt = Number(/startxref\n(\d+)\n/.exec(pdf)![1]);
        expect(pdf.slice(xrefAt, xrefAt + 4)).toBe("xref");
        const entries = pdf
            .slice(xrefAt)
            .split("\n")
            .filter((line) => line.endsWith(" 00000 n "));
        expect(entries).toHaveLength(8);
        entries.forEach((entry, i) => {
            const offset = Number(entry.slice(0, 10));
            expect(pdf.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
        });
        expect(pdf).toContain("trailer\n<< /Size 9 /Root 1 0 R >>");
    });
});

describe("photoToJpegPage", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("scales a large photo down and returns it as a JPEG", async () => {
        const close = vi.fn();
        vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 4000, height: 3000, close }));
        const context = { fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: "" };
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as any);
        const toBlob = vi
            .spyOn(HTMLCanvasElement.prototype, "toBlob")
            .mockImplementation((callback) => callback(new Blob(["JPEG"], { type: "image/jpeg" })));

        const result = await photoToJpegPage(new Blob(["photo"], { type: "image/png" }));

        expect(result.width).toBe(2000);
        expect(result.height).toBe(1500);
        expect(new TextDecoder().decode(result.jpeg)).toBe("JPEG");
        expect(toBlob).toHaveBeenCalledWith(expect.any(Function), "image/jpeg", 0.85);
        expect(context.fillRect).toHaveBeenCalledWith(0, 0, 2000, 1500);
        expect(close).toHaveBeenCalled();
    });

    it("fails when the picture cannot be turned into a JPEG", async () => {
        vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 10, height: 10, close: vi.fn() }));
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
            fillRect: vi.fn(),
            drawImage: vi.fn(),
        } as any);
        vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(null));

        await expect(photoToJpegPage(new Blob(["x"]))).rejects.toThrow("Could not make a JPEG");
    });
});
