// Standard-Favoriten: werden beim allerersten Öffnen der App übernommen
// (danach kann jeder seine Favoriten selbst ändern).
// lid = Haltestellen-Kennung der ÖBB-Auskunft, name = Anzeigename.
// Strecken: "alt" = Alternative für Start ("for: 'from'") oder Ziel ("for: 'to'"),
// in der App per Schalter wählbar. Jede Strecke lässt sich per ⇄ umdrehen.

const S = {
  ramsauer: { lid: 'A=1@O=Klagenfurt Ramsauer Straße@L=291187@', name: 'Klagenfurt Ramsauer Straße' },
  stPeter: { lid: 'A=1@O=Klagenfurt St.Peter Straße@L=291091@', name: 'Klagenfurt St.Peter Straße' },
  kHbf: { lid: 'A=1@O=Klagenfurt Hbf@L=8100085@', name: 'Klagenfurt Hbf' },
  lausegger: { lid: 'A=1@O=Feistritz im Rosental Lausegger@L=294034@', name: 'Feistritz im Rosental Lausegger' },
  trieben: { lid: 'A=1@O=Trieben@L=1161247@', name: 'Trieben' },
  grazHbf: { lid: 'A=1@O=Graz Hbf@L=8100173@', name: 'Graz Hbf' },
  feistritzAlt: { lid: 'A=1@O=Feistritz im Rosental Alter Bahnhof@L=294207@', name: 'Feistritz im Rosental Alter Bahnhof' },
  neuerPlatz: { lid: 'A=1@O=Klagenfurt Neuer Platz@L=291235@', name: 'Klagenfurt Neuer Platz' },
};

export const PRESETS = {
  stations: [S.ramsauer, S.stPeter, S.kHbf, S.lausegger, S.trieben, S.grazHbf],
  routes: [
    { from: S.ramsauer, to: S.kHbf },
    { from: S.kHbf, to: S.trieben, alt: { for: 'from', ...S.ramsauer } },
    { from: S.ramsauer, to: S.feistritzAlt, alt: { for: 'from', ...S.kHbf } },
    { from: S.ramsauer, to: S.neuerPlatz },
  ],
};
