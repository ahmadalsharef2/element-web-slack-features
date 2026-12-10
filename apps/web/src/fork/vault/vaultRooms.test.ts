/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { beforeEach, describe, expect, it, vi } from "vitest";
import { KnownMembership, type MatrixClient, type Room } from "matrix-js-sdk/src/matrix";

import createRoom from "../../createRoom";
import { createSpace } from "../../components/views/spaces/SpaceCreateMenu";
import {
    VAULT_SPACE_NAME,
    createVaultRoom,
    createVaultSpace,
    ensureEncrypted,
    findVaultSpace,
    vaultRooms,
} from "./vaultRooms";

vi.mock("../../createRoom", () => ({ default: vi.fn() }));
vi.mock("../../components/views/spaces/SpaceCreateMenu", () => ({ createSpace: vi.fn() }));
vi.mock("../../utils/RoomUpgrade", () => ({ awaitRoomDownSync: vi.fn().mockResolvedValue({}) }));
vi.mock("matrix-js-sdk/src/utils", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    sleep: vi.fn().mockResolvedValue(undefined),
}));

interface FakeRoom {
    roomId: string;
    name: string;
    space?: boolean;
    membership?: string;
    children?: Array<{ id: string; via?: string[] }>;
}

function fakeRoom({ roomId, name, space, membership, children = [] }: FakeRoom): Room {
    return {
        roomId,
        name,
        isSpaceRoom: () => !!space,
        getMyMembership: () => membership ?? KnownMembership.Join,
        currentState: {
            getStateEvents: () =>
                children.map((child) => ({ getStateKey: () => child.id, getContent: () => ({ via: child.via }) })),
        },
    } as unknown as Room;
}

function fakeClient(rooms: Room[], encrypted: boolean[] = [true]): MatrixClient {
    const isEncryptionEnabledInRoom = vi.fn();
    encrypted.forEach((answer) => isEncryptionEnabledInRoom.mockResolvedValueOnce(answer));
    isEncryptionEnabledInRoom.mockResolvedValue(encrypted.at(-1));
    return {
        getRooms: () => rooms,
        getRoom: (id: string) => rooms.find((room) => room.roomId === id) ?? null,
        getCrypto: () => ({ isEncryptionEnabledInRoom }),
    } as unknown as MatrixClient;
}

describe("findVaultSpace", () => {
    it("finds the joined space named Document Vault", () => {
        const vault = fakeRoom({ roomId: "!vault", name: VAULT_SPACE_NAME, space: true });
        const rooms = [
            fakeRoom({ roomId: "!room", name: VAULT_SPACE_NAME }),
            fakeRoom({ roomId: "!left", name: VAULT_SPACE_NAME, space: true, membership: KnownMembership.Leave }),
            vault,
        ];
        expect(findVaultSpace(fakeClient(rooms))).toBe(vault);
        expect(findVaultSpace(fakeClient([]))).toBeUndefined();
    });
});

describe("vaultRooms", () => {
    it("lists the joined rooms of the space by name, leaving out spaces and removed children", () => {
        const space = fakeRoom({
            roomId: "!vault",
            name: VAULT_SPACE_NAME,
            space: true,
            children: [
                { id: "!tax", via: ["example.org"] },
                { id: "!rent", via: ["example.org"] },
                { id: "!removed" },
                { id: "!sub", via: ["example.org"] },
                { id: "!invited", via: ["example.org"] },
                { id: "!unknown", via: ["example.org"] },
            ],
        });
        const client = fakeClient([
            space,
            fakeRoom({ roomId: "!tax", name: "Steuer" }),
            fakeRoom({ roomId: "!rent", name: "Miete" }),
            fakeRoom({ roomId: "!removed", name: "Removed" }),
            fakeRoom({ roomId: "!sub", name: "Sub", space: true }),
            fakeRoom({ roomId: "!invited", name: "Invited", membership: KnownMembership.Invite }),
        ]);
        expect(vaultRooms(client, space).map((room) => room.roomId)).toEqual(["!rent", "!tax"]);
    });
});

describe("createVaultSpace", () => {
    it("creates a private space named Document Vault without opening it", async () => {
        vi.mocked(createSpace).mockResolvedValue("!vault");
        const client = fakeClient([]);
        expect(await createVaultSpace(client)).toBe("!vault");
        expect(createSpace).toHaveBeenCalledWith(
            client,
            VAULT_SPACE_NAME,
            false,
            undefined,
            undefined,
            undefined,
            {},
            { andView: false },
        );
    });
});

describe("ensureEncrypted", () => {
    it("waits until the room is known to be encrypted", async () => {
        await expect(ensureEncrypted(fakeClient([], [false, false, true]), "!room")).resolves.toBeUndefined();
    });

    it("fails when the room never becomes encrypted", async () => {
        await expect(ensureEncrypted(fakeClient([], [false]), "!room")).rejects.toThrow("not encrypted");
    });

    it("fails without crypto", async () => {
        const client = { getCrypto: () => undefined } as unknown as MatrixClient;
        await expect(ensureEncrypted(client, "!room")).rejects.toThrow("cannot encrypt");
    });
});

describe("createVaultRoom", () => {
    beforeEach(() => vi.mocked(createRoom).mockReset());

    it("creates an encrypted room in the space and waits until it is encrypted", async () => {
        vi.mocked(createRoom).mockResolvedValue("!new");
        const space = fakeRoom({ roomId: "!vault", name: VAULT_SPACE_NAME, space: true });
        const client = fakeClient([]);

        expect(await createVaultRoom(client, space, "Zahnarzt")).toBe("!new");
        expect(createRoom).toHaveBeenCalledWith(
            client,
            expect.objectContaining({ name: "Zahnarzt", encryption: true, parentSpace: space, andView: false }),
        );
    });

    it("fails when the room could not be created", async () => {
        vi.mocked(createRoom).mockResolvedValue(null);
        const space = fakeRoom({ roomId: "!vault", name: VAULT_SPACE_NAME, space: true });
        await expect(createVaultRoom(fakeClient([]), space, "Zahnarzt")).rejects.toThrow("Could not create");
    });
});
