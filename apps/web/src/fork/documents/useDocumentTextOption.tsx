/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import React, { useCallback, useRef, useState, type JSX } from "react";

import { _t } from "../../languageHandler";
import { useFeatureEnabled } from "../../hooks/useSettings";
import LabelledCheckbox from "../../components/views/elements/LabelledCheckbox";
import { isReadableImage, readImageTexts } from "./readImageText";

/** Remembers on this device whether the person wants the text read, for the next upload. */
const CHOICE_KEY = "mx_fork_read_document_text";

/** What the upload dialog needs to offer reading the text in its pictures. */
export interface DocumentTextOption {
    /** The checkbox, with the progress under it while reading; null when there is nothing to offer. */
    option: JSX.Element | null;
    /** Whether pictures are being read now. */
    busy: boolean;
    /**
     * Reads the pictures if the person chose to, then calls `send` with one text per file. Without anything to read
     * it calls `send` at once, with no texts. It never calls `send` when reading is cancelled, or when reading is
     * already going on.
     */
    withTexts: (send: (texts?: (string | undefined)[]) => void) => void;
    /** Stops reading, for when the dialog is closed. */
    cancel: () => void;
}

/**
 * Offers, in the upload dialog, to read the text in the pictures being sent, so that search finds them by their
 * words. Only with the `feature_document_text` lab on and a picture among the files.
 */
export function useDocumentTextOption(files: File[]): DocumentTextOption {
    const enabled = useFeatureEnabled("feature_document_text") && files.some(isReadableImage);
    const [checked, setChecked] = useState(() => localStorage.getItem(CHOICE_KEY) !== "false");
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const abort = useRef<AbortController | null>(null);

    const onChange = useCallback((value: boolean): void => {
        setChecked(value);
        localStorage.setItem(CHOICE_KEY, String(value));
    }, []);

    const withTexts = useCallback(
        (send: (texts?: (string | undefined)[]) => void): void => {
            if (!enabled || !checked) return send();
            if (abort.current) return;

            const controller = new AbortController();
            abort.current = controller;
            // Shown at once: the first time, loading the reader takes a while before the first picture is read
            setProgress({ done: 0, total: files.filter(isReadableImage).length });
            void readImageTexts(files, (done, total) => setProgress({ done, total }), controller.signal).then(
                (texts) => {
                    abort.current = null;
                    setProgress(null);
                    if (!controller.signal.aborted) send(texts);
                },
            );
        },
        [enabled, checked, files],
    );

    const cancel = useCallback((): void => abort.current?.abort(), []);

    const option = enabled ? (
        <LabelledCheckbox
            className="mx_UploadConfirmDialog_documentText"
            value={checked}
            disabled={progress !== null}
            onChange={onChange}
            label={_t("upload_file|read_text")}
            byline={
                progress
                    ? _t("upload_file|reading_text", { done: progress.done + 1, total: progress.total })
                    : undefined
            }
        />
    ) : null;

    return { option, busy: progress !== null, withTexts, cancel };
}
