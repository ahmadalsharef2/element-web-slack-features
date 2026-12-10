/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * The Document Vault tab: scan a letter with the camera or upload any files, and send each document to a room of
 * the vault. A room is a category, and the room whose name appears in a document's text is suggested. The text is
 * read on this device and sent inside the encrypted event, so search finds the document by its words.
 */

import React, { type ChangeEvent, type JSX, useCallback, useEffect, useRef, useState } from "react";
import { ClientEvent, RoomEvent, RoomStateEvent, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";
import DocumentIcon from "@vector-im/compound-design-tokens/assets/web/icons/document";
import TakePhotoIcon from "@vector-im/compound-design-tokens/assets/web/icons/take-photo";
import AttachmentIcon from "@vector-im/compound-design-tokens/assets/web/icons/attachment";

import { _t } from "../../languageHandler";
import { ModuleApi } from "../../modules/Api";
import { MatrixClientPeg } from "../../MatrixClientPeg";
import { useMatrixClientContext } from "../../contexts/MatrixClientContext";
import defaultDispatcher from "../../dispatcher/dispatcher";
import { Action } from "../../dispatcher/actions";
import { type ViewRoomPayload } from "../../dispatcher/payloads/ViewRoomPayload";
import ContentMessages from "../../ContentMessages";
import AccessibleButton from "../../components/views/elements/AccessibleButton";
import Field from "../../components/views/elements/Field";
import { readDocumentText, readPagesText } from "./readDocumentText";
import { jpegPagesToPdf, photoToJpegPage } from "./scanToPdf";
import { suggestRoom } from "./suggestRoom";
import {
    VAULT_SPACE_NAME,
    createVaultRoom,
    createVaultSpace,
    ensureEncrypted,
    findVaultSpace,
    vaultRooms,
} from "./vaultRooms";

/** The screen (`#/vault`) and the space bar key of the tab. */
export const VAULT_TAB = "vault";
/** The choice in a document's room list that makes a new room. */
const NEW_ROOM = "new";
/** How much of a document's text is shown before sending, so the person sees it was read. */
const PREVIEW_LENGTH = 160;

/** A document read and waiting to be sent. */
interface Draft {
    key: string;
    file: File;
    text?: string;
    /** A room ID, {@link NEW_ROOM}, or "" while none is chosen. */
    target: string;
    /** The name of the new room, when the target is {@link NEW_ROOM}. */
    newName: string;
}

/** The vault's space and rooms, kept up to date as rooms are joined, named and added. */
function useVault(client: MatrixClient): { space?: Room; rooms: Room[] } {
    const read = useCallback((): { space?: Room; rooms: Room[] } => {
        const space = findVaultSpace(client);
        return { space, rooms: space ? vaultRooms(client, space) : [] };
    }, [client]);
    const [vault, setVault] = useState(read);

    useEffect(() => {
        const update = (): void => setVault(read());
        update();
        client.on(ClientEvent.Room, update);
        client.on(RoomEvent.MyMembership, update);
        client.on(RoomEvent.Name, update);
        client.on(RoomStateEvent.Events, update);
        return () => {
            client.off(ClientEvent.Room, update);
            client.off(RoomEvent.MyMembership, update);
            client.off(RoomEvent.Name, update);
            client.off(RoomStateEvent.Events, update);
        };
    }, [client, read]);
    return vault;
}

/** A page of a scan, shown small, with a button to take it out. */
function PageThumb({ file, number, onRemove }: { file: File; number: number; onRemove: () => void }): JSX.Element {
    const [url, setUrl] = useState<string>();
    useEffect(() => {
        const objectUrl = URL.createObjectURL(file);
        setUrl(objectUrl);
        return () => URL.revokeObjectURL(objectUrl);
    }, [file]);

    return (
        <li className="mx_DocumentVault_page">
            {url && <img src={url} alt={_t("document_vault|page", { number })} />}
            <AccessibleButton
                kind="danger_inline"
                onClick={onRemove}
                aria-label={_t("document_vault|remove_page", { number })}
            >
                {_t("action|remove")}
            </AccessibleButton>
        </li>
    );
}

/** A key for a page or a document, unique on this page. */
const newKey = (): string => crypto.randomUUID();

/** The file name of a scan made now, such as "Scan 2026-12-10 14.30.pdf". */
export function scanFileName(now = new Date()): string {
    const pad = (n: number): string => String(n).padStart(2, "0");
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    return `${_t("document_vault|scan_name", { date, time: `${pad(now.getHours())}.${pad(now.getMinutes())}` })}.pdf`;
}

/** The page of the tab. */
export function VaultPage(): JSX.Element {
    const client = useMatrixClientContext();
    const { space, rooms } = useVault(client);
    const [pages, setPages] = useState<Array<{ key: string; file: File }>>([]);
    const [drafts, setDrafts] = useState<Draft[]>([]);
    const [busy, setBusy] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const cameraInput = useRef<HTMLInputElement>(null);
    const galleryInput = useRef<HTMLInputElement>(null);
    const uploadInput = useRef<HTMLInputElement>(null);

    // Each picker gives its files once: emptied, it can pick the same file again
    const takeFiles = (event: ChangeEvent<HTMLInputElement>): File[] => {
        const files = [...(event.target.files ?? [])];
        event.target.value = "";
        return files;
    };

    const addDrafts = (read: Array<{ file: File; text?: string }>): void => {
        const choices = rooms.map((room) => ({ roomId: room.roomId, name: room.name }));
        setDrafts((prev) => [
            ...prev,
            ...read.map(({ file, text }) => {
                const suggested = suggestRoom(text, choices);
                return {
                    key: newKey(),
                    file,
                    text,
                    target: suggested ?? (rooms.length ? "" : NEW_ROOM),
                    newName: "",
                };
            }),
        ]);
    };

    const onCreateVault = async (): Promise<void> => {
        setBusy(_t("common|loading"));
        try {
            await createVaultSpace(client);
        } catch (e) {
            logger.error("Could not create the vault", e);
            setNotice(_t("document_vault|error", { error: String(e) }));
        } finally {
            setBusy(null);
        }
    };

    const onPages = (event: ChangeEvent<HTMLInputElement>): void => {
        const files = takeFiles(event);
        setNotice(null);
        setPages((prev) => [...prev, ...files.map((file) => ({ key: newKey(), file }))]);
    };

    const onScanDone = async (): Promise<void> => {
        const scanned = pages.map((page) => page.file);
        setBusy(_t("document_vault|reading", { done: 1, total: scanned.length }));
        try {
            const text = await readPagesText(scanned, (done, total) =>
                setBusy(_t("document_vault|reading", { done: done + 1, total })),
            );
            const pdf = jpegPagesToPdf(await Promise.all(scanned.map((page) => photoToJpegPage(page))));
            addDrafts([{ file: new File([pdf], scanFileName(), { type: "application/pdf" }), text }]);
            setPages([]);
        } catch (e) {
            logger.error("Could not make a PDF of the scan", e);
            setNotice(_t("document_vault|scan_error"));
        } finally {
            setBusy(null);
        }
    };

    const onUpload = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
        const files = takeFiles(event);
        if (!files.length) return;
        setNotice(null);
        const read: Array<{ file: File; text?: string }> = [];
        for (const [i, file] of files.entries()) {
            setBusy(_t("document_vault|reading", { done: i + 1, total: files.length }));
            read.push({ file, text: await readDocumentText(file) });
        }
        addDrafts(read);
        setBusy(null);
    };

    const updateDraft = (key: string, change: Partial<Draft>): void =>
        setDrafts((prev) => prev.map((draft) => (draft.key === key ? { ...draft, ...change } : draft)));

    const ready =
        drafts.length > 0 && drafts.every((draft) => (draft.target === NEW_ROOM ? draft.newName.trim() : draft.target));

    const onSend = async (): Promise<void> => {
        if (!space) return;
        setBusy(_t("document_vault|sending"));
        // Two documents for the same new room go to one room, and a new name that is already a room goes there
        const byName = new Map(rooms.map((room) => [room.name.trim().toLowerCase(), room.roomId]));
        const sentTo = new Set<string>();
        const left = [...drafts];
        try {
            while (left.length) {
                const draft = left[0];
                let roomId = draft.target;
                let name = rooms.find((room) => room.roomId === roomId)?.name ?? "";
                if (roomId === NEW_ROOM) {
                    name = draft.newName.trim();
                    roomId = byName.get(name.toLowerCase()) ?? (await createVaultRoom(client, space, name));
                    byName.set(name.toLowerCase(), roomId);
                }
                await ensureEncrypted(client, roomId);
                await ContentMessages.sharedInstance().sendContentToRoom(
                    draft.file,
                    roomId,
                    undefined,
                    client,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    draft.text,
                );
                sentTo.add(name);
                left.shift();
                setDrafts([...left]);
            }
            setNotice(_t("document_vault|sent", { rooms: [...sentTo].join(", ") }));
        } catch (e) {
            logger.error("Could not send to the vault", e);
            setNotice(_t("document_vault|error", { error: e instanceof Error ? e.message : String(e) }));
        } finally {
            setBusy(null);
        }
    };

    const openRoom = (roomId: string): void => {
        defaultDispatcher.dispatch<ViewRoomPayload>({
            action: Action.ViewRoom,
            room_id: roomId,
            metricsTrigger: undefined,
        });
    };

    let body: JSX.Element;
    if (!space) {
        body = (
            <div className="mx_DocumentVault_intro">
                <p>{_t("document_vault|intro")}</p>
                <AccessibleButton kind="primary" onClick={onCreateVault} disabled={!!busy}>
                    {_t("document_vault|create")}
                </AccessibleButton>
            </div>
        );
    } else if (pages.length) {
        body = (
            <div className="mx_DocumentVault_scan">
                <ol className="mx_DocumentVault_pages">
                    {pages.map(({ key, file }, i) => (
                        <PageThumb
                            key={key}
                            file={file}
                            number={i + 1}
                            onRemove={() => setPages((prev) => prev.filter((page) => page.key !== key))}
                        />
                    ))}
                </ol>
                <div className="mx_DocumentVault_buttons">
                    <AccessibleButton
                        kind="primary_outline"
                        onClick={() => cameraInput.current?.click()}
                        disabled={!!busy}
                    >
                        {_t("document_vault|add_page")}
                    </AccessibleButton>
                    <AccessibleButton
                        kind="primary_outline"
                        onClick={() => galleryInput.current?.click()}
                        disabled={!!busy}
                    >
                        {_t("document_vault|add_pictures")}
                    </AccessibleButton>
                    <AccessibleButton kind="primary" onClick={onScanDone} disabled={!!busy}>
                        {_t("action|done")}
                    </AccessibleButton>
                    <AccessibleButton kind="secondary" onClick={() => setPages([])} disabled={!!busy}>
                        {_t("action|cancel")}
                    </AccessibleButton>
                </div>
            </div>
        );
    } else if (drafts.length) {
        body = (
            <div className="mx_DocumentVault_drafts">
                <ul>
                    {drafts.map((draft) => (
                        <li key={draft.key} className="mx_DocumentVault_draft">
                            <div className="mx_DocumentVault_draftName">{draft.file.name}</div>
                            <div className="mx_DocumentVault_draftText">
                                {draft.text
                                    ? draft.text.slice(0, PREVIEW_LENGTH).replace(/\s+/g, " ")
                                    : _t("document_vault|no_text")}
                            </div>
                            <Field
                                element="select"
                                label={_t("document_vault|goes_to")}
                                value={draft.target}
                                onChange={(e: ChangeEvent<HTMLSelectElement>) =>
                                    updateDraft(draft.key, { target: e.target.value })
                                }
                                disabled={!!busy}
                            >
                                <option value="" disabled>
                                    {_t("document_vault|choose_room")}
                                </option>
                                {rooms.map((room) => (
                                    <option key={room.roomId} value={room.roomId}>
                                        {room.name}
                                    </option>
                                ))}
                                <option value={NEW_ROOM}>{_t("document_vault|new_room")}</option>
                            </Field>
                            {draft.target === NEW_ROOM && (
                                <Field
                                    label={_t("document_vault|new_room_name")}
                                    value={draft.newName}
                                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                                        updateDraft(draft.key, { newName: e.target.value })
                                    }
                                    disabled={!!busy}
                                />
                            )}
                            <AccessibleButton
                                kind="danger_inline"
                                onClick={() => setDrafts((prev) => prev.filter((d) => d.key !== draft.key))}
                                disabled={!!busy}
                            >
                                {_t("action|remove")}
                            </AccessibleButton>
                        </li>
                    ))}
                </ul>
                <div className="mx_DocumentVault_buttons">
                    <AccessibleButton kind="primary" onClick={onSend} disabled={!!busy || !ready}>
                        {_t("document_vault|send")}
                    </AccessibleButton>
                    <AccessibleButton kind="secondary" onClick={() => setDrafts([])} disabled={!!busy}>
                        {_t("action|cancel")}
                    </AccessibleButton>
                </div>
            </div>
        );
    } else {
        body = (
            <>
                <div className="mx_DocumentVault_actions">
                    <AccessibleButton
                        className="mx_DocumentVault_action"
                        onClick={() => cameraInput.current?.click()}
                        disabled={!!busy}
                    >
                        <TakePhotoIcon />
                        <strong>{_t("document_vault|scan")}</strong>
                        <span>{_t("document_vault|scan_description")}</span>
                    </AccessibleButton>
                    <AccessibleButton
                        className="mx_DocumentVault_action"
                        onClick={() => uploadInput.current?.click()}
                        disabled={!!busy}
                    >
                        <AttachmentIcon />
                        <strong>{_t("action|upload")}</strong>
                        <span>{_t("document_vault|upload_description")}</span>
                    </AccessibleButton>
                </div>
                <h3>{_t("document_vault|categories")}</h3>
                {rooms.length ? (
                    <ul className="mx_DocumentVault_rooms">
                        {rooms.map((room) => (
                            <li key={room.roomId}>
                                <AccessibleButton kind="link_inline" onClick={() => openRoom(room.roomId)}>
                                    {room.name}
                                </AccessibleButton>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p>{_t("document_vault|no_categories")}</p>
                )}
            </>
        );
    }

    return (
        <div className="mx_DocumentVault">
            <h2>{_t("document_vault|title")}</h2>
            {body}
            {busy && (
                <p className="mx_DocumentVault_busy" role="status">
                    {busy}
                </p>
            )}
            {notice && (
                <p className="mx_DocumentVault_notice" role="status">
                    {notice}
                </p>
            )}
            {/* On a phone, `capture` opens the camera; a page is one photo, and more pages are more photos */}
            <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={onPages} />
            <input ref={galleryInput} type="file" accept="image/*" multiple hidden onChange={onPages} />
            <input ref={uploadInput} type="file" multiple hidden onChange={onUpload} />
        </div>
    );
}

/** Adds the Document Vault tab to the space bar. Its room list is the rooms of the vault. */
export function registerDocumentVaultTab(): void {
    ModuleApi.instance.navigation.registerLocationRenderer(VAULT_TAB, () => <VaultPage />);
    ModuleApi.instance.extras.setSpacePanelItem(VAULT_TAB, {
        // Set at start, before translations load; the same name as the vault's space
        label: VAULT_SPACE_NAME,
        icon: <DocumentIcon />,
        onSelected: () => {
            window.location.hash = `#/${VAULT_TAB}`;
        },
    });
    ModuleApi.instance.extras.getVisibleRoomBySpaceKey(VAULT_TAB, () => {
        const client = MatrixClientPeg.get();
        const space = client && findVaultSpace(client);
        return space ? vaultRooms(client, space).map((room) => room.roomId) : [];
    });
}
