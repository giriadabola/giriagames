import {collection, getDocs, getDocsFromServer, query, runTransaction, where} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';

export function stickerMatchesSeason(sticker, season) {
    const stickerSeason = String(sticker.temporada || sticker.temporadaKey || '').replace(/\//g, '').trim();
    return !stickerSeason || stickerSeason === season;
}

export function getPastedPlayerIds(stickers, season) {
    return new Set(stickers
        .filter(sticker => sticker.Nacaderneta === true && stickerMatchesSeason(sticker, season))
        .map(sticker => sticker.idplayer));
}

function readSticker(snapshot) {
    return {...snapshot.data(), id: snapshot.id};
}

async function readOwnedStickers(transaction, references, userId, playerId) {
    const snapshots = await Promise.all(references.map(reference => transaction.get(reference)));
    return snapshots
        .filter(snapshot => snapshot.exists())
        .map(snapshot => ({reference: snapshot.ref, sticker: readSticker(snapshot)}))
        .filter(({sticker}) => sticker.userId === userId && sticker.idplayer === playerId);
}

async function recoverPlayerDuplicates(db, references, userId, playerId, season) {
    return runTransaction(db, async transaction => {
        const ownedStickers = await readOwnedStickers(transaction, references, userId, playerId);
        const pastedStickers = ownedStickers.filter(({sticker}) =>
            sticker.Nacaderneta === true && stickerMatchesSeason(sticker, season));

        // A primeira cópia é a mesma que o álbum já apresentava.
        const duplicates = pastedStickers.slice(1);
        for (const {reference, sticker} of duplicates) {
            transaction.update(reference, {Nacaderneta: false});
            sticker.Nacaderneta = false;
        }

        return ownedStickers.map(({sticker}) => sticker);
    });
}

export async function loadUserStickerInventory(db, userId, season) {
    const snapshot = await getDocs(query(collection(db, 'caderneta'), where('userId', '==', userId)));
    const stickers = new Map(snapshot.docs.map(document => [document.id, readSticker(document)]));
    const groups = new Map();

    for (const document of snapshot.docs) {
        const sticker = stickers.get(document.id);
        if (!sticker.idplayer || !stickerMatchesSeason(sticker, season)) continue;
        if (!groups.has(sticker.idplayer)) groups.set(sticker.idplayer, []);
        groups.get(sticker.idplayer).push({reference: document.ref, sticker});
    }

    let recoveryPending = false;
    const duplicateGroups = [...groups].filter(([, group]) =>
        group.filter(({sticker}) => sticker.Nacaderneta === true).length > 1);

    if (snapshot.metadata.fromCache) {
        return {stickers: [...stickers.values()], recoveryPending: duplicateGroups.length > 0, fromCache: true};
    }

    for (const [playerId, group] of duplicateGroups) {
        try {
            const recovered = await recoverPlayerDuplicates(db, group.map(entry => entry.reference), userId, playerId, season);
            const recoveredIds = new Set(recovered.map(sticker => sticker.id));
            for (const {sticker} of group) {
                if (!recoveredIds.has(sticker.id)) stickers.delete(sticker.id);
            }
            recovered.forEach(sticker => stickers.set(sticker.id, sticker));
        } catch (error) {
            recoveryPending = true;
            console.warn('Não foi possível recuperar os cromos repetidos deste jogador:', playerId, error);
        }
    }

    return {stickers: [...stickers.values()], recoveryPending, fromCache: false};
}

export async function pasteUserSticker(db, userId, playerId, stickerId, season) {
    // Lê todas as cópias do jogador antes da transação para impedir colagens repetidas
    // também quando o utilizador tem duas páginas abertas.
    const snapshot = await getDocsFromServer(query(collection(db, 'caderneta'),
        where('userId', '==', userId), where('idplayer', '==', playerId)));
    const references = snapshot.docs.map(document => document.ref);

    return runTransaction(db, async transaction => {
        const ownedStickers = await readOwnedStickers(transaction, references, userId, playerId);
        const seasonStickers = ownedStickers.filter(({sticker}) => stickerMatchesSeason(sticker, season));
        const target = seasonStickers.find(({sticker}) => sticker.id === stickerId);
        const result = status => ({status, stickers: ownedStickers.map(({sticker}) => sticker)});

        if (seasonStickers.some(({sticker}) => sticker.Nacaderneta === true)) return result('already-pasted');
        if (!target) return result('unavailable');

        transaction.update(target.reference, {Nacaderneta: true, emTroca: false});
        target.sticker.Nacaderneta = true;
        target.sticker.emTroca = false;
        return result('pasted');
    });
}
