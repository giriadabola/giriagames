function hasCadernetaAccess(user) {
    const legacy = user.minigames?.caderneta;
    const modern = user.miniGames;
    const modernCaderneta = Array.isArray(modern) ? null : modern?.caderneta;

    return user.permissoes?.caderneta === 'yes' ||
        legacy === 'on' || legacy === true ||
        modernCaderneta === true || modernCaderneta?.estado === true ||
        (Array.isArray(modern) && modern.includes('caderneta'));
}

module.exports = {hasCadernetaAccess};
