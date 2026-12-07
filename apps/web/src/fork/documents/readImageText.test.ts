/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWorker } from "tesseract.js";

import { isReadableImage, readImageTexts } from "./readImageText";

vi.mock("tesseract.js", () => ({
    createWorker: vi.fn(),
    OEM: { LSTM_ONLY: 1 },
}));

const photo = (name: string): File => new File(["x"], name, { type: "image/jpeg" });

describe("readImageTexts", () => {
    const recognize = vi.fn();
    const terminate = vi.fn();
    const drawImage = vi.fn();

    beforeEach(() => {
        recognize.mockReset();
        terminate.mockReset().mockResolvedValue(undefined);
        vi.mocked(createWorker)
            .mockReset()
            .mockResolvedValue({ recognize, terminate } as any);
        vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 5000, height: 2500, close: vi.fn() }));
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as any);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("knows which files are pictures it can read", () => {
        expect(isReadableImage(photo("a.jpg"))).toBe(true);
        expect(isReadableImage(new File(["x"], "a.heic", { type: "image/heic" }))).toBe(false);
        expect(isReadableImage(new File(["x"], "a.pdf", { type: "application/pdf" }))).toBe(false);
    });

    it("reads each picture with one worker loaded from the app, and skips other files", async () => {
        recognize
            .mockResolvedValueOnce({ data: { text: "Steuerbescheid\n" } })
            .mockResolvedValueOnce({ data: { text: "Arztbrief" } });
        const onProgress = vi.fn();
        const pdf = new File(["x"], "a.pdf", { type: "application/pdf" });

        const texts = await readImageTexts([photo("a.jpg"), pdf, photo("b.jpg")], onProgress);

        expect(texts).toEqual(["Steuerbescheid", undefined, "Arztbrief"]);
        expect(createWorker).toHaveBeenCalledTimes(1);
        const options = vi.mocked(createWorker).mock.calls[0][2]!;
        expect(options.workerPath).toBe(new URL("tesseract/worker.min.js", document.baseURI).href);
        expect(options.corePath).toBe(new URL("tesseract/core", document.baseURI).href);
        expect(options.langPath).toBe(new URL("tesseract/lang", document.baseURI).href);
        expect(onProgress.mock.calls).toEqual([
            [0, 2],
            [1, 2],
        ]);
        expect(terminate).toHaveBeenCalled();
    });

    it("scales a large picture down before reading it", async () => {
        recognize.mockResolvedValue({ data: { text: "x" } });

        await readImageTexts([photo("a.jpg")]);

        const canvas = recognize.mock.calls[0][0] as HTMLCanvasElement;
        expect([canvas.width, canvas.height]).toEqual([2500, 1250]);
        expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2500, 1250);
    });

    it("gives no text for a picture that fails, and still reads the others", async () => {
        recognize.mockRejectedValueOnce(new Error("bad")).mockResolvedValueOnce({ data: { text: "Bescheid" } });

        expect(await readImageTexts([photo("a.jpg"), photo("b.jpg")])).toEqual([undefined, "Bescheid"]);
    });

    it("gives no text when the reader cannot start", async () => {
        vi.mocked(createWorker).mockRejectedValue(new Error("offline"));

        expect(await readImageTexts([photo("a.jpg")])).toEqual([undefined]);
    });

    it("does not start the reader without pictures", async () => {
        expect(await readImageTexts([new File(["x"], "a.txt", { type: "text/plain" })])).toEqual([undefined]);
        expect(createWorker).not.toHaveBeenCalled();
    });

    it("stops when told to", async () => {
        const controller = new AbortController();
        recognize.mockImplementation(async () => {
            controller.abort();
            return { data: { text: "first" } };
        });

        const texts = await readImageTexts([photo("a.jpg"), photo("b.jpg")], undefined, controller.signal);

        expect(texts).toEqual(["first", undefined]);
        expect(terminate).toHaveBeenCalled();
    });
});
