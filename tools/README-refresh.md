# Rafraîchir la liste de TV IA

Aucune clé ni aucun secret dans le dépôt. Le script lit un fichier JSON déjà enregistré (résultat d’une recherche X publique) et fusionne les nouveautés.

## Commandes

Depuis `/workspace/apps/tv-ia` :

```
node tools/refresh.mjs /chemin/dump-recherche.json
```

Ajoute les posts inconnus qui ont une vidéo native et une mention IA, sans doublon. Les nouveaux posts arrivent avec `kid_safe: false` et `needs_review: true` : ils ne sont pas montrés comme sûrs tant qu’une personne ne les a pas revus.

```
node tools/refresh.mjs /chemin/dump-recherche.json --since 8h
```

Recalcule le bloc `recent`. Si moins de 5 vidéos sûres ont été publiées dans les 8 dernières heures, le script passe aux dernières 24 h et écrit `windowHours: 24` et `fallback: true`. L’appli affiche alors « Dernières 24 h ».

```
node tools/refresh.mjs /chemin/dump-recherche.json --since 8h --check
```

Lance aussi `tools/check-embeds.mjs` sur les nouveaux ids, dans un Chrome neuf sans connexion X, et retire ceux qui ne jouent pas.

```
node tools/refresh.mjs /chemin/dump-recherche.json --since 8h --dry-run
```

Affiche le résultat sans écrire `data/videos.json`.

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
