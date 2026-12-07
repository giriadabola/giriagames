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

export function createCadernetaTeamRewardEditor({
    db,
    getClubs,
    getSeason,
    getActiveCount = null,
    ids = {}
}) {
    const defaults = {
        club: 'caderneta-team-reward-club',
        amount: 'caderneta-team-reward-amount',
        activeCount: 'caderneta-team-reward-active-count',
        status: 'caderneta-team-reward-status',
        save: 'save-caderneta-team-reward',
        albumAmount: 'caderneta-album-reward-amount',
        albumStatus: 'caderneta-album-reward-status',
        saveAlbum: 'save-caderneta-album-reward',
        season: 'caderneta-team-reward-season'
    };
    const element = name => document.getElementById(ids[name] || defaults[name]);
    const teamSelect = element('club');
    const amountInput = element('amount');
    const activeCount = element('activeCount');
    const status = element('status');
    const saveButton = element('save');
    const albumAmountInput = element('albumAmount');
    const albumStatus = element('albumStatus');
    const saveAlbumButton = element('saveAlbum');
    const seasonElement = element('season');
    const rewardsRef = doc(db, 'paineis', REWARDS_DOCUMENT);
    let rewardsBySeason = {};
    let albumRewardsBySeason = {};

    function showStatus(target, message, type = '') {
        if (!target) return;
        target.textContent = message;
        target.className = `team-reward-status${type ? ` is-${type}` : ''}`;
    }

    function updateSeasonLabel() {
        if (seasonElement) seasonElement.textContent = `Época ${seasonLabel(getSeason())}`;
    }

    function updateSelectedTeam() {
        const clubId = teamSelect.value;
        const currentSeason = seasonKey(getSeason());
        const seasonRewards = isRecord(rewardsBySeason[currentSeason]) ? rewardsBySeason[currentSeason] : {};
        const amount = configuredAmount(seasonRewards[clubId]);
        amountInput.value = clubId && amount !== null ? String(amount) : '';
        amountInput.disabled = !clubId;
        saveButton.disabled = !clubId || !currentSeason;

        if (activeCount) {
            if (!clubId) {
                activeCount.textContent = 'Seleciona uma equipa para definir o prémio.';
            } else if (typeof getActiveCount === 'function') {
                const count = Number(getActiveCount(clubId)) || 0;
                activeCount.textContent = `${count} ${count === 1 ? 'cromo ativo' : 'cromos ativos'} nesta equipa, nesta época.`;
            } else {
                activeCount.textContent = 'Prémio por completar esta equipa nesta época.';
            }
        }
        showStatus(status, '');
    }

    function updateAlbumAmount() {
        const currentSeason = seasonKey(getSeason());
        const amount = configuredAmount(albumRewardsBySeason[currentSeason]);
        albumAmountInput.value = amount === null ? '' : String(amount);
        saveAlbumButton.disabled = !currentSeason;
        updateSeasonLabel();
        showStatus(albumStatus, '');
    }

    function render() {
        const previousClubId = teamSelect.value;
        const clubs = [...getClubs()]
            .filter(club => club?.id && club.nome)
            .sort((left, right) => left.nome.localeCompare(right.nome, 'pt-PT'));

        teamSelect.replaceChildren(new Option('Escolhe uma equipa', ''));
        clubs.forEach(club => teamSelect.add(new Option(club.nome, club.id)));
        teamSelect.value = clubs.some(club => club.id === previousClubId) ? previousClubId : '';
        updateSelectedTeam();
        updateAlbumAmount();
    }

    async function readLatestRewards() {
        const snapshot = await getDoc(rewardsRef);
        const data = snapshot.exists() ? snapshot.data() : {};
        return {
            teams: isRecord(data.rewards) ? data.rewards : {},
            album: isRecord(data.albumRewards) ? data.albumRewards : {}
        };
    }

    async function load() {
        try {
            const latest = await readLatestRewards();
            rewardsBySeason = latest.teams;
            albumRewardsBySeason = latest.album;
            render();
        } catch (error) {
            console.error('Erro ao carregar prémios da Caderneta:', error);
            render();
            showStatus(status, 'Não foi possível carregar os prémios guardados.', 'error');
            showStatus(albumStatus, 'Não foi possível carregar os prémios guardados.', 'error');
        }
    }

    async function saveTeamReward() {
        const clubId = teamSelect.value;
        const currentSeason = seasonKey(getSeason());
        const value = amountInput.value.trim() === '' ? 0 : Number(amountInput.value);
        if (!clubId || !currentSeason) {
            showStatus(status, 'Seleciona uma equipa e uma época.', 'error');
            return;
        }
        if (!Number.isSafeInteger(value) || value < 0) {
            showStatus(status, 'Indica um valor inteiro de gCoins igual ou superior a zero.', 'error');
            amountInput.focus();
            return;
        }

        saveButton.disabled = true;
        saveButton.innerHTML = '<i class="fas fa-spinner fa-spin"></i> A guardar…';
        showStatus(status, 'A guardar o prémio da equipa…');
        try {
            const latest = await readLatestRewards();
            const currentSeasonRewards = isRecord(latest.teams[currentSeason]) ? latest.teams[currentSeason] : {};
            const nextRewards = {
                ...latest.teams,
                [currentSeason]: {...currentSeasonRewards, [clubId]: value}
            };
            await setDoc(rewardsRef, {rewards: nextRewards}, {merge: true});
            rewardsBySeason = nextRewards;
            showStatus(status, value > 0
                ? `Prémio guardado: ${value.toLocaleString('pt-PT')} gCoins por equipa completa.`
                : 'Prémio desativado para esta equipa.', 'success');
        } catch (error) {
            console.error('Erro ao guardar prémio da equipa:', error);
            showStatus(status, 'Não foi possível guardar o prémio. Tenta novamente.', 'error');
        } finally {
            saveButton.disabled = !teamSelect.value;
            saveButton.innerHTML = '<i class="fas fa-save"></i> Guardar prémio da equipa';
        }
    }

    async function saveAlbumReward() {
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

    teamSelect.addEventListener('change', updateSelectedTeam);
    saveButton.addEventListener('click', saveTeamReward);
    saveAlbumButton.addEventListener('click', saveAlbumReward);

    return {load, render};
}
