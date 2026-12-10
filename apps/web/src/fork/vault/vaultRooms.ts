/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { EventType, KnownMembership, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";
import { sleep } from "matrix-js-sdk/src/utils";

import createRoom from "../../createRoom";
import { createSpace } from "../../components/views/spaces/SpaceCreateMenu";
import { awaitRoomDownSync } from "../../utils/RoomUpgrade";

/**
 * The vault is the space of this name: its rooms are the categories. It is found by its name, so nothing new has to
 * be defined in Matrix; renaming the space takes the rooms out of the vault.
 */
export const VAULT_SPACE_NAME = "Document Vault";

/** How long to wait for a new room's encryption to reach this device before giving up on sending to it. */
const ENCRYPTION_WAIT_MS = 15_000;
const ENCRYPTION_POLL_MS = 500;

/** The vault's space, if the user has one. */
export function findVaultSpace(client: MatrixClient): Room | undefined {
    return client
        .getRooms()
        .find(
            (room) =>
                room.isSpaceRoom() && room.getMyMembership() === KnownMembership.Join && room.name === VAULT_SPACE_NAME,
        );
}

/** The rooms of the vault the user is in, by name. Spaces inside the vault are left out. */
export function vaultRooms(client: MatrixClient, space: Room): Room[] {
    return space.currentState
        .getStateEvents(EventType.SpaceChild)
        .filter((event) => Array.isArray(event.getContent().via))
        .map((event) => client.getRoom(event.getStateKey()))
        .filter(
            (room): room is Room => !!room && room.getMyMembership() === KnownMembership.Join && !room.isSpaceRoom(),
        )
        .sort((a, b) => a.name.localeCompare(b.name));
}

/** Creates the vault's space, private to the user. */
export async function createVaultSpace(client: MatrixClient): Promise<string | null> {
    return createSpace(client, VAULT_SPACE_NAME, false, undefined, undefined, undefined, {}, { andView: false });
}

/**
 * Waits until this device knows the room is encrypted, and fails if it does not learn it in time. Nothing is sent
 * to a room of the vault before that, so a document is never sent unencrypted into a room just created.
 */
export async function ensureEncrypted(client: MatrixClient, roomId: string): Promise<void> {
    const crypto = client.getCrypto();
    if (!crypto) throw new Error("This device cannot encrypt");
    for (let waited = 0; waited < ENCRYPTION_WAIT_MS; waited += ENCRYPTION_POLL_MS) {
        if (await crypto.isEncryptionEnabledInRoom(roomId)) return;
        await sleep(ENCRYPTION_POLL_MS);
    }
    throw new Error(`Room ${roomId} is not encrypted`);
}

/** Creates an encrypted room of this name in the vault and waits until it can be sent to. */
export async function createVaultRoom(client: MatrixClient, space: Room, name: string): Promise<string> {
    const roomId = await createRoom(client, {
        name,
        encryption: true,
        guestAccess: false,
        parentSpace: space,
        andView: false,
        spinner: false,
        inlineErrors: true,
    });
    if (!roomId) throw new Error(`Could not create the room ${name}`);
    await awaitRoomDownSync(client, roomId);
    await ensureEncrypted(client, roomId);
    return roomId;
}
