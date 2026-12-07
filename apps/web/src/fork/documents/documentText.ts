/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { IContent } from "matrix-js-sdk/src/matrix";

/**
 * Where a file event keeps the text read from its picture. Other clients do not know the key and show nothing of
 * it; in an encrypted room it is encrypted with the rest of the content.
 */
export const DOCUMENT_TEXT_KEY = "com.ahmadalsharef.libermsg.text";

/** Where the copy handed to the search index keeps the `body` and `filename` the event really has. */
const ORIGINAL_KEY = "com.ahmadalsharef.libermsg.original";

/** An event may not be larger than 65 KB, and the text is sent with the rest of the content. */
export const MAX_DOCUMENT_TEXT_LENGTH = 30_000;

/** Tidies text read from a picture: no trailing spaces, at most one empty line in a row, and not too long. */
export function cleanDocumentText(text: string): string {
    return text
        .split("\n")
        .map((line) => line.trimEnd())
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, MAX_DOCUMENT_TEXT_LENGTH);
}

/** The content fields to add to a file event for its text; nothing when there is no text. */
export function documentTextContent(text: string | undefined): Record<string, string> {
    const cleaned = text ? cleanDocumentText(text) : "";
    return cleaned ? { [DOCUMENT_TEXT_KEY]: cleaned } : {};
}

/**
 * The content to hand the search index. The index searches `body` only, so a file event with text gets a `body` of
 * its caption and its text, and keeps its file name in `filename`, which makes a search result show the picture
 * with the text under it. Other content is returned as it is.
 */
export function contentForIndex(content: IContent): IContent {
    const text = content[DOCUMENT_TEXT_KEY];
    if (typeof text !== "string" || !text) return content;

    // With a caption, `body` is the caption and `filename` the file name (MSC2530); without one, `body` is the name
    const caption = content.filename && content.body !== content.filename ? content.body : undefined;
    return {
        ...content,
        body: [caption, text].filter(Boolean).join("\n\n"),
        filename: content.filename ?? content.body,
        [ORIGINAL_KEY]: { body: content.body, filename: content.filename },
    };
}

/** Undoes {@link contentForIndex}, for events read back from the index that are shown as they were sent. */
export function contentFromIndex(content: IContent): IContent {
    const original = content[ORIGINAL_KEY];
    if (!original || typeof original !== "object") return content;

    const { [ORIGINAL_KEY]: _, ...rest } = content;
    const restored: IContent = { ...rest, body: original.body };
    if (original.filename === undefined) delete restored.filename;
    else restored.filename = original.filename;
    return restored;
}
