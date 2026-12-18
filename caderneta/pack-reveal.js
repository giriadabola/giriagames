import {VALID_CADERNETA_RARITIES} from './pack-engine.js';

const PACK_THEMES = {
    normal: {label: 'Saqueta Normal', asset: 'caderneta/assets/pack-normal.svg'},
    rara: {label: 'Saqueta Rara', asset: 'caderneta/assets/pack-rara.svg'},
    epica: {label: 'Saqueta Épica', asset: 'caderneta/assets/pack-epica.svg'},
    lendaria: {label: 'Saqueta Lendária', asset: 'caderneta/assets/pack-lendaria.svg'}
};

const RARITY_WEIGHT = {comum: 1, raro: 2, epico: 3, lendario: 4};
const RARITY_GLOW = {
    comum: 'rgba(203, 213, 225, 0.28)',
    raro: 'rgba(110, 188, 255, 0.34)',
    epico: 'rgba(206, 123, 255, 0.4)',
    lendario: 'rgba(255, 196, 102, 0.48)'
};
const PARTICLE_PALETTES = {
    comum: ['rgba(255,255,255,0.92)', 'rgba(203,213,225,0.82)', 'rgba(164,176,190,0.72)'],
    raro: ['rgba(222,244,255,0.95)', 'rgba(110,188,255,0.88)', 'rgba(64,135,255,0.78)'],
    epico: ['rgba(248,225,255,0.96)', 'rgba(206,123,255,0.88)', 'rgba(138,58,221,0.76)'],
    lendario: ['rgba(255,246,214,0.98)', 'rgba(255,196,102,0.9)', 'rgba(255,132,41,0.78)']
};
const REVEAL_CLASSES = ['reveal-modal-opening', 'reveal-modal-burst', 'reveal-modal-ready'];

function getRevealSubtitle(bestRarity, rarityCount, totalCards) {
    if (totalCards === 1) return 'Toca no cromo para o revelar.';
    if (bestRarity === 'lendario') {
        return rarityCount > 1
            ? `Saíram ${rarityCount} cromos lendários. Toca em cada cromo para o revelar.`
            : 'Sentiu-se o brilho dourado. Toca em cada cromo para o revelar.';
    }
    if (bestRarity === 'epico') return `Há energia épica nesta saqueta. Toca nos ${totalCards} cromos para os revelar.`;
    return 'Toca nos cromos para os revelar um a um.';
}

