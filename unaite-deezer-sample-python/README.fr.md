# DeezerDig, par l'équipe Flowzy

*English: [README.md](README.md)*

Hackathon Deezer × Unaite, Paris, 28–29 novembre 2026. Track 1 : GenAI et hyper-personnalisation.

**Don't just listen. Dig.** (N'écoute pas seulement. Creuse.)

## Ce que c'est

Une chanson passe sur Deezer. L'auditeur appuie sur **Dig**. Il reçoit de courtes cartes qui racontent la chanson et la culture autour d'elle. Il passe d'une carte à l'autre pendant que la musique joue.

Chaque carte est écrite à partir d'une recherche web en direct, et chaque carte affiche sa source. Les histoires partent de la chanson en cours et des artistes préférés de l'auditeur. L'auditeur peut aussi parler à un guide à la voix et lui poser des questions.

## Parcours de démo en 2 minutes

1. Ouvre `http://localhost:3000/dig` dans un navigateur sur ordinateur. La page est conçue au format téléphone.
2. Clique sur **Connect Deezer** et connecte-toi avec le compte Deezer de l'équipe.
3. Sur la page d'accueil, appuie sur une tuile de chanson. Le titre se lance, et un petit lecteur apparaît en bas.
4. Appuie sur le petit lecteur pour ouvrir le lecteur complet. Appuie sur **Dig**, à côté de **Lyrics**. (Le petit lecteur a aussi un bouton **Dig**.)
5. Fais glisser les cartes vers le haut. Tu peux aussi faire défiler avec deux doigts, ou utiliser la flèche du bas. Chaque carte a un titre, une courte histoire et un lien vers sa source.
6. Reste appuyé sur le cœur pour réagir à une carte.
7. Appuie sur **Another song**. Le guide passe à une chanson qui a un lien documenté avec la première.
8. Appuie sur **Talk to your guide** et autorise le micro. Pose une question à voix haute, ou écris-la. Tu peux aussi dire « suivant », « retour », « pause » ou « joue » suivi d'un titre.
9. Appuie sur **✕** en haut à droite. Tu vois **Your dig playlist**. Tu peux appuyer sur **Save as Deezer playlist**, ou sur l'icône de partage en haut à droite.
10. Autres entrées : sur la page d'accueil, la tuile **Dig** permet de choisir un artiste, une scène ou une époque tirés de tes goûts, ou de dire ce que tu veux explorer. La carte **Daily Dig** ouvre une histoire par jour.

Les noms des boutons sont donnés ici en anglais. L'interface existe aussi en français (voir le bouton FR/EN de la page `/pitch`).

Pour voir le pitch et l'application côte à côte, ouvre `http://localhost:3000/pitch`.

## Comment le lancer

Il faut Python 3.10 ou plus récent. Node.js 22.18 ou plus récent est nécessaire seulement pour le lecteur web Deezer, qui est facultatif.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
```

Sous Windows, active l'environnement avec `.venv\Scripts\activate`.

Remplis `.env`. Ne mets jamais ce fichier dans git.

| Variable | Ce que c'est |
|---|---|
| `DEEZER_CLIENT_ID` | Identifiant OAuth de l'équipe, fourni par le portail du hackathon |
| `DEEZER_APP_ID` | Identifiant d'application pour le lecteur web, fourni par le portail du hackathon |
| `GEMINI_API_KEY` | Clé Gemini (Google AI Studio). Les cartes sourcées demandent la facturation activée sur cette clé |
| `GRADIUM_API_KEY` | Clé Gradium pour la voix. Les routes Dig ont aussi besoin de cette clé |
| `GRADIUM_VOICE_ID` | Facultatif. Une voix par défaut est utilisée si le champ est vide |
| `GEMINI_MODEL` | Facultatif. Le modèle par défaut est `gemini-3.5-flash-lite` |

Facultatif : les chansons entières avec le lecteur web Deezer. Utilise le jeton JFrog du portail. Garde le jeton dans le terminal seulement.

```sh
export JFROG_TOKEN=[ton jeton]
npm run sdk:install
```

Sans cette étape, les chansons sont jouées en extraits de 30 secondes.

Lance le serveur :

```sh
python app.py
```

Ensuite :

- Ouvre `http://localhost:3000/dig` ou `http://localhost:3000/pitch`.
- L'adresse doit être exactement `localhost:3000`. `127.0.0.1` ou un autre port ne fonctionne pas avec la connexion Deezer.
- Clique sur **Connect Deezer** et connecte-toi avec le compte de l'équipe.
- Si tu redémarres le serveur, tu es déconnecté. Connecte-toi de nouveau.
- Ne lance qu'une seule application de démarrage à la fois sur le port 3000.

