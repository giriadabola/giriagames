const DERIVED_PERCENTAGE_SOURCES = {
    'percentagem de defesas': ['defesas por jogo']
};

const PER_GAME_RAW_STATISTICS = new Set([
    'cortes',
    'faltas',
    'faltas sofridas',
    'intercecoes',
    'passes precisos',
    'passes decisivos',
    'bolas longas precisas',
    'cruzamentos precisos',
    'dribles bem-sucedidos',
    'duelos ganhos',
    'duelos no solo ganhos',
    'duelos aereos ganhos',
    'alivios',
    'dribles sofridos',
    'recuperacoes',
    'bolas recuperadas',
    'remates bloqueados',
    'total de remates',
    'toques',
    'foras de jogo',
    'total de duelos ganhos',
    'bolas longas (precisas)',
    'eficacia no proprio meio-campo',
    'eficacia no meio-campo adv.',
    'defesas',
    'golos sofridos'
]);

const PER_GAME_DECIMAL_PLACES = {
    'golos por jogo': 2,
    'remates bloqueados': 2,
    'remates bloqueados por jogo': 2,
    'foras de jogo': 2,
    'cruzamentos precisos': 2
};

const LEGACY_PER_GAME_STATISTIC_ALIASES = {
    'duelos ganhos': ['Total de duelos ganhos'],
    'total de duelos ganhos': ['Total de duelos ganhos'],
    'bolas longas precisas': ['Bolas longas (precisas)'],
    'bolas longas (precisas)': ['Bolas longas (precisas)'],
    'passes prec. no proprio meio-campo': ['Eficácia no próprio meio-campo'],
    'passes prec. no meio-campo adv.': ['Eficácia no meio-campo adv.']
};

const PER_GAME_STATISTIC_SOURCE_ALIASES = {
    'bolas recuperadas': ['Recuperações'],
    'bolas recuperadas por jogo': ['Recuperações'],
    'recuperacoes': ['Bolas recuperadas por jogo'],
    'recuperacoes por jogo': ['Bolas recuperadas por jogo'],
    'eficacia no proprio meio-campo': ['Passes prec. no próprio meio-campo'],
    'eficacia no meio-campo adv.': ['Passes prec. no meio-campo adv.'],
    'total de duelos ganhos': ['Duelos ganhos'],
    'bolas longas (precisas)': ['Bolas longas precisas']
};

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

function getValueTextFromLine(lines, lineIndex, line) {
    const sameLineValueStart = String(line).search(/[-+]?\d/);
    return sameLineValueStart >= 0 ? String(line).slice(sameLineValueStart) : (lines[lineIndex + 1] || '');
}

function readValueFromLine(lines, lineIndex, line) {
    return parseNumber(getValueTextFromLine(lines, lineIndex, line));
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
    const valueText = getValueTextFromLine(lines, lineIndex, line);
    const value = parseNumber(valueText);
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
        found: true,
        lineIndex,
        hasDecimal: /^\s*[-+]?\d+[.,]\d+/.test(valueText),
        hasParentheticalPercentage: /\(\s*[-+]?\d+(?:[.,]\d+)?\s*%\s*\)/.test(valueText)
    };
}

function isInLegacyPerGameSection(lines, lineIndex) {
    const perGameSection = /^(?:outros|other)\s*\((?:por jogo|per game)\)$/i;
    const sectionHeading = /^(?:ataque|attack|passe|pass|defesa|defense|outros(?:\s*\([^)]*\))?|other(?:\s*\([^)]*\))?|cartoes|cards|corrida|running|desempenho de corrida(?:\s*\([^)]*\))?)$/i;

    for (let index = lineIndex - 1; index >= 0; index -= 1) {
        const heading = normalizeLabel(lines[index]);
        if (perGameSection.test(heading)) return true;
        if (sectionHeading.test(heading)) return false;
    }
    return false;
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

        for (const legacyLabel of LEGACY_PER_GAME_STATISTIC_ALIASES[normalizedName] || []) {
            const legacyAverage = readExplicitStatistic(lines, legacyLabel);
            if (legacyAverage) return legacyAverage;
        }
    }

    // O limite do rótulo evita confundir, por exemplo, "Faltas" com "Faltas sofridas".
    const sourceLabels = [baseLabel, ...(PER_GAME_STATISTIC_SOURCE_ALIASES[normalizedName] || [])];
    let total = null;
    for (const sourceLabel of sourceLabels) {
        total = readExplicitStatistic(lines, sourceLabel);
        if (total) break;
    }
    const gamesPlayed = readGamesPlayed(lines);

    // O formato antigo publicava algumas médias sem escrever "por jogo" no rótulo.
    // Decimais com percentagem associada ou dentro da secção de médias já estão normalizados.
    if (isRawPerGameStatistic && total && (
        total.hasDecimal
        || total.hasParentheticalPercentage
        || isInLegacyPerGameSection(lines, total.lineIndex)
    )) {
        return total;
    }

    // Defesas por jogo pode existir mesmo quando o total de defesas não é publicado.
    if (!total && normalizedName === 'defesas') {
        return readExplicitStatistic(lines, 'Defesas por jogo');
    }
    if (!total || !gamesPlayed || gamesPlayed.value <= 0) return null;

    // O formato antigo usa uma casa na maioria das médias e duas quando estes valores são inferiores a 0,1.
    const rawAverage = total.value / gamesPlayed.value;
    const decimalPlaces = PER_GAME_DECIMAL_PLACES[normalizedName] === 2
        && rawAverage > 0
        && rawAverage < 0.1
        ? 2
        : 1;
    const value = Number(rawAverage.toFixed(decimalPlaces));
    return {
        value,
        display: value.toFixed(decimalPlaces),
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
 *   Passes precisos 1882 + Jogos realizados 29 => 64.9
 *   Golos 2 + Jogos realizados 29 => Golos por jogo 0.07
 *   Passes precisos 45.2 (91%) => preservar 45.2 do formato antigo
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
