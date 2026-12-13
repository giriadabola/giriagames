const {createHash} = require('node:crypto');
const {HttpsError} = require('firebase-functions/v2/https');
const {callable, buildFinanceCommon, readWallet} = require('./finance-common');
const {eligiblePlayers} = require('./caderneta-purchases');

const TEAM_REWARDS_DOC = 'caderneta-team-rewards';

function normalizeClubText(value = '') {
    return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function clubLookupKeys(value) {
    const normalized = normalizeClubText(value);
    if (!normalized) return [];
    const compact = normalized.replace(/\s+/g, '');
    const words = normalized.split(/\s+/).filter(Boolean);
    const acronym = words.map(word => word[0]).join('');
    return [normalized, compact, acronym].filter(Boolean);
}

function playerBelongsToClub(player, targetClub, clubs) {
    if (player.clubeId && clubs.some(club => club.id === player.clubeId)) {
        return player.clubeId === targetClub.id;
    }

    const playerKeys = new Set(clubLookupKeys(player.clube || ''));
    if (!playerKeys.size) return false;

    const resolvedClub = clubs.find(club => {
        const clubValues = [club.nome, club.nome_en, club.codigoUrl];
        const clubKeys = new Set(clubValues.flatMap(clubLookupKeys));
        return [...playerKeys].some(key => clubKeys.has(key));
    });
    return resolvedClub?.id === targetClub.id;
}

function hasCadernetaAccess(user) {
    const legacy = user.minigames?.caderneta;
    const modern = user.miniGames;
    const modernCaderneta = Array.isArray(modern) ? null : modern?.caderneta;
    return user.permissoes?.caderneta === 'yes' ||
        legacy === 'on' || legacy === true ||
        modernCaderneta === true || modernCaderneta?.estado === true ||
        (Array.isArray(modern) && modern.includes('caderneta'));
}

function commonLegacyTeamAmount(teamRewards) {
    if (!teamRewards || typeof teamRewards !== 'object' || Array.isArray(teamRewards)) return undefined;
    const values = Object.values(teamRewards).filter(value => Number.isSafeInteger(value) && value >= 0);
    if (!values.length || new Set(values).size !== 1) return undefined;
    return values[0];
}

function buildCadernetaRewardFunction({admin, db, getLatestSeason, compactSeason}, rewardType) {
    const {writeWallet, movement} = buildFinanceCommon({admin, db});
    const isAlbumReward = rewardType === 'album';

    return callable(async request => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError('unauthenticated', 'É necessário iniciar sessão.');

        const clubId = request.data?.clubId;
        if (!isAlbumReward && (typeof clubId !== 'string' || !clubId.trim() || clubId.includes('/') || clubId.length > 180)) {
            throw new HttpsError('invalid-argument', 'Equipa inválida.');
        }

        const season = await getLatestSeason();
        if (typeof season !== 'string' || !/^\d{4}\/\d{4}$/.test(season)) {
            throw new HttpsError('failed-precondition', 'Época inválida.');
        }
        const seasonKey = compactSeason(season);
        const userRef = db.collection('users').doc(uid);
        const clubRef = isAlbumReward ? null : db.collection('clubes').doc(clubId);
        const rewardsRef = db.collection('paineis').doc(TEAM_REWARDS_DOC);
        // A mesma pessoa pode ganhar em equipas diferentes, mas só uma vez por equipa e época.
        const claimId = createHash('sha256')
            .update(isAlbumReward ? `${uid}:${seasonKey}:album:entire` : `${uid}:${seasonKey}:${clubId}`)
            .digest('hex');
        const claimRef = db.collection('cadernetaTeamRewardClaims').doc(claimId);

        return db.runTransaction(async tx => {
            const userSnap = await tx.get(userRef);
            if (!userSnap.exists || userSnap.data().aceite !== 'Yes') {
                throw new HttpsError('permission-denied', 'O utilizador não tem acesso à Caderneta.');
            }
            const user = userSnap.data();
            if (!hasCadernetaAccess(user)) {
                throw new HttpsError('permission-denied', 'O utilizador não tem acesso à Caderneta.');
            }

            const claimSnap = await tx.get(claimRef);
            if (claimSnap.exists) return {awarded: false, alreadyClaimed: true};

            const rewardReads = [tx.get(rewardsRef)];
            if (!isAlbumReward) rewardReads.push(tx.get(clubRef));
            const [rewardsSnap, clubSnap] = await Promise.all(rewardReads);
            if (!isAlbumReward && !clubSnap.exists) throw new HttpsError('not-found', 'Equipa não encontrada.');

            const rewardSettings = rewardsSnap.data() || {};
            const configuredTeamAmount = rewardSettings.teamRewardAmounts?.[seasonKey];
            const configuredAmount = isAlbumReward
                ? rewardSettings.albumRewards?.[seasonKey]
                : Number.isSafeInteger(configuredTeamAmount) && configuredTeamAmount >= 0
                    ? configuredTeamAmount
                    : commonLegacyTeamAmount(rewardSettings.rewards?.[seasonKey]);
            if (configuredAmount === undefined || configuredAmount === null) {
                return {awarded: false, configured: false};
            }
            if (!Number.isSafeInteger(configuredAmount) || configuredAmount < 0) {
                throw new HttpsError('failed-precondition', 'O prémio está mal configurado.');
            }
            if (configuredAmount === 0) return {awarded: false, configured: true};

            const [playersSnap, stickersSnap, seasonsSnap, clubsSnap] = await Promise.all([
                tx.get(db.collection('jogadores')),
                tx.get(db.collection('caderneta').where('userId', '==', uid)),
                tx.get(db.collection('settings').doc('temporadas')),
                isAlbumReward ? Promise.resolve(null) : tx.get(db.collection('clubes'))
            ]);
            const configuredSeasons = seasonsSnap.data()?.temporadas || [];
            const baseSeason = [...configuredSeasons].sort()[0] || '2025/2026';
            const activePlayers = eligiblePlayers(playersSnap, season, baseSeason);
            let targetPlayers = activePlayers;
            let clubName = null;

            if (!isAlbumReward) {
                const clubs = clubsSnap.docs.map(doc => ({...doc.data(), id: doc.id}));
                const targetClub = clubs.find(club => club.id === clubId);
                if (!targetClub) throw new HttpsError('not-found', 'Equipa não encontrada.');
                targetPlayers = activePlayers.filter(player => playerBelongsToClub(player, targetClub, clubs));
                clubName = targetClub.nome || clubId;
            }

            if (!targetPlayers.length) return {awarded: false, complete: false};

            const pastedPlayerIds = new Set(stickersSnap.docs
                .map(doc => doc.data())
                .filter(sticker => {
                    if (sticker.Nacaderneta !== true) return false;
                    const stickerSeason = compactSeason(sticker.temporada || sticker.temporadaKey || '');
                    return !stickerSeason || stickerSeason === seasonKey;
                })
                .map(sticker => sticker.idplayer));
            const isComplete = targetPlayers.every(player => pastedPlayerIds.has(player.id));
            if (!isComplete) return {awarded: false, complete: false};

            const previousBalance = readWallet(user, season, 'gcoins');
            const newBalance = previousBalance + configuredAmount;
            if (!Number.isSafeInteger(newBalance)) {
                throw new HttpsError('failed-precondition', 'O saldo de gCoins ultrapassaria o limite permitido.');
            }

            const rewardDescription = isAlbumReward
                ? 'Prémio por completar a Caderneta inteira'
                : `Prémio por completar a Caderneta de ${clubName}`;
            const timestamp = admin.firestore.FieldValue.serverTimestamp();
            writeWallet(tx, userRef, season, 'gcoins', newBalance);
            const movementId = movement(tx, {
                descricao: rewardDescription,
                para: uid,
                de: 'Caderneta',
                estado: 'CadernetaTeamReward',
                tipo: 'Caderneta',
                currency: 'gcoins',
                temporada: seasonKey,
                userId: uid,
                preco: 0,
                valorreal: configuredAmount,
                saldoAnterior: previousBalance,
                saldoPosterior: newBalance,
                ...(isAlbumReward ? {recompensa: 'caderneta-completa'} : {clubeId, clube: clubName}),
                progresso: '100%'
            });
            tx.create(claimRef, {
                userId: uid,
                ...(!isAlbumReward ? {clubId, clube: clubName} : {reward: 'album'}),
                temporada: season,
                temporadaKey: seasonKey,
                amount: configuredAmount,
                currency: 'gcoins',
                movementId,
                createdAt: timestamp
            });

            return {
                awarded: true,
                amount: configuredAmount,
                currency: 'gcoins',
                ...(isAlbumReward ? {albumComplete: true} : {clubId, clubName}),
                season,
                newBalance,
                movementId
            };
        });
    });
}

function buildCadernetaTeamRewardFunction(deps) {
    return buildCadernetaRewardFunction(deps, 'team');
}

function buildCadernetaAlbumRewardFunction(deps) {
    return buildCadernetaRewardFunction(deps, 'album');
}

function buildCadernetaTeamRewardFunctions(deps) {
    return {
        claimCadernetaTeamReward: buildCadernetaTeamRewardFunction(deps),
        claimCadernetaAlbumReward: buildCadernetaAlbumRewardFunction(deps)
    };
}

module.exports = {
    buildCadernetaTeamRewardFunction,
    buildCadernetaAlbumRewardFunction,
    buildCadernetaTeamRewardFunctions,
    playerBelongsToClub
};