Tests :

```sh
python -m unittest discover -s tests
```

Les tests utilisent des réponses Deezer simulées. Ils n'utilisent pas le réseau. Une vraie connexion, une vraie lecture, une vraie recherche et une vraie voix doivent être vérifiées à la main.

## Les pages

| Page | Ce que c'est |
|---|---|
| `/dig` | Le produit. Une page d'accueil dans le style de Deezer, un lecteur avec un bouton **Dig** à côté de **Lyrics**, les cartes du dig et un récapitulatif |
| `/pitch` | La page de présentation. Le texte du pitch est d'un côté, et l'application en direct est de l'autre côté, dans un cadre de téléphone |
| `/` | Le premier prototype de l'équipe : la page vocale Culture Guide |
| `/playground` | L'éditeur GraphQL du kit de démarrage d'origine |

La page `/pitch` a des boutons **Start pitch** et **Rehearse**, un minuteur de 6 minutes, le téléphone d'un ami, des panneaux **Questions** et **Checklist**, et un bouton FR/EN. Elle a aussi un mode « recorded cards » (cartes enregistrées) : **Record this dig** enregistre dans le navigateur les cartes affichées, et la même chanson peut les rejouer plus tard. C'est une solution de secours si le réseau est lent.

## Comment ça marche

- **Cartes.** Le navigateur appelle `POST /api/dig/research`. Le serveur envoie une requête à Gemini avec l'ancrage Google Search (« grounding »). Gemini renvoie plusieurs courtes histoires. Chaque histoire est liée aux pages web d'où elle vient. Une carte sans source est supprimée. Les sources faibles, comme les sites de paroles, les boutiques et les réseaux sociaux, ne comptent pas.
- **Angles (« lenses »).** Chaque carte regarde le sujet sous un seul angle : la chanson, la scène, l'époque, le son, le look, l'onde de choc (« ripple »), ou les paroles.
- **Questions et chanson suivante.** `POST /api/dig/ask` donne une réponse sourcée à une question. `POST /api/dig/next` trouve une autre chanson qui a un lien documenté avec la chanson en cours. Les deux utilisent la même recherche web.
- **Solution de repli.** Si l'ancrage Google Search n'est pas disponible (par exemple, pas de facturation sur la clé Gemini), l'application utilise un guide conversationnel. Dans ce cas, le texte n'a pas de sources.
- **Style.** Deux fichiers de calibrage guident l'écriture : `deezer_music_agent/AGENTS_juicy_stories.json` et `deezer_music_agent/AGENTS_history_context.json`. Leurs exemples servent seulement à montrer le style. Ils ne sont pas utilisés comme des faits.
- **Guides.** L'auditeur choisit un guide dans `deezer_music_agent/AGENTS_personas.json` : Culture Guide, Music Professor, Host ou Music Journalist. Il peut aussi créer son propre guide à partir d'une phrase.
- **Voix.** Gradium fait la reconnaissance vocale et la synthèse vocale. En mode **Talk to your guide**, l'auditeur parle, le guide répond à voix haute, et l'auditeur peut l'interrompre. Les commandes vocales marchent en anglais et en français : suivant, retour, une autre chanson, pause, plus fort, moins fort, « joue … ». Chaque guide a un extrait de voix. Il y a aussi un micro sur la page de départ du dig.
- **Images.** Les images des cartes viennent de Wikipédia (`GET /api/dig/image`), avec un lien vers la page pour le crédit.
- **Deezer.** La connexion utilise OAuth avec PKCE. Les données de l'auditeur viennent de l'API GraphQL de Deezer, à travers le serveur local (`POST /api/pipe`). La musique est jouée avec le SDK du lecteur web Deezer, ou en extrait de 30 secondes.

### Comment c'est personnalisé

- Un dig part de la chanson en cours et des artistes préférés de l'auditeur.
- La page de départ propose des artistes, des scènes et des époques tirés des goûts de l'auditeur.
- L'auditeur choisit une humeur Flow (Love, Sport, Bonne humeur, Chill, Soirée, Découverte, Concentration). L'humeur oriente les histoires.
- L'auditeur choisit le guide et sa voix, ou crée son propre guide.
- La page d'accueil affiche une carte **Daily Dig** (« Le Dig du jour »), construite à partir des digs précédents et des favoris de l'auditeur.
- L'interface et le guide fonctionnent en anglais et en français.

## Ce qui est réel et ce qui est une vision

