# Barèmes de « Mes Droits Facilités »

Fichier public des montants légaux utilisés par l'app (seuils de TVA, taux de cotisations, ACRE, plafonds…).

- `baremes.json` : valeurs en vigueur, avec la page officielle d'où chacune est lue. C'est le fichier que l'app télécharge.
- `schema.json` : liste des montants, bornes acceptées (générée par `Tools/extract_engine.js` dans le projet de l'app).
- `veille.mjs` : lit service-public.fr et OpenFisca. Lancée chaque lundi par GitHub Actions (`.github/workflows/veille.yml`).

Garde-fous : une valeur n'est publiée que si elle est lue sans ambiguïté, dans ses bornes, et à moins de 40 % de la précédente.
Sinon l'ancienne valeur reste en place et une issue est ouverte. L'app refait les mêmes contrôles avant d'utiliser le fichier.

Aucune donnée personnelle ici : l'app ne fait que télécharger ce fichier.

Sources : [service-public.fr](https://entreprendre.service-public.fr) (Licence Ouverte Etalab 2.0), [OpenFisca France](https://openfisca.org) (AGPL, données publiques).
