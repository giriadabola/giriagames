import {doc, getDoc, setDoc} from 'https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js';

const REWARDS_DOCUMENT = 'caderneta-team-rewards';

function seasonKey(value) {
    return String(value || '').replace(/\D/g, '');
}

function seasonLabel(value) {
    const match = String(value || '').match(/^(\d{4})(\d{4})$/);
    return match ? `${match[1]}/${match[2]}` : String(value || 'época atual');
}

function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function configuredAmount(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function commonLegacyTeamAmount(teamRewards) {
    if (!isRecord(teamRewards)) return null;
    const values = Object.values(teamRewards).filter(value => Number.isSafeInteger(value) && value >= 0);
    if (!values.length || new Set(values).size !== 1) return null;
    return values[0];
}

export function createCadernetaTeamRewardEditor({db, getSeason, ids = {}}) {
    const defaults = {
        teamAmount: 'caderneta-team-reward-amount',
        teamStatus: 'caderneta-team-reward-status',
        saveTeam: 'save-caderneta-team-reward',
        albumAmount: 'caderneta-album-reward-amount',
        albumStatus: 'caderneta-album-reward-status',
        saveAlbum: 'save-caderneta-album-reward',
        season: 'caderneta-team-reward-season'
    };
    const element = name => document.getElementById(ids[name] || defaults[name]);
    const teamAmountInput = element('teamAmount');
    const teamStatus = element('teamStatus');
    const saveTeamButton = element('saveTeam');
    const albumAmountInput = element('albumAmount');
    const albumStatus = element('albumStatus');
    const saveAlbumButton = element('saveAlbum');
    const seasonElement = element('season');
    const rewardsRef = doc(db, 'paineis', REWARDS_DOCUMENT);
    let teamAmountsBySeason = {};
    let legacyTeamRewardsBySeason = {};
    let albumRewardsBySeason = {};

    const requiredControls = [
        ['teamAmount', teamAmountInput],
        ['teamStatus', teamStatus],
        ['saveTeam', saveTeamButton],
        ['albumAmount', albumAmountInput],
        ['albumStatus', albumStatus],
        ['saveAlbum', saveAlbumButton]
    ];
    const missingControls = requiredControls
        .filter(([, control]) => !control)
        .map(([name]) => `#${ids[name] || defaults[name]}`);

    if (missingControls.length) {
        console.warn(
            `Elementos em falta no editor de prémios da Caderneta: ${missingControls.join(', ')}. ` +
            'Confirma se o HTML e o JavaScript publicados pertencem à mesma versão.'
        );
    }

    function showStatus(target, message, type = '') {
        if (!target) return;
        target.textContent = message;
        target.className = `team-reward-status${type ? ` is-${type}` : ''}`;
    }

    function updateSeasonLabel() {
        if (seasonElement) seasonElement.textContent = `Época ${seasonLabel(getSeason())}`;
    }

    function updateTeamAmount() {
        if (!teamAmountInput || !saveTeamButton || !teamStatus) return;
        const currentSeason = seasonKey(getSeason());
        const explicitAmount = configuredAmount(teamAmountsBySeason[currentSeason]);
        const legacyTeamRewards = legacyTeamRewardsBySeason[currentSeason];
        const legacyAmount = commonLegacyTeamAmount(legacyTeamRewards);
        const amount = explicitAmount ?? legacyAmount;
        teamAmountInput.value = amount === null ? '' : String(amount);
        saveTeamButton.disabled = !currentSeason;
        updateSeasonLabel();

        if (explicitAmount === null && isRecord(legacyTeamRewards) && Object.keys(legacyTeamRewards).length && legacyAmount === null) {
            showStatus(teamStatus, 'Os valores antigos variavam por equipa. Define o novo valor comum.', 'error');
        } else if (explicitAmount === null && legacyAmount !== null) {
            showStatus(teamStatus, 'Valor comum recuperado da configuração anterior; guarda para o fixar para todas as equipas.');
        } else {
            showStatus(teamStatus, '');
        }
    }

    function updateAlbumAmount() {
        if (!albumAmountInput || !saveAlbumButton || !albumStatus) return;
        const currentSeason = seasonKey(getSeason());
        const amount = configuredAmount(albumRewardsBySeason[currentSeason]);
        albumAmountInput.value = amount === null ? '' : String(amount);
        saveAlbumButton.disabled = !currentSeason;
        showStatus(albumStatus, '');
    }

    function render() {
        updateTeamAmount();
        updateAlbumAmount();
    }

    async function readLatestRewards() {
        const snapshot = await getDoc(rewardsRef);
        const data = snapshot.exists() ? snapshot.data() : {};
        return {
            teamAmounts: isRecord(data.teamRewardAmounts) ? data.teamRewardAmounts : {},
            legacyTeams: isRecord(data.rewards) ? data.rewards : {},
            album: isRecord(data.albumRewards) ? data.albumRewards : {}
        };
    }

    async function load() {
        try {
            const latest = await readLatestRewards();
            teamAmountsBySeason = latest.teamAmounts;
            legacyTeamRewardsBySeason = latest.legacyTeams;
            albumRewardsBySeason = latest.album;
            render();
        } catch (error) {
            console.error('Erro ao carregar prémios da Caderneta:', error);
            render();
            showStatus(teamStatus, 'Não foi possível carregar os prémios guardados.', 'error');
            showStatus(albumStatus, 'Não foi possível carregar os prémios guardados.', 'error');
        }
    }

    async function saveTeamReward() {
        if (!teamAmountInput || !saveTeamButton || !teamStatus) return;
        const currentSeason = seasonKey(getSeason());
        const value = teamAmountInput.value.trim() === '' ? 0 : Number(teamAmountInput.value);
        if (!currentSeason) {
            showStatus(teamStatus, 'Não foi possível determinar a época.', 'error');
            return;
        }
        if (!Number.isSafeInteger(value) || value < 0) {
            showStatus(teamStatus, 'Indica um valor inteiro de gCoins igual ou superior a zero.', 'error');
            teamAmountInput.focus();
            return;
        }

        saveTeamButton.disabled = true;
        saveTeamButton.innerHTML = '<i class="fas fa-spinner fa-spin"></i> A guardar…';
        showStatus(teamStatus, 'A guardar o prémio comum das equipas…');
        try {
            const latest = await readLatestRewards();
            const nextTeamAmounts = {...latest.teamAmounts, [currentSeason]: value};
            await setDoc(rewardsRef, {teamRewardAmounts: nextTeamAmounts}, {merge: true});
            teamAmountsBySeason = nextTeamAmounts;
            showStatus(teamStatus, value > 0
                ? `Prémio guardado: ${value.toLocaleString('pt-PT')} gCoins por cada equipa completa.`
                : 'Prémio desativado para todas as equipas.', 'success');
        } catch (error) {
            console.error('Erro ao guardar o prémio comum das equipas:', error);
            showStatus(teamStatus, 'Não foi possível guardar o prémio. Tenta novamente.', 'error');
        } finally {
            saveTeamButton.disabled = !seasonKey(getSeason());
            saveTeamButton.innerHTML = '<i class="fas fa-save"></i> Guardar prémio das equipas';
        }
    }

    async function saveAlbumReward() {
        if (!albumAmountInput || !saveAlbumButton || !albumStatus) return;
        const currentSeason = seasonKey(getSeason());
        const value = albumAmountInput.value.trim() === '' ? 0 : Number(albumAmountInput.value);
        if (!currentSeason) {
            showStatus(albumStatus, 'Não foi possível determinar a época.', 'error');
            return;
        }
        if (!Number.isSafeInteger(value) || value < 0) {
            showStatus(albumStatus, 'Indica um valor inteiro de gCoins igual ou superior a zero.', 'error');
            albumAmountInput.focus();
            return;
        }

        saveAlbumButton.disabled = true;
        saveAlbumButton.innerHTML = '<i class="fas fa-spinner fa-spin"></i> A guardar…';
        showStatus(albumStatus, 'A guardar o prémio da Caderneta…');
        try {
            const latest = await readLatestRewards();
            const nextAlbumRewards = {...latest.album, [currentSeason]: value};
            await setDoc(rewardsRef, {albumRewards: nextAlbumRewards}, {merge: true});
            albumRewardsBySeason = nextAlbumRewards;
            showStatus(albumStatus, value > 0
                ? `Prémio guardado: ${value.toLocaleString('pt-PT')} gCoins pela Caderneta completa.`
                : 'Prémio desativado para a Caderneta inteira.', 'success');
        } catch (error) {
            console.error('Erro ao guardar prémio da Caderneta inteira:', error);
            showStatus(albumStatus, 'Não foi possível guardar o prémio. Tenta novamente.', 'error');
        } finally {
            saveAlbumButton.disabled = !seasonKey(getSeason());
            saveAlbumButton.innerHTML = '<i class="fas fa-save"></i> Guardar prémio da Caderneta';
        }
    }

    saveTeamButton?.addEventListener('click', saveTeamReward);
    saveAlbumButton?.addEventListener('click', saveAlbumReward);

    return {load, render};
}
