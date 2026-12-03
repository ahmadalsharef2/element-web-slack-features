/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { BundledWasmFactory, dataUrlBytes } from "./pdfWasmData";

/** The first four bytes of every WebAssembly module: "\0asm". */
const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d];

describe("pdfWasmData", () => {
    it("decodes a base64 data: URL into its bytes", () => {
        expect(Array.from(dataUrlBytes("data:application/octet-stream;base64,AGFzbQ=="))).toEqual(WASM_MAGIC);
    });

    it.each(["jbig2.wasm", "openjpeg.wasm"])("hands pdf.js the bundled %s", async (filename) => {
        const bytes = await new BundledWasmFactory().fetch({ kind: "wasmUrl", filename });

        expect(Array.from(bytes.subarray(0, 4))).toEqual(WASM_MAGIC);
        expect(WebAssembly.validate(bytes as Uint8Array<ArrayBuffer>)).toBe(true);
    });

    it("refuses what it does not bundle, so pdf.js uses its own fallback", async () => {
        const factory = new BundledWasmFactory();

        await expect(factory.fetch({ kind: "wasmUrl", filename: "qcms_bg.wasm" })).rejects.toThrow("qcms_bg.wasm");
        await expect(factory.fetch({ kind: "standardFontDataUrl", filename: "FoxitSans.pfb" })).rejects.toThrow();
    });
});
