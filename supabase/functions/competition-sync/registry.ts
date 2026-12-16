export const keys = {
  "esp.1": "soccer_spain_la_liga",
  "fra.1": "soccer_france_ligue_one",
  "ita.1": "soccer_italy_serie_a",
  "ger.1": "soccer_germany_bundesliga",
  "uefa.champions": "soccer_uefa_champs_league",
  "por.1": "soccer_portugal_primeira_liga",
  "ned.1": "soccer_netherlands_eredivisie",
  "eng.fa": "soccer_fa_cup",
  "ita.coppa_italia": "soccer_italy_coppa_italia",
  "uefa.europa": "soccer_uefa_europa_league",
  "tur.1": "soccer_turkey_super_league",
  "ksa.1": "soccer_saudi_arabia_pro_league",
  "sco.1": "soccer_spl",
  "bra.1": "soccer_brazil_campeonato",
} as const;
export type League = keyof typeof keys;
