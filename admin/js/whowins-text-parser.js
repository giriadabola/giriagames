function parseDateLine(line, seasonYear) {
    const isoDate = line.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoDate) return isoDate[1] + '-' + isoDate[2] + '-' + isoDate[3];

    const dateMatch = line.match(/^(?:[^\d]* - )?(\d{1,2})[./](\d{1,2})[./]?(?:(\d{4}))?$/);
    if (!dateMatch) return '';
    const day = dateMatch[1].padStart(2, '0');
    const month = dateMatch[2].padStart(2, '0');
    const year = dateMatch[3] || seasonYear;
    return year + '-' + month + '-' + day;
}

function normalizeTeamName(name) {
    return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function isSeparatorLine(line) {
    return /^[-–—]+$/.test(line) || /^\.{2,}$/.test(line);
}

function parseDateOnlyGames(lines, seasonYear, fallbackDate, defaultTime) {
    const games = [];
    let currentDate = fallbackDate;
    let teams = [];
    const addGamesForDate = () => {
        for (let index = 0; index + 1 < teams.length; index += 2) {
            games.push({ dataJogoStr: currentDate + 'T' + defaultTime, equipaCasa: teams[index], equipaFora: teams[index + 1] });
        }
        teams = [];
    };

    lines.forEach((line) => {
        const lineDate = parseDateLine(line, seasonYear);
        if (lineDate) {
            addGamesForDate();
            currentDate = lineDate;
            return;
        }
        if (!currentDate || /^([01]\d|2[0-3]):[0-5]\d$/.test(line) || isSeparatorLine(line)) return;
        if (teams.length > 0 && normalizeTeamName(teams[teams.length - 1]) === normalizeTeamName(line)) return;
        teams.push(line);
    });

    addGamesForDate();
    return games;
}

export function parseGamesFromText(text, season, fallbackDate = '', defaultTime = '12:00') {
    const normalizedText = String(text || '').replace(/(\d{1,2}\.\d{1,2}\.(?:\d{4})?)[ \t]+((?:[01]\d|2[0-3]):[0-5]\d)/g, '$1\n$2');
    const lines = normalizedText.split(/\r?\n/).map((line) => line.trim().replace(/\\+$/, '').trim()).filter(Boolean);
    const games = [];
    let currentDate = fallbackDate;
    const seasonYear = String(season || '').split('/')[0] || String(new Date().getFullYear());
    const safeDefaultTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(defaultTime) ? defaultTime : '12:00';

    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        const lineDate = parseDateLine(line, seasonYear);
        if (lineDate) {
            currentDate = lineDate;
            continue;
        }
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(line)) continue;
        if (!currentDate) throw new Error('Escolha a data dos jogos ou inclua uma data no texto (ex.: Quarta - 18.11.).');

        const homeTeam = lines[index + 1];
        const duplicatedHome = homeTeam && normalizeTeamName(lines[index + 2]) === normalizeTeamName(homeTeam);
        const awayIndex = index + (duplicatedHome ? 3 : 2);
        const awayTeam = lines[awayIndex];
        if (homeTeam && awayTeam && !isSeparatorLine(homeTeam) && !isSeparatorLine(awayTeam) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(homeTeam) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(awayTeam)) {
            games.push({ dataJogoStr: currentDate + 'T' + line, equipaCasa: homeTeam, equipaFora: awayTeam });
            index = awayIndex + (normalizeTeamName(lines[awayIndex + 1]) === normalizeTeamName(awayTeam) ? 1 : 0);
        }
    }

    if (games.length > 0) return games;
    return parseDateOnlyGames(lines, seasonYear, fallbackDate, safeDefaultTime);
}
