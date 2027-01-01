# TV IA

Lien : https://passcool17.github.io/tv-ia/
Dépôt : https://github.com/passcool17/tv-ia
État : version 1.2.0, prototype. La 1.1.3 a été testée par le Testeur QA (réussie) ; la 1.2.0 attend sa vérification.

## Fonctions
- Chaîne « Chats drôles » en premier, puis « Dernières 24 h » (ou « Dernières 8 h »), Animaux, Bébés animaux, Cinéma, Espace, Absurde, Musique & danse, Favoris.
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
Chaque vidéo a : id, url, author_handle, author_name, text, category, likes, views, duration_s, created_at, added, addedAt, funny, kid_safe, logged_out_play.
Bloc `daily` : vidéo du jour.
Bloc `recent` : `updatedAt`, `windowHours` (8 ou 24), `ids`.

Critères : vidéo native, clairement faite par IA, bon engagement, anglais, français ou sans langue. Exclus : contenu sensible, politique, gore, publicité, deepfake de personnes réelles, langage vulgaire, horreur, mineurs dans un contexte incertain.

## Règles permanentes
- **Aucun dinosaure, jamais.** Aucune vidéo de dinosaures dans TV IA : ni dans les chaînes, ni dans la vidéo du jour, ni dans les vidéos récentes, ni dans les favoris. Le script de rafraîchissement rejette ces vidéos d’après la légende, l’auteur, le texte alternatif et les mots-dièse, en français et en anglais. La revue manuelle doit aussi écarter une vidéo qui montre un dinosaure sans le mentionner dans son texte.

- **Priorité aux vidéos drôles.** Toutes les chaînes privilégient les gags et les animaux dans des situations humaines. Les chansons convenables restent permises, mais elles sont généralement classées plus bas.

## Crédits
Chaque carte affiche « Vidéo de @auteur » et un lien vers le post original. La lecture se fait dans le lecteur de X.

## Mise à jour de la liste
Voir `tools/README-refresh.md`. Aucune routine n’est créée.

## Changements
### 1.2.0 — 1er janvier 2027
- Votes « J’aime » et « J’aime moins », gardés uniquement dans le navigateur. Les catégories aimées passent en premier. Une vidéo masquée peut être rétablie avec « Annuler » ou dans « Vidéos masquées ». Le script de rafraîchissement n’a pas accès à ces votes.
- Temps d’écran : 30 minutes par défaut, ou désactivé, 15, 30, 45 ou 60 minutes. Le temps compte seulement quand une vidéo est visible et se remet à zéro à minuit local. L’écran de pause et les réglages demandent le NIP parental, choisi dans l’appli à la première ouverture des réglages. Seuls un sel aléatoire et une empreinte SHA-256 sont enregistrés.
- Si aucun NIP n’a été créé avant la première pause, l’écran de pause demande d’en créer un : le parent devrait donc créer le NIP avant de confier l’appareil.
- Bouton « Surprise », partage du post X original (ou copie du lien), badge « Nouveau » pour les vidéos ajoutées depuis la dernière visite.
- Nouvelles chaînes : Bébés animaux, Espace, Musique & danse. Toute chaîne de moins de 3 vidéos est masquée, sauf Favoris, qui explique comment ajouter une vidéo.
- Classement par note comique (funny, de 0 à 10). Vidéo du jour : la vidéo sûre la plus drôle. « Surprise » et « Auto-suivant » tirent au sort en favorisant les vidéos les plus drôles ; Précédente et Suivante suivent l’ordre de la liste. Les votes locaux réorganisent ensuite l’affichage.
- Cache hors ligne : tv-ia-1.2.0.
- Tests : node tests/v120.mjs [URL] et node tests/ranking.mjs [URL]. Les deux acceptent --prove-fail pour rejouer la 1.1.3.

### 1.1.3 — 1er janvier 2027
- Téléphone en portrait (480 px ou moins) : lecteur en premier, petit en-tête, chaînes en bande horizontale, vidéo du jour sur une ligne sous le lecteur et commandes fixées en bas.
- Cache hors ligne : tv-ia-1.1.3.
- Test : node tests/phone.mjs [URL] (--prove-fail rejoue la 1.1.2).

### 1.1.2 — 1er janvier 2027
- Retrait de la vidéo « FUNNY FROG T-REX CHASE! » et filtre permanent contre les dinosaures. Test : node tests/dinosaurs.mjs.
- Les données de data/*.json sont chargées depuis le réseau d’abord, avec le cache en secours hors ligne. Une nouvelle liste apparaît dès le premier chargement, même si la version du service worker ne change pas.
- Quand un nouveau service worker prend le contrôle, la page se recharge une fois, avec protection contre les boucles.
- L’application installée s’ouvre en plein écran, avec repli standalone. Le bouton « Plein écran » agrandit toute l’application et centre la carte X. L’en-tête et les commandes se masquent après 3 secondes sans action et réapparaissent à la prochaine action.
- Limite : la page ne peut pas forcer le lecteur propre à X en plein écran ; seul le bouton de X peut le faire. La prise en charge du plein écran par Tizen est inconnue.
- Cache hors ligne : tv-ia-1.1.2.
- Tests : node tests/sw-update.mjs [URL] (simulation sur un serveur local à partir des fichiers locaux ou publiés) et node tests/fullscreen.mjs [URL]. Les deux acceptent --prove-fail pour rejouer la 1.1.1.

### 1.1.1 — 1er janvier 2027
- Vidéo retirée à la demande de Pascal : sa légende citait une chanson au titre suggestif. Retirée aussi de « Dernières 24 h ». Les favoris enregistrés qui la citent sont ignorés.
- En paysage, la carte X entière est ajustée à l’écran et placée au-dessus des commandes. Sur téléphone en paysage court, le lecteur est visible dès l’ouverture.
- « À propos » devient un bouton à icône sur les écrans étroits, avec un nom accessible.
- Le script de rafraîchissement rejette les légendes et titres de chansons suggestifs.
- Cache hors ligne : tv-ia-1.1.1.
- Tests : node tests/check.mjs, node tests/tv-remote.mjs, node tests/v111.mjs (ajouter --prove-fail à ce dernier pour vérifier que les tests détectent l’ancien état).

### 1.1.0 — 1er janvier 2027
- Mode télécommande Samsung.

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
