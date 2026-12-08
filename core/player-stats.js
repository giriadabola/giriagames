const DERIVED_PERCENTAGE_SOURCES = {
    'percentagem de defesas': ['defesas por jogo']
};

const PER_GAME_RAW_STATISTICS = new Set([
    'cortes',
    'faltas',
    'faltas sofridas',
    'intercecoes',
    'passes precisos',
    'duelos ganhos',
    'defesas',
    'golos sofridos'
]);

function normalizeLabel(value) {
    return String(value || '')
        .toLocaleLowerCase('pt-PT')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

function parseNumber(value) {
    if (value === undefined || value === null) return null;

    const match = String(value).match(/[-+]?\d+(?:[.,]\d+)?/);
    if (!match) return null;

    const parsed = Number.parseFloat(match[0].replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : null;
}

function formatPercentage(fraction) {
    const percentage = Number((fraction * 100).toFixed(2));
    return `${percentage}%`;
}

function getStatLines(statsText) {
    return String(statsText || '')
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean);
}

function findLineIndex(lines, label) {
    const normalizedTarget = normalizeLabel(label);
    const exactIndex = lines.findIndex(line => normalizeLabel(line) === normalizedTarget);
    if (exactIndex !== -1) return exactIndex;
    return lines.findIndex(line => {
        const normalizedLine = normalizeLabel(line);
        if (!normalizedLine.startsWith(normalizedTarget)) return false;
        const suffix = normalizedLine.slice(normalizedTarget.length);
        return /^[\s:：]+(?:[-+]?\d|$)/.test(suffix);
    });
}

function readValueFromLine(lines, lineIndex, line) {
    const valueOnSameLine = parseNumber(String(line).slice(String(line).search(/[-+]?\d/)));
    if (valueOnSameLine !== null) return valueOnSameLine;

    return parseNumber(lines[lineIndex + 1]);
}

function valueHasPercentSuffix(lines, lineIndex, line) {
    const sameLineValueStart = String(line).search(/[-+]?\d/);
    const valueText = sameLineValueStart >= 0 ? String(line).slice(sameLineValueStart) : (lines[lineIndex + 1] || '');
    const numberMatch = valueText.match(/[-+]?\d+(?:[.,]\d+)?/);
    return Boolean(numberMatch && /^\s*%/.test(valueText.slice(numberMatch.index + numberMatch[0].length)));
}

function readExplicitStatistic(lines, statisticName) {
    const normalizedTarget = normalizeLabel(statisticName);
    const lineIndex = findLineIndex(lines, statisticName);
    if (lineIndex === -1) return null;

    const line = lines[lineIndex];
    const value = readValueFromLine(lines, lineIndex, line);
    if (value === null) return null;

    const isPercentage = normalizedTarget.startsWith('percentagem')
        || normalizedTarget.startsWith('%')
        || normalizedTarget.includes('(%)')
        || normalizedTarget.endsWith('%')
        || valueHasPercentSuffix(lines, lineIndex, line);
    const normalizedValue = isPercentage && value > 1 ? value / 100 : value;

    return {
        value: normalizedValue,
        display: isPercentage ? formatPercentage(normalizedValue) : String(value),
        found: true
    };
}

function readGamesPlayed(lines) {
    const labels = ['Jogos realizados', 'Presenças', 'Appearances', 'Games played', 'Matches played'];
    for (const label of labels) {
        const statistic = readExplicitStatistic(lines, label);
        if (statistic?.value > 0) return statistic;
    }
    return null;
}

function readDerivedPerGameAverage(lines, statisticName) {
    const normalizedName = normalizeLabel(statisticName);
    const hasPerGameSuffix = /\s+por\s+jogo\s*$/i.test(String(statisticName));
    const isRawPerGameStatistic = PER_GAME_RAW_STATISTICS.has(normalizedName);
    if (!hasPerGameSuffix && !isRawPerGameStatistic) return null;

    const baseLabel = hasPerGameSuffix
        ? String(statisticName).replace(/\s+por\s+jogo\s*$/i, '').trim()
        : String(statisticName).trim();

    // Se o campo activo for um total conhecido, preferir uma média explícita do Sofascore.
    if (isRawPerGameStatistic) {
        const explicitAverage = readExplicitStatistic(lines, `${baseLabel} por jogo`);
        if (explicitAverage) return explicitAverage;
    }

    // O limite do rótulo evita confundir, por exemplo, "Faltas" com "Faltas sofridas".
    const total = readExplicitStatistic(lines, baseLabel);
    const gamesPlayed = readGamesPlayed(lines);

    // Defesas por jogo pode existir mesmo quando o total de defesas não é publicado.
    if (!total && normalizedName === 'defesas') {
        return readExplicitStatistic(lines, 'Defesas por jogo');
    }
    if (!total || !gamesPlayed || gamesPlayed.value <= 0) return null;

    const value = total.value / gamesPlayed.value;
    return {
        value,
        display: value.toFixed(2),
        found: true,
        source: `${baseLabel} / Jogos realizados`
    };
}

function readDerivedPercentage(lines, statisticName) {
    const normalizedTarget = normalizeLabel(statisticName);
    const sourceLabels = DERIVED_PERCENTAGE_SOURCES[normalizedTarget];
    if (!sourceLabels) return null;

    for (const sourceLabel of sourceLabels) {
        const sourceIndex = findLineIndex(lines, sourceLabel);
        if (sourceIndex === -1) continue;

        const sourceText = `${lines[sourceIndex]} ${lines[sourceIndex + 1] || ''}`;
        const percentageMatch = sourceText.match(/\(\s*([-+]?\d+(?:[.,]\d+)?)\s*%\s*\)/);
        if (!percentageMatch) continue;

        const percentage = parseNumber(percentageMatch[1]);
        if (percentage === null) continue;

        return {
            value: percentage / 100,
            display: `${percentage}%`,
            found: true,
            source: sourceLabel
        };
    }

    return null;
}

/**
 * Reads one player statistic from the SofaScore text format.
 *
 * Examples:
 *   Defesas por jogo 2.1 (66%)
 *   Golos 11 + Jogos realizados 29 => Golos por jogo 0.38
 *
 * Asking for "Percentagem de defesas" returns 0.66, while asking for
 * "Defesas por jogo" returns 2.1.
 */
export function readPlayerStatistic(statsText, statisticName) {
    const lines = getStatLines(statsText);
    if (!lines.length || !statisticName) {
        return { value: 0, display: '-', found: false };
    }

    const normalizedName = normalizeLabel(statisticName);
    const isRawPerGameStatistic = PER_GAME_RAW_STATISTICS.has(normalizedName);
    if (isRawPerGameStatistic) {
        const perGameValue = readDerivedPerGameAverage(lines, statisticName);
        // Estes campos representam médias por jogo no GiriaGames; não devolver os totais brutos.
        return perGameValue || { value: 0, display: '-', found: false };
    }

    const explicitValue = readExplicitStatistic(lines, statisticName);
    if (explicitValue) return explicitValue;

    return readDerivedPercentage(lines, statisticName)
        || readDerivedPerGameAverage(lines, statisticName)
        || {
        value: 0,
        display: '-',
        found: false
    };
}
