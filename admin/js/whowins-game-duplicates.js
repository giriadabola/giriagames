function toDateKey(value) {
    if (value && typeof value.toDate === 'function') {
        try { return toDateKey(value.toDate()); } catch (_) { return ''; }
    }
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return '';
        const year = String(value.getFullYear()).padStart(4, '0');
        const month = String(value.getMonth() + 1).padStart(2, '0');
        const day = String(value.getDate()).padStart(2, '0');
        return year + '-' + month + '-' + day;
    }
    if (typeof value === 'number' && Number.isFinite(value)) return toDateKey(new Date(value));
    if (typeof value !== 'string' || !value.trim()) return '';
    const text = value.trim();
    const isoDate = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoDate) return isoDate[1] + '-' + isoDate[2] + '-' + isoDate[3];
    const portugueseDate = text.match(/(?:^|\D)(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:\D|$)/);
    if (portugueseDate) {
        return portugueseDate[3] + '-' + portugueseDate[2].padStart(2, '0') + '-' + portugueseDate[1].padStart(2, '0');
    }
    const parsedDate = new Date(text);
    return Number.isNaN(parsedDate.getTime()) ? '' : toDateKey(parsedDate);
}

function normalizeTeamName(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

export function getWhowinsDuplicateKeys(game) {
    if (!game || typeof game !== 'object') return [];
    const season = String(game.temporada || '').trim().replace(/\s+/g, '');
    const dateKey = [game.dataJogo, game.data, game.dataHora, game.nomeJogo].map(toDateKey).find(Boolean);
    if (!season || !dateKey) return [];

    const homeId = String(game.equipaCasaId || game.equipaCasaID || game.homeTeamId || game.homeClubId || '').trim();
    const awayId = String(game.equipaForaId || game.equipaForaID || game.awayTeamId || game.awayClubId || '').trim();
    const homeName = normalizeTeamName(game.equipaCasa || game.nomeCasa || game.homeTeam || game.equipa_casa);
    const awayName = normalizeTeamName(game.equipaFora || game.nomeFora || game.awayTeam || game.equipa_fora);
    const keys = [];
    if (homeId && awayId) keys.push(season + '|' + dateKey + '|ids|' + [homeId, awayId].sort().join('|'));
    if (homeName && awayName) keys.push(season + '|' + dateKey + '|names|' + [homeName, awayName].sort().join('|'));
    return keys;
}

export function buildWhowinsDuplicateIndex(gameDocuments) {
    const index = new Set();
    (gameDocuments || []).forEach((document) => {
        const game = document && typeof document.data === 'function' ? document.data() : document;
        getWhowinsDuplicateKeys(game).forEach((key) => index.add(key));
    });
    return index;
}

export function isWhowinsGameDuplicate(game, index) {
    return getWhowinsDuplicateKeys(game).some((key) => index.has(key));
}

export function addWhowinsGameToDuplicateIndex(game, index) {
    getWhowinsDuplicateKeys(game).forEach((key) => index.add(key));
    return index;
}
