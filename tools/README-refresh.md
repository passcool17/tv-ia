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

## Comptes prioritaires et révision visuelle privée (1.2.2)

À chaque rafraîchissement de 4 heures, exécuter `node tools/refresh.mjs --print-queries`. `authorPriority` contient une recherche et un curseur distinct pour @viramimoza, @KediVeKokteyl et @u_kiyonma. Récupérer toutes les pages depuis le dernier `since_id`, **sans limite de 4 heures**, en gardant au moins 150 lectures X en réserve.

    node tools/refresh.mjs /chemin/dump-recherche.json --author-dump /chemin/viramimoza.json --author-dump /chemin/kedi.json --author-dump /chemin/kiyonma.json --since 4h --check

Chaque fichier est un résultat X ou une liste de pages dans l’ordre. Si la dernière page contient encore `meta.next_token`, ou avec `--author-partial`, `lastSeenId` ne change pas. Pour l’historique, utiliser `--backfill-dump`, qui a son propre curseur `backfillUntilId`. X a déjà renvoyé une page vide alors que des posts plus anciens existaient ; vérifier avant de déclarer l’historique terminé.

Aucune nouvelle vidéo de ces trois comptes n’est publiée automatiquement. Après les filtres, elles vont dans la file privée `/workspace/apps/tv-ia-pending/data/pending.json`, hors du dépôt publié et du cache hors ligne. `TV_IA_PENDING_DIR` permet de choisir un autre dossier privé ; un dossier situé dans le dépôt est refusé. Chaque entrée contient `id`, `author`, `caption`, `preview_image_url` et `media_thumbnails`.

Les nouveaux posts des comptes prioritaires, les choix de Pascal et les vidéos semblables aux choix de Pascal passent tous par cette file. Sur l’ordinateur partagé, chaque import prépare aussi un dossier visuel dans `/workspace/qa/tv-ia/pending/AAAA-MM-JJ/`, avec cinq images extraites par vidéo. `--no-review-pack` reporte cette étape. Dans une autre copie, `--review-pack` la déclenche. `TV_IA_REVIEW_DIR` change le dossier de destination. Il faut Python avec Pillow et ffmpeg.

    node tools/review-pack.mjs --author viramimoza --limit 48 --out /workspace/qa/tv-ia/pending/viramimoza-1

Les options comprennent `--author`, `--limit`, `--date`, `--out`, `--cache`, `--preview-only` et `--picks --merge`. Les planches `contact-*.png` montrent jusqu’à 12 vidéos, 4 colonnes × 3 lignes, avec leur identifiant. `index.html` donne la liste complète. Les décisions déjà inscrites sont conservées.

Dans `approvals.json`, le Testeur QA écrit `"approve"`, `"reject"` ou laisse `null`, avec une raison. Chercher alcool, lingerie, contenu suggestif et dinosaures dans toutes les images, et ouvrir la vidéo originale en cas de doute. L’extraction ne détecte pas automatiquement ces éléments. Pour @KediVeKokteyl, dont le nom et la biographie mentionnent des cocktails, approuver seulement les vidéos de chats clairement sans alcool.

    node tools/approve.mjs /workspace/qa/tv-ia/pending/AAAA-MM-JJ/approvals.json --dry-run
    node tools/approve.mjs /workspace/qa/tv-ia/pending/AAAA-MM-JJ/approvals.json

L’approbation vérifie la lecture dans X sans connexion avant d’ajouter la vidéo à `data/videos.json`. Le refus est enregistré dans `rejected.json` privé et dans les listes publiques d’identifiants écartés ; un refus ne revient jamais dans la file. `blockedIds` contient aussi les deux vidéos retirées par le correctif 1.2.1b. Ces commandes modifient seulement les fichiers locaux ; publier demande un accord séparé.

Ordre dans Chats drôles : vidéo épinglée `2137938660053991446`, puis choix individuels de Pascal, @viramimoza, @KediVeKokteyl, @u_kiyonma, vidéos semblables aux choix de Pascal, puis les autres.

## Choix de Pascal : un seul post

    node tools/pick.mjs https://x.com/auteur/status/123456789

Cette commande ajoute uniquement le post indiqué au groupe « Choix de Pascal », en tête du dossier visuel. Elle retire les doublons selon l’identifiant du post et vérifie la lecture sans connexion. Options : `--channel chats`, `--dump résultat.json`, `--out dossier`. Le post reste privé jusqu’à l’approbation visuelle.

