import {doc, getDoc, onSnapshot} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';

const REWARDS_DOCUMENT = 'caderneta-team-rewards';

function compactSeason(value = '') {
    return String(value).replace(/\D/g, '');
}

function commonLegacyTeamAmount(teamRewards) {
    if (!teamRewards || typeof teamRewards !== 'object' || Array.isArray(teamRewards)) return 0;
    const values = Object.values(teamRewards).filter(value => Number.isSafeInteger(value) && value >= 0);
    if (!values.length || new Set(values).size !== 1) return 0;
    return values[0];
}

function readCadernetaTeamRewards(snapshot, season) {
    if (!snapshot.exists()) return {team: 0, album: 0};

    const data = snapshot.data();
    const key = compactSeason(season);
    const configuredTeamAmount = data?.teamRewardAmounts?.[key];
    const album = data?.albumRewards?.[key];
    return {
        team: Number.isSafeInteger(configuredTeamAmount) && configuredTeamAmount >= 0
            ? configuredTeamAmount
            : commonLegacyTeamAmount(data?.rewards?.[key]),
        album: Number.isSafeInteger(album) && album > 0 ? album : 0
    };
}

// Mantém compatibilidade com páginas que ainda usam a leitura de uma só vez.
export async function loadCadernetaTeamRewards(db, season) {
    const snapshot = await getDoc(doc(db, 'paineis', REWARDS_DOCUMENT));
    return readCadernetaTeamRewards(snapshot, season);
}

export function subscribeCadernetaTeamRewards(db, season, onUpdate, onError = () => {}) {
    let initialSnapshotReceived = false;
    let resolveReady;
    let rejectReady;
    const ready = new Promise((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
    });

    const unsubscribe = onSnapshot(
        doc(db, 'paineis', REWARDS_DOCUMENT),
        snapshot => {
            const rewards = readCadernetaTeamRewards(snapshot, season);
            onUpdate(rewards);
            if (!initialSnapshotReceived) {
                initialSnapshotReceived = true;
                resolveReady(rewards);
            }
        },
        error => {
            if (!initialSnapshotReceived) {
                initialSnapshotReceived = true;
                rejectReady(error);
                return;
            }
            onError(error);
        }
    );

    return {ready, unsubscribe};
}

export async function claimCompletedCadernetaTeamRewards({
    teamReward = 0,
    albumReward = 0,
    season,
    clubs,
    eligiblePlayers,
    stickers,
    playerBelongsToClub,
    callFinance,
    clubIds = null
}) {
    const currentSeason = compactSeason(season);
    const pastedPlayerIds = new Set(stickers
        .filter(sticker => {
            if (sticker.Nacaderneta !== true) return false;
            const stickerSeason = compactSeason(sticker.temporada || sticker.temporadaKey || '');
            return !stickerSeason || stickerSeason === currentSeason;
        })
        .map(sticker => sticker.idplayer));
    const selectedIds = clubIds ? new Set(clubIds) : null;
    const awarded = [];
    const failures = [];

    for (const club of clubs) {
        if (selectedIds && !selectedIds.has(club.id)) continue;
        if (!Number.isSafeInteger(teamReward) || teamReward <= 0) continue;

        const teamPlayerIds = eligiblePlayers
            .filter(player => playerBelongsToClub(player, club.id))
            .map(player => player.id);
        if (!teamPlayerIds.length || !teamPlayerIds.every(playerId => pastedPlayerIds.has(playerId))) continue;

        try {
            const result = await callFinance('claimCadernetaTeamReward', {clubId: club.id});
            if (result?.awarded === true) awarded.push(result);
        } catch (error) {
            failures.push({clubId: club.id, error});
        }
    }

    const albumPlayerIds = eligiblePlayers.map(player => player.id);
    if (Number.isSafeInteger(albumReward) && albumReward > 0 && albumPlayerIds.length &&
        albumPlayerIds.every(playerId => pastedPlayerIds.has(playerId))) {
        try {
            const result = await callFinance('claimCadernetaAlbumReward', {});
            if (result?.awarded === true) awarded.push(result);
        } catch (error) {
            failures.push({album: true, error});
        }
    }

    return {awarded, failures};
}
