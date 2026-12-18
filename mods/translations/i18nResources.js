// TizenTube-taka bundles only the languages this fork's TV uses (en + pt-BR).
// The other 25 community files remain in resources/ for upstream sync, but no
// longer enter the bundle: they were 488 KB of the 1 MB userscript and cost
// parse/compile time on Tizen 5.0's Chromium 63 for languages nobody selects.
// Any other language falls back to English through i18next.
import EnglishResource from './resources/en.json';
import BrazilianPortugueseResource from './resources/pt-BR.json';

export default {
    en: {
        translation: EnglishResource
    },
    "pt-BR": {
        translation: BrazilianPortugueseResource
    }
};
