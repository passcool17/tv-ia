# TV IA

Lien : https://passcool17.github.io/tv-ia/
Dépôt : https://github.com/passcool17/tv-ia
État : version 1.3.3, prototype publié. 290 vidéos IA, dont 14 « Choix de Pascal » approuvés visuellement par le Testeur QA.

## Fonctions
- Chaîne « Chats drôles » en premier, puis « Dernières 4 h » (ou « Dernières 24 h » si moins de 5 vidéos sûres), Animaux, Bébés animaux, Cinéma, Espace, Absurde, Musique & danse, Favoris.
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
Bloc `recent` : `updatedAt`, `windowHours` (4, 8 ou 24), `ids`.

Critères : vidéo native, clairement faite par IA, bon engagement, anglais, français ou sans langue. Exclus : contenu sensible, politique, gore, publicité, deepfake de personnes réelles, langage vulgaire, horreur, mineurs dans un contexte incertain.

## Règles permanentes
- **Aucun dinosaure, jamais.** Aucune vidéo de dinosaures dans TV IA : ni dans les chaînes, ni dans la vidéo du jour, ni dans les vidéos récentes, ni dans les favoris. Le script de rafraîchissement rejette ces vidéos d’après la légende, l’auteur, le texte alternatif et les mots-dièse, en français et en anglais. La revue manuelle doit aussi écarter une vidéo qui montre un dinosaure sans le mentionner dans son texte.

- **Priorité aux vidéos drôles.** Toutes les chaînes privilégient les gags et les animaux dans des situations humaines. Les chansons convenables restent permises, mais elles sont généralement classées plus bas.

## Crédits
Chaque carte affiche « Vidéo de @auteur » et un lien vers le post original. La lecture se fait dans le lecteur de X.

## Mise à jour de la liste
La liste est rafraîchie seulement à la demande de Pascal. Voir `tools/README-refresh.md`.

## Changements
### 1.2.3 — 1er janvier 2027
- Ajout de 129 vidéos IA approuvées visuellement : 33 de @KediVeKokteyl et 96 de @u_kiyonma, avec des légendes courtes en français.
- 232 vidéos refusées par le Testeur QA ajoutées au blocage permanent (`blockedIds`). Nouveaux filtres d’importation : sujet animal, vocabulaire vulgaire turc, alcool et sports sans chat.
- Traduction en français des légendes de deux « Choix de Pascal » (2139024183497564437 et 2139047279277281587).
- Bouton « Mode cinéma » sur sa propre ligne, sous la carte X et ses liens.
- Ordre inchangé : vidéo épinglée, 12 « Choix de Pascal », @viramimoza, @KediVeKokteyl, @u_kiyonma, puis les autres. Lecture toujours dans le lecteur officiel de X.
- Cache hors ligne : tv-ia-1.2.3.
- Tests : `node tests/v123-filters.mjs` et `node tests/v123-cinema-button.mjs [URL]` (`--prove-fail` rejoue la 1.2.2).

### 1.2.2 — 1er janvier 2027
- Ajout des 12 « Choix de Pascal », juste après la vidéo épinglée, dans Chats drôles. Les autres vidéos restent dans la file privée jusqu’à leur validation visuelle.
- File privée et dossier visuel pour les nouveaux posts de @viramimoza, @KediVeKokteyl et @u_kiyonma. Ajout à l’application seulement après validation visuelle et vérification de la lecture sans connexion.
- « Choix de Pascal » : ajout d’un post individuel avec `node tools/pick.mjs <lien X>`. Ces choix suivent la vidéo épinglée et précèdent les comptes prioritaires.
- Profil de style et recherches multilingues dans `data/reference-picks.json` ; priorité aux vidéos semblables.
- Filtre contre l’alcool et conservation du blocage permanent du correctif 1.2.1b.
- Cache hors ligne : tv-ia-1.2.2.
- Tests : `node tests/v122.mjs` et `node tests/v122-picks.mjs` (`--prove-fail` rejoue la 1.2.1).