| Réel : dans le code aujourd'hui | Vision : pas construit |
|---|---|
| Cartes sourcées à partir d'une recherche web en direct | Un studio où les artistes et les labels ajoutent leurs propres histoires et photos |
| Questions et « Another song », avec des sources | Des sources vérifiées fournies par des partenaires |
| Guide vocal avec interruption et commandes vocales | Une application mobile native (aujourd'hui, il y a seulement l'application web au format téléphone) |
| Quatre guides, plus des guides personnalisés | Des histoires basées sur l'historique d'écoute |
| Réactions sur les cartes | |
| Une playlist du dig à la fin, qui peut être enregistrée sur Deezer | |
| Partage d'un dig à un ami sous forme de carte avec un lien (montré sur le téléphone de l'ami dans `/pitch`) | |
| Anglais et français | |

À propos de l'historique d'écoute : le navigateur demande `GET /api/listener/profile`, mais le serveur n'a pas cette route. C'est un point d'accroche pour plus tard. Aujourd'hui, l'application utilise seulement les artistes et les titres favoris.

## Limites connues

- **Les faits peuvent encore être faux.** Les cartes dépendent de sources web et d'un modèle de langage. Une source peut se tromper, et le modèle peut mal lire une source. Chaque carte affiche sa source pour que l'auditeur puisse vérifier.
- **Les cartes sourcées demandent la facturation sur la clé Gemini.** Sans elle, ou quand la clé atteint sa limite d'utilisation, l'application affiche un texte sans source venant du guide de repli, ou une erreur.
- **Les routes Dig ont besoin de `GRADIUM_API_KEY`.** Si la clé manque, le serveur répond `voice_not_configured`, même pour les cartes en texte.
- **Une seule lecture complète par compte Deezer.** Un deuxième appareil ou le téléphone de l'ami joue l'extrait de 30 secondes.
- **La voix demande l'autorisation du micro** dans le navigateur. Une salle bruyante rend la reconnaissance vocale moins bonne.
- **La recherche peut être lente ou ne rien renvoyer.** Le serveur réessaie, puis affiche une erreur avec un bouton **Try again**.
- **Les sessions sont en mémoire.** Redémarrer le serveur déconnecte tout le monde.
- **En local seulement.** L'application tourne sur `localhost:3000`, sur un seul ordinateur. Elle n'est pas déployée.
- **Stockage du navigateur.** L'humeur Flow, le Daily Dig, les cartes enregistrées et les digs partagés sont gardés dans le stockage local du navigateur. Ils ne sont pas enregistrés sur un serveur.
- **Enregistrer une playlist modifie le compte Deezer de l'équipe.**

## Équipe

Équipe **Flowzy**.

## Crédits et restrictions d'usage

- Le SDK Deezer, les API Deezer et le jeu de données Deezer sont fournis pour ce hackathon seulement. Il ne faut pas les redistribuer ni les publier. Le paquet privé `@deezer/sdk-player` n'est pas dans ce dépôt.
- Le compte Deezer Premium est réservé à l'équipe.
- Ne mets aucun secret dans git ni dans les canaux partagés : `.env`, `.npmrc`, le jeton JFrog, la clé Gradium, la clé Gemini, le mot de passe du compte.
- Ce projet part du kit de démarrage Python Unaite × Deezer. La licence du kit est dans [LICENSE](LICENSE) (MIT).
- Voix : Gradium. Texte et recherche web : Google Gemini avec l'ancrage Google Search. Images des cartes : Wikipédia et Wikimedia Commons.
- Deezer est une marque de Deezer. La page `/dig` imite l'apparence de Deezer pour la démo seulement. C'est un prototype de hackathon, et non un produit Deezer.

---

## Le premier prototype : Culture Guide (page `/`)

La page `/` est la première idée de l'équipe. C'est une conversation vocale avec un Culture Guide. Le guide parle de la culture derrière la musique de l'auditeur, et les chansons recommandées sont jouées pendant la conversation.

- **Agent.** Choisis un guide. Les guides et les règles sont dans `deezer_music_agent/` (voir son [README](deezer_music_agent/README.md), en anglais).
- **Contexte musical.** Le guide utilise les titres aimés de l'auditeur comme contexte.
- **Conversation.** Parle en direct avec le guide (Gradium pour la voix, Gemini pour les réponses).
- **Résumé partageable.** La page peut écrire un court résumé de la conversation et le lire à voix haute (`summary.py`, `make_summary/`).
- **Ligne de commande.** `python culture_guide.py` écrit un exemple de discussion dans `discussions/`. Utilise `--interactive` pour écrire tes propres réponses.

L'ancienne adresse `/talk` redirige maintenant vers la section Conversation de cette page.

