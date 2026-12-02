# MadaRC3D — Slicer autonome

Application séparée du site principal. Three Slicer s'exécute dans le navigateur. Le fichier source 3D n'est pas envoyé au serveur pendant le slicing. Le G-code produit est envoyé au Blob privé du site principal ; un lien signé est envoyé à l'adresse administrateur configurée dans `MAIL_TO`.

## Licence et déploiement

Cette application est sous AGPL-3.0-or-later en raison du moteur `three-slicer`. Le site principal conserve sa licence actuelle et ses fichiers existants ne sont pas modifiés par cette application. Déployer ce dossier comme projet Vercel indépendant avec `slicer-app` comme Root Directory.

## Installation

```bash
cd slicer-app
npm install
npm run dev
npm run build
```

## Variables du projet de slicing

- `VITE_BLOB_UPLOAD_URL`: URL complète de l'API `/api/slicer-blob-upload` du site principal.
- `VITE_RESULT_NOTIFY_URL`: URL complète de l'API `/api/slicer-notify` du site principal.

Ces variables sont publiques ; aucun secret ne doit être préfixé par `VITE_`.

## APIs à déployer sur le projet principal

Les fichiers ajoutés dans `../api/` sont des routes indépendantes. Elles nécessitent `BLOB_READ_WRITE_TOKEN`, `RESEND_API_KEY`, `MAIL_TO` et `SLICER_ALLOWED_ORIGIN` (origine exacte du site de slicing, sans slash final).

## Limites de cette première version

- Le catalogue doit fournir des profils exacts K2 Combo et SparkX i7. Si les profils sont absents, l'application bloque le slicing au lieu de choisir un profil approximatif.
- Les 3MF sont convertis en géométrie fusionnée : les couleurs et matériaux multiples ne sont pas conservés. Le G-code multicolore CFS n'est donc pas encore pris en charge/validé.
- Le G-code est stocké dans Blob privé et un lien signé est envoyé à l'administrateur. Aucun tableau de bord administrateur n'est encore inclus.
- Le temps estimé doit être comparé à Creality Print et à des impressions réelles avant d'être utilisé pour facturer.
- Aucun tarif commercial n'est calculé ici.

Ne pas utiliser le G-code pour une impression client avant validation manuelle et essais sur l'imprimante cible.
