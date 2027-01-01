# TV IA

Lien : https://passcool17.github.io/tv-ia/
Dépôt : https://github.com/passcool17/tv-ia
État : version 1.1.0, prototype publié. Pas encore validé par le Testeur QA.

## Fonctions
- Chaîne « Chats drôles » en premier, puis « Dernières 24 h » (ou « Dernières 8 h »), Animaux, Cinéma, Absurde, Favoris.
- Carte « Vidéo du jour » avec la date.
- Lecteur : post X original via l’intégration officielle (`blockquote.twitter-tweet` + `https://platform.twitter.com/widgets.js`). Aucune vidéo n’est téléchargée ni réhébergée.
- Crédit @auteur et lien vers le post sur chaque vidéo.
- Précédente / suivante, glissement vertical sur les bords de l’écran (le centre reste cliquable pour lancer la vidéo X), flèches du clavier, bouton plein écran.
- « Auto-suivant » : minuteur par vidéo (durée connue + 3 s, sinon 30 s), compte à rebours visible, bouton « Rester ici ». Les intégrations X ne donnent pas d’événement fiable de fin de vidéo.
- « J’adore » et chaîne Favoris, gardés dans le navigateur (localStorage).
- Hors ligne : l’enveloppe de l’appli s’ouvre, avec le message « Hors ligne : les vidéos ont besoin d’Internet. »
- Pensée d’abord pour une tablette, portrait et paysage. Le téléphone 412×915 fonctionne aussi.

## Données
`data/videos.json` : liste choisie à la main à partir de recherches publiques sur X, le 1er janvier 2027.
Chaque vidéo a : id, url, author_handle, author_name, text, category, likes, views, duration_s, created_at, added, kid_safe, logged_out_play.
Bloc `daily` : vidéo du jour.
Bloc `recent` : `updatedAt`, `windowHours` (8 ou 24), `ids`.

Critères : vidéo native, clairement faite par IA, bon engagement, anglais, français ou sans langue. Exclus : contenu sensible, politique, gore, publicité, deepfake de personnes réelles, langage vulgaire, horreur, mineurs dans un contexte incertain.

## Crédits
Chaque carte affiche « Vidéo de @auteur » et un lien vers le post original. La lecture se fait dans le lecteur de X.

## Mise à jour de la liste
Voir `tools/README-refresh.md`. Aucune routine n’est créée.

## Prochaines étapes
- Test du Testeur QA.
- Revue sur une vraie tablette.
- Rafraîchir « Dernières 8 h » quand de nouvelles vidéos sûres apparaissent.

## Télécommande Samsung (1.1.0)

Mode télécommande pour le navigateur d’une TV Samsung (Tizen) :

- Les flèches déplacent le focus entre les boutons visibles (Vidéo du jour, commandes, chaînes, liste, À propos). OK / Entrée active l’élément au focus.
- Retour : touche Tizen 10009, Échap ou Retour arrière. Ferme À propos, quitte le plein écran, sinon revient à la chaîne ou la vidéo précédente. Sur l’accueil, sans historique, elle ne quitte pas l’appli.
- Anneau de focus d’au moins 4 px, visible pendant la navigation au clavier.
- À partir de 1600×900, texte et cibles plus grands.
- Le glissement et les boutons restent disponibles sur tablette et téléphone.

Testé au clavier à 1920×1080 sur la box seulement. Une vraie TV Samsung / Tizen n’a pas été testée. La lecture de l’intégration X dans le navigateur Tizen est inconnue. Le miroir Smart View n’a besoin d’aucun changement.

```
node tests/tv-remote.mjs http://127.0.0.1:8901/
node tests/tv-remote.mjs http://127.0.0.1:8901/ --prove-fail
```