## Profil de style des 12 choix de Pascal

Les 12 références sont dans `data/reference-picks.json`. Ce fichier sert seulement de référence et n’ajoute aucune vidéo à l’application.

- Des chats réalistes créés par IA, seuls ou en famille.
- Ils font des activités humaines : cuisiner, manger de gros repas, nettoyer et conduire.
- Comédie visuelle douce et absurde, compréhensible même sans légende.
- Vidéos verticales, avec des plans rapprochés et des décors du quotidien.
- Durée de 7 à 109 secondes, le plus souvent autour de 20 secondes.

À chaque rafraîchissement, `tools/refresh.mjs` calcule une ressemblance de 0 à 10 à partir des légendes, mots-dièses, textes alternatifs, de l’auteur, du format et de la durée. À partir de 7, la vidéo est considérée comme semblable et attend une validation visuelle. Une nouvelle vidéo semblable passe dans Chats drôles si aucune catégorie n’est imposée. Tous les filtres restent actifs. La ressemblance ne repose pas sur une analyse des images.

Alterner quelques recherches parmi les suivantes en respectant la réserve de 150 lectures X. Elles sont aussi affichées par `--print-queries` dans `referenceSimilar`.

- Anglais : `AI cat cooking`, `AI cats kitchen funny`, `AI cat eating noodles`, `AI cats acting like humans`, `funny AI kitten family`, `AI cat wearing clothes funny`.
- Français : `chat IA cuisine`, `chats IA qui cuisinent`, `chat IA drôle repas`, `chats IA comme des humains`, `chatons IA famille drôle`.
- Turc : `yapay zeka kedi yemek`, `yapay zeka komik kedi`, `AI kedi mutfak`, `komik kedi şef`.
- Japonais : `AI猫 料理`, `AI猫 面白い`, `猫 面白い ドタバタ`, `AI猫 ご飯`.
- Espagnol : `gato IA cocinando`, `gatos IA divertidos`.
- Allemand : `KI Katze kocht`, `lustige KI Katzen`.
- Chinois : `AI猫咪 做饭`, `AI猫咪 搞笑`.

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

Dans l’appli, après les priorités décrites plus haut, chaque chaîne est triée par note comique décroissante, puis par date de publication décroissante. Le script trie par note comique, puis par mentions J’aime et vues. La vidéo du jour est la vidéo sûre et lisible la plus drôle de toute la liste. « Surprise » et « Auto-suivant » utilisent un tirage pondéré : chaque tranche de 2,5 points double le poids.

Les votes « J’aime » et « J’aime moins » restent dans le navigateur du spectateur et modifient seulement son affichage. Le script de rafraîchissement ne peut pas les lire.

## Mode cinéma (1.2.1)
js/cinema.js contient le format des vidéos non carrées et les hauteurs mesurées des intégrations X à 550 px. Pour une nouvelle vidéo, mediaRatio peut être ajouté à son entrée dans data/videos.json (largeur / hauteur de la zone vidéo). Sans cette valeur, le mode cinéma suppose une zone carrée, le format le plus courant. La position est calculée à partir de la hauteur de l’iframe communiquée par X.

## Alcool et contenus suggestifs (1.2.2)

tools/review.mjs filtre les légendes qui mentionnent de l’alcool en turc, anglais, français et en japonais, ainsi que les contenus suggestifs. Le nom du compte @KediVeKokteyl et sa biographie ne suffisent pas à rejeter une vidéo ; chaque image doit quand même être vérifiée par une personne.

## Filtres d’importation et blocage permanent (1.2.3)
- Les nouveaux posts des comptes prioritaires et ceux destinés aux chaînes Chats drôles, Animaux et Bébés animaux doivent mentionner un chat ou un autre animal lorsque le texte permet de le vérifier. Les autres chaînes conservent leurs propres sujets. Un post d’un compte prioritaire sans texte peut aller dans la file privée pour une revue visuelle ; un choix individuel de Pascal reste soumis à la revue visuelle.
- Rejet des termes vulgaires turcs et des mentions d’alcool en turc, anglais, français et japonais.
- Rejet des posts sportifs de @u_kiyonma qui ne mentionnent pas de chat.
- Chaque refus appliqué par `tools/approve.mjs` ajoute aussi l’identifiant à `blockedIds`.
- Test : `node tests/v123-filters.mjs` (`--prove-fail` rejoue la 1.2.2).
