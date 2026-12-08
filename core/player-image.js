const PLAYER_FACE_EXTENSIONS = ['webp', 'png', 'jpg', 'jpeg', 'svg'];
const DEFAULT_PLAYER_IMAGE = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#202938"/><circle cx="50" cy="36" r="18" fill="#8793a7"/><path d="M16 100c2-24 15-36 34-36s32 12 34 36" fill="#8793a7"/></svg>'
)}`;

export function setPlayerImage(image, player = {}) {
    if (!image) return;

    const playerCode = String(player.codigoUrl || '').trim();
    const localFaces = playerCode
        ? PLAYER_FACE_EXTENSIONS.map((extension) => `assets/faces/face_${playerCode}.${extension}`)
        : [];
    const imageCandidates = [player.imagem, ...localFaces, DEFAULT_PLAYER_IMAGE]
        .filter((source, index, sources) => source && sources.indexOf(source) === index);
    let currentIndex = 0;

    image.onerror = () => {
        currentIndex += 1;
        if (currentIndex < imageCandidates.length) {
            image.src = imageCandidates[currentIndex];
        } else {
            image.onerror = null;
        }
    };
    image.src = imageCandidates[0] || DEFAULT_PLAYER_IMAGE;
}
