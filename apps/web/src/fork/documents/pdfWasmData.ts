/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * pdf.js decodes JBIG2 and CCITT pictures (scans, and the masks of many screenshots) with jbig2.wasm and JPEG 2000
 * pictures with openjpeg.wasm. Its worker asks the page for them, and the page normally fetches them from a URL.
 * The PDF iframe may fetch nothing, so they are bundled in and handed over from here; without them pdf.js leaves
 * such pictures out and only the text of the page shows.
 */

import jbig2 from "pdfjs-dist/wasm/jbig2.wasm?inline";
import openjpeg from "pdfjs-dist/wasm/openjpeg.wasm?inline";

/** The decoders, by the file name pdf.js asks for, as data: URLs. */
const WASM_FILES: Record<string, string> = {
    "jbig2.wasm": jbig2,
    "openjpeg.wasm": openjpeg,
};

/** The bytes of a base64 data: URL. Decoded here, as the iframe's policy blocks fetching even a data: URL. */
export function dataUrlBytes(url: string): Uint8Array {
    const text = atob(url.slice(url.indexOf(",") + 1));
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return bytes;
}

/**
 * Passed to pdf.js's `getDocument` as `BinaryDataFactory`: answers the worker's requests for the decoders from the
 * bundle. Fonts and character maps are not bundled, so pdf.js falls back to its own handling for those.
 */
export class BundledWasmFactory {
    // pdf.js constructs the factory with its data URLs; none of them are used here.
    public async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
        const url = kind === "wasmUrl" ? WASM_FILES[filename] : undefined;
        if (!url) throw new Error(`No bundled ${kind} data for ${filename}`);
        return dataUrlBytes(url);
    }
}
