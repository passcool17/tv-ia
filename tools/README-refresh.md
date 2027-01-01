# Rafraîchir la liste de TV IA

Aucune clé ni aucun secret dans le dépôt. Le script lit un fichier JSON déjà enregistré (résultat d’une recherche X publique) et fusionne les nouveautés.

## Commandes

Depuis `/workspace/apps/tv-ia` :

```
node tools/refresh.mjs /chemin/dump-recherche.json
```

Ajoute les posts inconnus qui ont une vidéo native et une mention IA, sans doublon. Les nouveaux posts arrivent avec `kid_safe: false` et `needs_review: true` : ils ne sont pas montrés comme sûrs tant qu’une personne ne les a pas revus.

Sans option, chaque rafraîchissement recalcule le bloc `recent` sur les **4 dernières heures** :

```
node tools/refresh.mjs /chemin/dump-recherche.json --since 4h
```

Les vidéos les plus drôles passent en premier. Si moins de 5 vidéos sûres ont été publiées dans les 4 dernières heures, le script passe aux dernières 24 h et écrit `windowHours: 24` et `fallback: true`. L’appli affiche « Dernières 4 h », ou « Dernières 24 h » en cas de repli. `--since 8h` et `--since 24h` restent acceptés.

La routine de rafraîchissement du Chef de cabinet est prévue toutes les 4 heures, à 2 h, 6 h, 10 h, 14 h, 18 h et 22 h (heure de Toronto). Ce dépôt ne crée aucune routine.

```
node tools/refresh.mjs /chemin/dump-recherche.json --since 4h --check
```

Lance aussi `tools/check-embeds.mjs` sur les nouveaux ids, dans un Chrome neuf sans connexion X, et retire ceux qui ne jouent pas.

```
node tools/refresh.mjs /chemin/dump-recherche.json --since 4h --dry-run
```

Affiche le résultat sans écrire `data/videos.json`.

## Priorité à @viramimoza (1.2.1)

À chaque rafraîchissement de 4 heures, exécuter `node tools/refresh.mjs --print-queries`. La section `authorPriority.viramimoza` fournit la recherche `from:viramimoza has:videos -is:retweet` et `since_id`, lu dans `data/videos.json` → `authorSync.viramimoza.lastSeenId`. Cette recherche n’a **aucune limite de 4 heures**. Récupérer toutes les pages depuis ce dernier id, en gardant au moins 150 lectures X de réserve pour les prochains rafraîchissements.

```
node tools/refresh.mjs /chemin/dump-recherche.json --author-dump /chemin/viramimoza.json --since 4h --check
```

Le fichier de l’auteur est un résultat X ou une liste de toutes ses pages, dans l’ordre. Si la dernière page contient encore `meta.next_token`, ou avec `--author-partial`, `lastSeenId` ne change pas. Les posts écartés sont inscrits avec leur raison dans `authorSync.viramimoza.skipped`.

Les nouveaux posts de ce compte sont ajoutés dans Chats drôles, même lorsque leur légende ne contient que des émojis. Ils restent `kid_safe: false` et `needs_review: true`, et sont masqués dans l’application jusqu’à la vérification visuelle. Vérifier aussi la lecture sans connexion. Après ces vérifications, mettre `kid_safe: true`, retirer `needs_review` et renseigner `logged_out_play`. Retirer une vidéo refusée et inscrire son id et la raison dans `skipped`. Les filtres contre les dinosaures et le contenu suggestif s’appliquent toujours.

Chaque rafraîchissement place la vidéo `pinned: true` en premier, puis @viramimoza, puis les autres vidéos selon leur note comique. Le champ `pinned` existant est conservé. Dans l’application, la priorité de @viramimoza s’applique à Chats drôles et à son Auto-suivant ; la vidéo épinglée apparaît aussi en premier dans les autres listes qui la contiennent.

Historique : pour importer d’anciennes pages, passer leur résultat dans le fichier principal ou dans `--author-dump`. Si `--author-dump` sert uniquement à l’historique, ajouter `--author-partial` pour conserver le curseur des nouveaux posts, puis mettre à jour manuellement `backfillUntilId` avec le plus ancien id récupéré. X a déjà renvoyé une page vide alors que des posts plus anciens existaient ; vérifier avant de déclarer l’historique terminé. Les résultats déjà récupérés mais pas encore vérifiés sont listés dans `pendingReview`.

Vérifier la lecture sans connexion de toute la liste :

```
node tools/check-embeds.mjs data/videos.json /workspace/qa/tv-ia/embed-check.json
```