export function createPackReveal(modal, createStickerMarkup) {
    const cardsContainer = modal.querySelector('#reveal-cards-container');
    const finishButton = modal.querySelector('#btn-finish-reveal');
    const sparkles = modal.querySelector('#reveal-pack-sparkles');
    const packArt = modal.querySelector('#reveal-pack-art');
    const kicker = modal.querySelector('#reveal-kicker');
    const title = modal.querySelector('#reveal-title');
    const subtitle = modal.querySelector('#reveal-subtitle');
    const timers = new Set();

    function schedule(delay, callback) {
        const timer = window.setTimeout(() => {
            timers.delete(timer);
            callback();
        }, delay);
        timers.add(timer);
    }

    function close() {
        timers.forEach(timer => window.clearTimeout(timer));
        timers.clear();
        modal.classList.remove('active', ...REVEAL_CLASSES);
        cardsContainer.replaceChildren();
        sparkles?.replaceChildren();
        finishButton.classList.add('hidden');
    }

    function spawnParticles(rarity, amount) {
        if (!sparkles) return;
        const colors = PARTICLE_PALETTES[rarity] || PARTICLE_PALETTES.comum;

        for (let index = 0; index < amount; index++) {
            const particle = document.createElement('span');
            const angle = (360 / amount) * index + Math.random() * 16;
            const distance = -(90 + Math.random() * 78);
            const size = 5 + Math.random() * 7;
            const color = colors[index % colors.length];

            particle.className = 'reveal-particle';
            particle.style.setProperty('--particle-angle', `${angle}deg`);
            particle.style.setProperty('--particle-distance', `${distance}px`);
            particle.style.setProperty('--particle-color', color);
            particle.style.setProperty('--particle-glow', color);
            particle.style.width = `${size}px`;
            particle.style.height = `${14 + Math.random() * 14}px`;
            particle.style.animationDelay = `${Math.random() * 120}ms`;
            sparkles.appendChild(particle);
            schedule(1100, () => particle.remove());
        }
    }

    function triggerCardEffect(wrapper, rarity) {
        const particleCount = {raro: 10, epico: 18, lendario: 24}[rarity];
        if (!particleCount) return;
        wrapper.classList.add(`fx-${rarity}`);
        spawnParticles(rarity, particleCount);
    }

    function open(packType, draws) {
        if (!Array.isArray(draws) || draws.length === 0 || !draws.every(draw =>
            draw?.player && VALID_CADERNETA_RARITIES.has(draw.rarity))) {
            throw new Error('Os cromos da saqueta não estão disponíveis para serem revelados.');
        }

        const theme = PACK_THEMES[packType] || PACK_THEMES.normal;
        const bestRarity = draws.reduce((best, draw) =>
            RARITY_WEIGHT[draw.rarity] > RARITY_WEIGHT[best] ? draw.rarity : best, 'comum');
        const rarityCount = draws.filter(draw => draw.rarity === bestRarity).length;
        let revealedCount = 0;

        // Prepara os cromos antes de mostrar o efeito de abertura da saqueta.
        const cards = draws.map(draw => {
            const wrapper = document.createElement('div');
            wrapper.className = `reveal-card-wrapper rarity-${draw.rarity}`;
            wrapper.style.setProperty('--reveal-rarity-glow', RARITY_GLOW[draw.rarity]);
            wrapper.innerHTML = `
                <div class="flip-card-inner">
                    <div class="flip-card-front">
                        <i class="fas fa-futbol"></i>
                        <span class="reveal-card-front-label">Toca para revelar</span>
                    </div>
                    <div class="flip-card-back">
                        ${createStickerMarkup(draw.player, draw.rarity)}
                    </div>
                </div>
            `;

            wrapper.addEventListener('click', () => {
                if (!modal.classList.contains('reveal-modal-ready') || wrapper.classList.contains('revealed')) return;
                wrapper.classList.add('revealed');
                revealedCount++;

                if (revealedCount === cards.length) {
                    finishButton.classList.remove('hidden');
                    subtitle.textContent = cards.length === 1
                        ? 'Cromo revelado! Guarda agora o cromo no teu inventário.'
                        : 'Todos revelados. Guarda agora os cromos no teu inventário.';
                }

                triggerCardEffect(wrapper, draw.rarity);
            });
            return wrapper;
        });

        close();
        packArt.src = theme.asset;
        packArt.alt = theme.label;
        kicker.textContent = theme.label;
        title.textContent = bestRarity === 'lendario'
            ? 'Explosão lendária na saqueta!'
            : `A tua ${theme.label.toLowerCase()} chegou`;
        subtitle.textContent = getRevealSubtitle(bestRarity, rarityCount, cards.length);
        cardsContainer.replaceChildren(...cards);
        modal.classList.add('active');
        modal.scrollTop = 0;

        schedule(30, () => modal.classList.add('reveal-modal-opening'));
        schedule(520, () => {
            modal.classList.add('reveal-modal-burst');
            spawnParticles(bestRarity, bestRarity === 'lendario' ? 26 : 18);
        });
        schedule(980, () => {
            modal.classList.remove('reveal-modal-opening');
            modal.classList.add('reveal-modal-ready');
        });
        cards.forEach((card, index) => schedule(1100 + index * 90, () => card.classList.add('is-visible')));
        schedule(1700, () => modal.classList.remove('reveal-modal-burst'));
    }

    return {open, close};
}
