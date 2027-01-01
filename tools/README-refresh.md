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