Le script de rafraîchissement met aussi à jour `daily` : meilleure vidéo sûre publiée aujourd’hui (heure de Toronto), sinon meilleure vidéo sûre déjà retenue.

Ne crée aucune routine.

## Filtre des légendes suggestives

tools/refresh.mjs rejette les nouveaux posts dont la légende ou l’auteur contient des mots suggestifs, sans tenir compte des majuscules et en respectant les limites des mots. Il retire aussi les vidéos déjà enregistrées qui correspondent à ce filtre, ainsi que leurs références dans daily et recent. Test : node tests/v111.mjs.

## Filtre permanent : aucun dinosaure

Aucun dinosaure, jamais. tools/refresh.mjs rejette les posts qui mentionnent un dinosaure dans la légende, le nom ou le compte de l’auteur, le texte alternatif ou les mots-dièse (anglais et français). Il retire aussi les vidéos déjà enregistrées qui correspondent. Test : node tests/dinosaurs.mjs.

## Catégories (1.2.0)

Le script reconnaît chats, animaux, bebes (Bébés animaux), cinema, espace, absurde et musique (Musique & danse). Il déduit la catégorie de la légende. Pour l’imposer, ajoute "category": "espace" à un objet de recherche, ou à un post individuel ; la catégorie du post est prioritaire. Une catégorie inconnue est ignorée. Il n’existe aucune chaîne de dinosaures.

L’appli masque toute chaîne contenant moins de trois vidéos visibles, sauf Favoris.

## Recherches par défaut

    node tools/refresh.mjs --print-queries

Affiche les recherches de tools/search-queries.json, en anglais et en français, orientées vers les saynètes drôles où des animaux se comportent comme des humains. Le script lui-même ne fait aucune recherche sur X : utilise ces requêtes pour préparer le fichier JSON, avec peu de lectures X.

Si un post vérifié manuellement ne mentionne pas l’IA (par exemple une légende composée seulement d’émojis), ajoute au fichier de recherche "reviewedAI": "explication de la vérification visuelle". N’utilise ce champ que pour une sélection revue à la main. Les nouveaux posts restent à revoir avant publication.

## Date d’ajout et nouveautés

Chaque nouvelle vidéo reçoit addedAt, un horodatage ISO. Les vidéos présentes depuis la 1.0.0 ont 2027-01-01T10:15:15-05:00. Les rafraîchissements suivants conservent cette valeur. L’appli affiche « Nouveau » si addedAt est postérieur à la visite précédente enregistrée dans le navigateur.

## Classement : les vidéos drôles d’abord

funny est une note de 0 à 10 :

- **9–10** : excellente saynète ou comédie burlesque, par exemple des chats habillés dans une situation humaine avec des gags visuels. Référence : https://x.com/viramimoza/status/2137938660053991446
- **7–8** : gag clair, humour absurde ou animal comique.
- **5–6** : humour léger, situation amusante.
- **3–4** : surtout mignon ou divertissant, peu comique.
- **0–2** : mignon, impressionnant, calme, informatif, ou chanson interprétée sans gag.

Les vidéos relues ont funnySource: "manual" et gardent leur note. Les nouvelles vidéos reçoivent une estimation automatique (funnySource: "heuristic") à partir de mots comme funny, lol, slapstick, meme, drôle et des émojis 😂 🤣. Les chansons restent permises si elles conviennent aux enfants ; elles sont marquées music: true et reçoivent une note plus basse. Une musique de fond sous un gag ne suffit pas à réduire la note. Pour une correction qui prime sur tout, écris funnyOverride entre 0 et 10.

Dans l’appli, chaque chaîne est triée par note comique décroissante, puis par date de publication décroissante. Le script trie par note comique, puis par mentions J’aime et vues. La vidéo du jour est la vidéo sûre et lisible la plus drôle de toute la liste. « Surprise » et « Auto-suivant » utilisent un tirage pondéré : chaque tranche de 2,5 points double le poids.

Les votes « J’aime » et « J’aime moins » restent dans le navigateur du spectateur et modifient seulement son affichage. Le script de rafraîchissement ne peut pas les lire.

## Mode cinéma (1.2.1)
js/cinema.js contient le format des vidéos non carrées et les hauteurs mesurées des intégrations X à 550 px. Pour une nouvelle vidéo, mediaRatio peut être ajouté à son entrée dans data/videos.json (largeur / hauteur de la zone vidéo). Sans cette valeur, le mode cinéma suppose une zone carrée, le format le plus courant. La position est calculée à partir de la hauteur de l’iframe communiquée par X.