### 1.2.1b — 1er janvier 2027
- Retrait définitif de deux vidéos de @viramimoza refusées pour alcool ou contenu suggestif (`blockedIds`). Correction de la légende 2138943970646376802.
### 1.2.1 — 1er janvier 2027
- Mode cinéma : grand bouton sur le lecteur et bouton dans la barre de commandes. L’intégration officielle de X est agrandie et recadrée sur la vidéo, sans modifier le contenu de X. La vidéo entière reste visible ; des bandes sombres apparaissent si son format diffère de celui de l’écran.
- Il faut toucher le bouton Lecture de X pour démarrer la vidéo. Toucher l’écran affiche « Quitter » pendant 3 secondes ; Retour, Échap et la touche 10009 quittent aussi ce mode. Suivante, précédente, glissement et Auto-suivant conservent le mode cinéma.
- Indication affichée une seule fois, avec une flèche vers le plein écran propre au lecteur X.
- Tablette et TV en paysage : les boutons J’aime, J’aime moins, Surprise et Partager sont visibles sans défiler.
- Tablette en paysage (1024×768, 1280×800, 1340×800) : les quatre actions sont dans une colonne à côté du lecteur ; elles et la barre de commandes restent visibles sans défiler.
- Vidéo épinglée : https://x.com/viramimoza/status/2137938660053991446 (`pinned: true`). À l’ouverture, dans Chats drôles et au début d’un cycle Auto-suivant, elle passe en premier, suivie dans Chats drôles des autres vidéos de @viramimoza.
- Ajout de 42 vidéos vérifiées : 26 pour les thèmes et les nouveautés, puis 16 de @viramimoza. L’importation de l’historique de ce compte reste partielle (voir tools/README-refresh.md).
- Chaîne « Dernières 4 h », avec repli sur « Dernières 24 h » si moins de 5 vidéos sûres.
- Réglages parents, empreinte du NIP et temps du jour enregistrés dans localStorage, IndexedDB et Cache Storage. Si une copie manque, une autre la restaure. Sans aucune copie, le minuteur revient à 30 minutes et exige un nouveau NIP avant tout changement.
- Limite du contrôle parental : il n’y a pas de serveur, donc ce verrou peut être contourné. Effacer toutes les données du site réinitialise le NIP, mais le minuteur reste activé. Pour un vrai verrou, utiliser Google Family Link ou Bien-être numérique sur Android.
- Test des ajouts : node tests/v121.mjs [URL] (--prove-fail rejoue la 1.2.0).
- Cache hors ligne : tv-ia-1.2.1.
- Test : node tests/cinema.mjs [URL]. --prove-fail rejoue la 1.2.0.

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
- Faire vérifier visuellement les vidéos restantes de la file privée, puis demander l’accord de Pascal avant publication.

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


## Version 1.3.3 — 1er janvier 2027
- Ordre par défaut corrigé dans le fil vertical et dans toutes les chaînes : vidéo épinglée, puis les 14 choix de Pascal présents dans la chaîne, puis l’ordre aléatoire pondéré sans répétition.
- Test par vue : node tests/order133.mjs [URL].
- Légende corrigée : le chaton dans la neige mange seul. Les tests utilisent des identifiants fictifs pour vérifier le blocage.
- Cache hors ligne : tv-ia-1.3.3.

## Version 1.3.2 — 1er janvier 2027
- 290 vidéos : ajout de 19 vidéos IA approuvées par le Testeur QA, avec corrections de titres et d’une légende.
- Deux vidéos refusées par le Testeur QA sont ajoutées à la liste de blocage et contrôlées par tests/approvals-guard.mjs.
- Les rafraîchissements se font seulement à la demande de Pascal.
- Badge « Nouveau » sur les 12 plus récentes des 19 vidéos ajoutées.
- Cache hors ligne : tv-ia-1.3.2.

