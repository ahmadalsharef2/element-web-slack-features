/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/src/logger";
import type { Worker } from "tesseract.js";

/** Pictures the browser can draw on a canvas. HEIC, TIFF and SVG are left out. */
const READABLE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/bmp", "image/gif"]);

/** The languages read, German first. Their files are copied into the build by webpack.config.ts. */
const LANGUAGES = ["deu", "eng"];

/** A phone photo is much larger than tesseract needs; this keeps reading a page to a few seconds. */
const MAX_SIDE = 2500;

/** Whether {@link readImageTexts} can read text from this file. */
export function isReadableImage(file: File): boolean {
    return READABLE_TYPES.has(file.type);
}

/**
 * Where the build keeps tesseract's files. The worker resolves addresses against its own, so they are made absolute
 * from the page's address; that also works on Desktop, which serves the app from vector://vector.
 */
function tesseractUrl(path: string): string {
    return new URL(`tesseract/${path}`, document.baseURI).href;
}

/** Draws the picture on a canvas, scaled down to {@link MAX_SIDE}. Drawing also turns a photo the way it was taken. */
async function drawScaled(file: File): Promise<HTMLCanvasElement> {
    const bitmap = await createImageBitmap(file);
    try {
        const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("No 2D canvas");
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return canvas;
    } finally {
        bitmap.close();
    }
}

/**
 * Reads the text in pictures, on this device. Returns one entry per file: the text, or undefined for a file that is
 * not a picture, has no text or could not be read. Never throws: a picture without text is still sent.
 *
 * @param files - The files of an upload, pictures or not.
 * @param onProgress - Called before each picture is read, with how many are done and how many there are.
 * @param signal - Stops reading; the pictures not read yet get no text.
 */
export async function readImageTexts(
    files: File[],
    onProgress?: (done: number, total: number) => void,
    signal?: AbortSignal,
): Promise<(string | undefined)[]> {
    const texts: (string | undefined)[] = files.map(() => undefined);
    const pictures = files.map((file, i) => ({ file, i })).filter(({ file }) => isReadableImage(file));
    if (pictures.length === 0) return texts;

    // Loaded only when needed, so the library stays out of the main bundle
    let worker: Worker;
    try {
        const { createWorker, OEM } = await import("tesseract.js");
        worker = await createWorker(LANGUAGES, OEM.LSTM_ONLY, {
            workerPath: tesseractUrl("worker.min.js"),
            corePath: tesseractUrl("core"),
            langPath: tesseractUrl("lang"),
            // The page's content security policy allows workers from the app's own address
            workerBlobURL: false,
            gzip: true,
        });
    } catch (e) {
        logger.warn("Could not start reading text from pictures", e);
        return texts;
    }

    try {
        for (const [done, { file, i }] of pictures.entries()) {
            if (signal?.aborted) break;
            onProgress?.(done, pictures.length);
            try {
                const { data } = await worker.recognize(await drawScaled(file));
                texts[i] = data.text.trim() || undefined;
            } catch (e) {
                logger.warn(`Could not read text from ${file.name}`, e);
            }
        }
    } finally {
        await worker.terminate().catch(() => {});
    }
    return texts;
}
