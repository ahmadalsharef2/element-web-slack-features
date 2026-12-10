/*
Copyright 2026 Ahmad

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** A room of the vault, as far as choosing one needs. */
export interface VaultRoomChoice {
    roomId: string;
    name: string;
}

/** Names shorter than this are matched as whole words only, so "Kfz" does not match inside an unrelated word. */
const SHORT_NAME = 4;

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** How often the room's name appears in the text, ignoring case; a long name also counts inside longer words. */
export function countName(text: string, name: string): number {
    const word = name.trim();
    if (!word) return 0;
    const pattern =
        word.length < SHORT_NAME
            ? new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?![\\p{L}\\p{N}])`, "giu")
            : new RegExp(escapeRegExp(word), "giu");
    return text.match(pattern)?.length ?? 0;
}

/**
 * The room whose name appears most often in the document's text, or undefined when no name appears. On a tie the
 * longer name wins, so "Zahnarzt" beats "Arzt" and a general name such as "Rechnung" loses to any other.
 */
export function suggestRoom(text: string | undefined, rooms: VaultRoomChoice[]): string | undefined {
    if (!text) return undefined;
    let best: { roomId: string; count: number; length: number } | undefined;
    for (const room of rooms) {
        const count = countName(text, room.name);
        if (count === 0) continue;
        const length = room.name.trim().length;
        if (!best || count > best.count || (count === best.count && length > best.length)) {
            best = { roomId: room.roomId, count, length };
        }
    }
    return best?.roomId;
}