## Notes du kit de démarrage d'origine

Ces notes viennent du kit de démarrage Python Unaite × Deezer. Elles sont toujours valables.

### Connexion

- Récupère tes identifiants sur la page d'accès équipe du portail du hackathon, avec le code privé remis par le staff.
- Ce flux PKCE n'a pas besoin de secret client.
- La redirection OAuth enregistrée auprès de Deezer doit être exactement `http://localhost:3000/callback`.
- Les droits du compte et les autorisations données à l'application déterminent les données et la lecture disponibles.

### Lecteur audio facultatif

La connexion et les requêtes GraphQL fonctionnent sans le SDK. Le paquet privé `@deezer/sdk-player` s'installe séparément depuis le registre officiel Deezer, avec les accès JFrog fournis pendant l'événement. Mets le jeton dans la variable `JFROG_TOKEN` de ton terminal, puis lance `npm run sdk:install`.

Le fichier `.env` contient seulement les identifiants client et application et les clés d'API. Le jeton JFrog reste dans le terminal. Ne le copie jamais dans le code, un README ou un dépôt. Le serveur expose seulement le fichier installé du lecteur à `/sdk-player.js`. Le paquet privé n'est pas redistribué dans ce dépôt.

### Fichiers principaux

- `app.py` : session, OAuth, renouvellement des jetons, relais GraphQL, et routes Dig et voix.
- `dig_research.py` : cartes sourcées.
- `voice.py`, `culture_guide.py`, `summary.py` : voix, guide et résumé.
- `public/dig.*`, `public/pitch.*` : les pages DeezerDig et pitch.
- `public/index.html`, `public/app.js`, `public/styles.css` : la page Culture Guide.
- `tests/` : tests avec des réponses Deezer simulées.

### Relais GraphQL

Le navigateur appelle `POST /api/pipe` avec `{ "query": "…", "variables": {} }`. Le serveur transmet la requête seulement à `https://pipe.deezer.com/api`, avec le jeton de la session. Une réponse HTTP 200 peut quand même contenir des erreurs GraphQL. Ces erreurs sont conservées pour aider au développement.

Chaque requête POST vérifie l'origine `http://localhost:3000` et le jeton CSRF reçu de `GET /api/session`. Le navigateur envoie ce jeton dans l'en-tête `X-CSRF-Token`.

### Sessions et limites

- Les jetons sont gardés dans la mémoire du serveur, avec un cookie de session HttpOnly et SameSite=Lax.
- Une session dure 12 heures au maximum. Elle est perdue au redémarrage du serveur.
- Le serveur renouvelle le jeton d'accès 30 secondes avant son expiration. Si le renouvellement échoue, connecte-toi de nouveau.
- Pour le SDK du lecteur, `/api/token` donne le jeton d'accès au navigateur. La page le garde en mémoire seulement. Le jeton de renouvellement n'est jamais envoyé au navigateur.
- Les corps de requête sont limités à 64 Kio. Les réponses JSON de Deezer sont limitées à 1 Mio. Les appels sortants ont un délai de 20 secondes et refusent les redirections.
- Les journaux d'accès sont désactivés, pour ne jamais écrire le code OAuth dans un journal.
- Ce serveur de développement écoute seulement sur la machine locale et utilise un seul processus. Un hébergement public demanderait HTTPS, d'autres réglages de cookies, un stockage partagé des sessions et un serveur HTTP de production.
- Ne publie pas `.env`, `.npmrc`, `node_modules` ou des jetons.

### Relais audio local

Le relais audio (`POST /api/media`) demande une session connectée et le jeton CSRF. Il accepte seulement les adresses HTTPS signées de fichiers MP3 sous `cdnt-stream.dzcdn.net/media/`. Il conserve les requêtes `Range`, refuse les redirections, et n'envoie aucun cookie ni jeton OAuth au CDN. Chaque réponse est limitée à 32 Mio.

### Erreur TLS sur macOS

Si Python affiche `CERTIFICATE_VERIFY_FAILED`, vérifie les certificats de ton installation Python. Avec l'installateur officiel python.org, lance `Install Certificates.command` dans le dossier `/Applications/Python 3.x/`, puis redémarre le serveur. Garde la vérification TLS activée.

### GraphQL playground

Après la connexion, ouvre `http://localhost:3000/playground`. L'éditeur utilise la même session, donc il n'y a aucun jeton à copier. Choisis un exemple, modifie la requête, et clique sur **Exécuter**. Les mutations peuvent modifier le compte connecté. Aucun historique n'est enregistré. Tests de l'éditeur : `npm run test:playground` (Node 22.18+).
