// Standard-Favoriten: werden beim allerersten Öffnen der App übernommen
// (danach kann jeder seine Favoriten selbst ändern).
// Derzeit leer: Neue Nutzer starten ohne Favoriten.
// Eigene Favoriten auf ein neues Gerät bringen: in der App "Favoriten-Link erstellen" verwenden.
//
// Format (falls doch einmal gewünscht):
// stations: [{ lid: 'A=1@O=Graz Hbf@L=8100173@', name: 'Graz Hbf' }]
// routes:   [{ from: {...}, to: {...}, alt: { for: 'from', lid: '...', name: '...' } }]
export const PRESETS = {
  stations: [],
  routes: [],
};
