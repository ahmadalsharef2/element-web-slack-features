/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import { _t } from "../../languageHandler";
import ContentMessages from "../../ContentMessages";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { type ActionPayload } from "../../dispatcher/payloads";
import { type RoomUpload } from "../../models/RoomUpload";

/**
 * Sends a document to a room with its text, and fails when it was not sent. The app's upload reports a failure
 * only by a dialog and an `UploadFailed` action, so the vault would otherwise drop a document that never arrived.
 * A file over the server's upload limit fails before anything is uploaded.
 */
export async function sendDocument(
    client: MatrixClient,
    roomId: string,
    file: File,
    text: string | undefined,
): Promise<void> {
    const limit = (await client.getMediaConfig().catch(() => undefined))?.["m.upload.size"];
    if (limit !== undefined && file.size > limit) {
        throw new Error(
            _t("document_vault|too_large", { name: file.name, limit: `${Math.floor(limit / 1024 / 1024)} MB` }),
        );
    }

    let failed = false;
    const ref = defaultDispatcher.register((payload: ActionPayload) => {
        if (payload.action !== Action.UploadFailed && payload.action !== Action.UploadCanceled) return;
        const upload = payload.upload as RoomUpload | undefined;
        if (upload?.roomId === roomId && upload.fileName === file.name) failed = true;
    });
    try {
        await ContentMessages.sharedInstance().sendContentToRoom(
            file,
            roomId,
            undefined,
            client,
            undefined,
            undefined,
            undefined,
            undefined,
            text,
        );
        // The failure is dispatched on a timer, after the upload has returned: let it arrive
        await new Promise((resolve) => window.setTimeout(resolve, 0));
    } finally {
        defaultDispatcher.unregister(ref);
    }
    if (failed) throw new Error(_t("document_vault|not_sent", { name: file.name }));
}
