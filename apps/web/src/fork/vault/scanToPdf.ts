/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** A scanned page as a JPEG, with its size in pixels. */
export interface JpegPage {
    jpeg: Uint8Array;
    width: number;
    height: number;
}

/** Pages are kept at this size: sharp enough to read and print, small enough to send from a phone. */
const MAX_SIDE = 2000;
const JPEG_QUALITY = 0.85;
/** Every page is as wide as A4, in PDF points; its height follows the photo. */
const PAGE_WIDTH = 595.28;

/**
 * Draws a photo as a JPEG page, scaled down to {@link MAX_SIDE}. Drawing also turns a photo the way it was taken, and
 * turns a PNG or WebP into a JPEG, which a PDF can hold as it is.
 */
export async function photoToJpegPage(file: Blob): Promise<JpegPage> {
    const bitmap = await createImageBitmap(file);
    try {
        const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("No 2D canvas");
        // A transparent PNG would turn black in a JPEG
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
        if (!blob) throw new Error("Could not make a JPEG");
        return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
    } finally {
        bitmap.close();
    }
}

/**
 * Puts JPEG pages into one PDF, a page each, the picture filling the page. The JPEGs go in unchanged (a PDF reads
 * them with its DCT filter), so this needs no PDF library.
 */
export function jpegPagesToPdf(pages: JpegPage[]): Blob {
    const encoder = new TextEncoder();
    const parts: Uint8Array[] = [];
    const offsets: number[] = [];
    let length = 0;
    const write = (part: string | Uint8Array): void => {
        const bytes = typeof part === "string" ? encoder.encode(part) : part;
        parts.push(bytes);
        length += bytes.length;
    };
    const startObject = (id: number): void => {
        offsets[id] = length;
        write(`${id} 0 obj\n`);
    };

    // The second line's bytes above 127 tell tools the file is binary
    write("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    // Objects: 1 the catalog, 2 the page list, then for each page its page, its picture and its drawing
    const pageId = (i: number): number => 3 + i * 3;
    startObject(1);
    write("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    startObject(2);
    write(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] /Count ${pages.length} >>\n`);
    write("endobj\n");

    pages.forEach((page, i) => {
        const id = pageId(i);
        const width = PAGE_WIDTH.toFixed(2);
        const height = ((PAGE_WIDTH * page.height) / page.width).toFixed(2);
        startObject(id);
        write(
            `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] ` +
                `/Resources << /XObject << /Im0 ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>\nendobj\n`,
        );
        startObject(id + 1);
        write(
            `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB ` +
                `/BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
        );
        write(page.jpeg);
        write("\nendstream\nendobj\n");
        const drawing = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`;
        startObject(id + 2);
        write(`<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream\nendobj\n`);
    });

    // The table of where each object starts: entries are exactly 20 bytes each
    const xref = length;
    const count = offsets.length;
    write(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let id = 1; id < count; id++) write(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
    write(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

    return new Blob(parts as BlobPart[], { type: "application/pdf" });
}