## Version 1.3.1 — 1er janvier 2027
- Les vidéos refusées par le QA sont exclues des fichiers publics de l’application. Seule la liste `blockedIds` de `data/videos.json` conserve les identifiants bloqués. Le doublon des métadonnées de refus est conservé dans la file privée.
- Une vidéo refusée par le QA et en attente de la décision de Pascal reste uniquement dans la liste privée `/workspace/apps/tv-ia-pending/data/rejected-awaiting-Pascal.json`, sans être ajoutée à `blockedIds`.
- `node tests/approvals-guard.mjs` compare tous les refus de `/workspace/qa/tv-ia/pending/**/approvals.json` aux fichiers publics. `--clean` retire les entrées refusées. Le contrôle est exécuté par `approve`, `pick` et `refresh`.
- Noms accessibles des boutons alignés sur le texte visible, choix de Devine visibles sur téléphone, fermeture des panneaux par Échap et bouton du chat compact.
- Cache hors ligne : tv-ia-1.3.1.
- Tests : `node tests/run-all.mjs [URL]`, `node tests/approvals-guard.mjs`, `node tests/approvals-tools131.mjs`, `node tests/fixes131.mjs [URL]` (axe-core à 384×854 et 412×915).

## Version 1.3.0 — 1er janvier 2027
- 271 vidéos. Le rafraîchissement de 14 h ajoute 21 vidéos approuvées; 4 vidéos refusées sont bloquées et un filtre écarte les promotions (abonnements, monétisation, chaînes YouTube). Deux nouveaux choix de Pascal approuvés par le QA, juste après la vidéo épinglée : tanuki_nikomi 2138817494022287848 et Catkingdomyfsr 2139033990090965134 (Chats drôles).
- Fil vertical sans fin, vue par défaut sur téléphone portrait : glisser vers le haut pour la suivante, vers le bas pour la précédente; molette, flèches et télécommande haut/bas. « Vue classique » garde l’ancienne présentation, qui reste celle par défaut sur tablette, téléviseur et ordinateur.
- Badges « Nouveau » : seulement les petits lots approuvés dans les dernières 24 h, 12 vidéos au maximum. Un gros lot de plus de 12 vidéos n’est pas marqué, sauf la sélection de 21 vidéos de 14 h dont les 12 plus récentes le sont.
- Mise à jour de data/videos.json environ toutes les 15 min si la page est visible, sans recharger. Le fil tourne sur le catalogue approuvé; une vidéo vraiment nouvelle n’arrive qu’après le rafraîchissement et l’accord QA.
- Ordre par défaut aléatoire et pondéré dans la vue classique; aucune répétition avant d’avoir vu toute la chaîne. Réglage parent « Ordre : Aléatoire / Meilleures d’abord ».
- Titre français de 50 caractères maximum au-dessus de chaque carte X; refresh, pick et approve l’exigent.
- Préchargement d’une seule vidéo suivante, désactivé si l’économiseur de données est actif.
- Chat hôte (3 poses) et 10 extraits vocaux; son coupé tant qu’on ne l’active pas. Dans le fil, le petit bouton du chat ouvre Top de la semaine, Devine ! et Envoyer à papa.
- Top de la semaine local. Envoyer à papa prépare un message, sans envoi automatique. Devine ! : 20 questions avec une image extraite de la vidéo.
- Réglages parents, après le NIP : « À approuver ». Le manifeste public ne contient que des identifiants et des noms de compte. « Envoyer mes choix » produit un code TVIA1, appliqué par node tools/import-choices.mjs.
- Cache hors ligne : tv-ia-1.3.0.
- Tests : node tests/titles130.mjs, node tests/v130.mjs [URL], node tests/feed130.mjs [URL], node tests/fixes130.mjs [URL], node tests/promo130.mjs.

Prochaines étapes : passer la revue du Testeur QA sur la version 1.3.1 et vérifier le fil sur un vrai téléphone.
