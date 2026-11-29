# Texte de soumission : DeezerDig

*English: [SUBMISSION.md](SUBMISSION.md)*

Texte prêt à coller dans le canal Discord #soumissions. Les organisateurs n'avaient pas publié de format exact au moment de l'écriture. Vérifie avec le staff, puis remplace tout ce qui est entre crochets.

---

**Projet :** DeezerDig (« Dig »)
**Équipe :** Flowzy
**Membres de l'équipe :** [noms]
**Track :** 1, GenAI et hyper-personnalisation

**Pitch en une ligne :** Don't just listen. Dig. Un bouton sur la chanson en cours, et tu reçois les histoires sourcées qui se cachent derrière, racontées par ton propre guide.

**Description**

Le streaming te donne toutes les chansons, mais pas l'histoire derrière elles. Avec DeezerDig, une chanson passe sur Deezer et tu appuies sur **Dig**, à côté de **Lyrics**. Tu reçois de courtes cartes à faire défiler, qui racontent la chanson et la culture autour d'elle : la scène, l'époque, le son, le look, et ce qui est venu après. Chaque carte est écrite à partir d'une recherche web en direct et affiche sa source. Une carte sans source est supprimée. Tu peux poser des questions par écrit ou à la voix, et le guide répond à voix haute. À la fin, tu obtiens une playlist du dig que tu peux enregistrer sur Deezer, et tu peux partager le dig avec un ami.

**Comment c'est personnalisé**

- Un dig part de la chanson que tu écoutes et de tes artistes préférés sur Deezer.
- La page de départ propose des artistes, des scènes et des époques tirés de tes propres goûts.
- Tu choisis une humeur Flow (Love, Sport, Chill…) et elle oriente les histoires.
- Tu choisis ton guide et sa voix (Culture Guide, Music Professor, Host, Music Journalist), ou tu crées ton propre guide à partir d'une phrase.
- Une carte « Le Dig du jour » sur la page d'accueil vient de tes digs précédents et de tes favoris.
- Ça fonctionne en anglais et en français.

**Technologies utilisées**

- Deezer : connexion OAuth (PKCE), API GraphQL pour les favoris et les playlists de l'auditeur, SDK du lecteur web pour la lecture.
- Google Gemini avec l'ancrage Google Search pour les cartes sourcées, les réponses et la chanson suivante.
- Gradium pour la voix : reconnaissance et synthèse vocales, avec interruption et commandes vocales.
- Python et Flask côté serveur. HTML, CSS et JavaScript simples dans le navigateur.

**Comment le lancer**

1. `cd unaite-deezer-sample-python`
2. `python3 -m venv .venv && source .venv/bin/activate && python -m pip install -r requirements.txt`
3. Copie `.env.example` vers `.env` et remplis les identifiants Deezer du portail du hackathon, `GEMINI_API_KEY` et `GRADIUM_API_KEY`.
4. `python app.py`
5. Ouvre `http://localhost:3000/dig` (l'adresse doit être exactement `localhost:3000`) et clique sur **Connect Deezer**.

Les instructions complètes sont dans `unaite-deezer-sample-python/README.fr.md`.

**Limites, dites honnêtement :** c'est une application web au format téléphone, qui tourne sur un ordinateur portable. Les faits dépendent de sources web et peuvent encore être faux ; c'est pourquoi chaque carte affiche sa source. Le studio pour les artistes et les labels, les sources vérifiées par des partenaires et une application mobile native sont la vision : ils ne sont pas construits.

**Liens**

- Dépôt (privé) : https://github.com/FDerrida/deezer_hackaton [comment le jury obtient l'accès]
- Vidéo de démo de secours : [lien]
- Support de pitch : [lien, ou « présenté en direct depuis la page /pitch »]

---

## Formulaire de soumission : ce qu'il faut préparer

| Le formulaire demande | Notre réponse |
|---|---|
| Nom de l'équipe | Flowzy |
| Pour chaque membre : nom complet, e-mail, école (3 obligatoires, 4e optionnel) | [à remplir : nom, e-mail, école, pour chaque membre] |
| Nom du projet | DeezerDig |
| Pitch (2 phrases max) | Le streaming te donne tous les titres, mais pas l'histoire derrière. DeezerDig transforme le titre que tu écoutes en cartes d'histoires sourcées sur sa culture, à faire défiler, avec un guide à qui tu peux parler. |
| Lien du dépôt GitHub | https://github.com/FDerrida/deezer_hackaton [doit être public, voir la note ci-dessous] |
| Instructions d'installation | `unaite-deezer-sample-python/README.fr.md` (anglais : `README.md`) |
| Lien de démo en direct ou de vidéo | [à remplir : lien vidéo, réglé sur « toute personne ayant le lien »] |
| Lien du pitch deck | [à remplir : lien vers les slides, réglé sur « toute personne ayant le lien »] |

Note sur « public » : les organisateurs demandent que tous les liens soient publics. Le dépôt est privé aujourd'hui, et le kit
de départ précise que le SDK, l'API et le dataset Deezer sont réservés au hackathon. Demande au staff ce qu'il préfère
(dépôt public, ou invitation pour le jury) avant de changer la visibilité. Teste chaque lien en navigation privée.

Format du pitch (message du staff) : une seule session à partir de 14 h à la cafétéria. 4 minutes de présentation, 2 minutes de questions.

## Texte des slides (pour le pitch deck)

1. **Culture** — La musique est un art. L'art a des histoires. → *Dig te raconte l'histoire derrière le titre.*
2. **Daily Dig** — Chaque jour, une histoire de ta musique. *(démo en direct)*
3. **Dig** — Creuse le titre que tu écoutes. *(démo en direct)*
4. **Histoires** — Fais défiler ses histoires. *(démo en direct)*
5. **Sources** — Chaque histoire montre sa source. *(démo en direct)*
6. **Plus loin** — Va plus loin. Parle à ton guide. *(démo en direct)*
7. **Ton parcours** — Retrouve le parcours de ton dig. *(démo en direct)*
8. **Partage** — Partage-le avec un ami. *(démo en direct)*
9. **Ton guide** — Un guide façonné par ton Flow et tes goûts. *(démo en direct)*
10. **Le sens** — La musique porte ce qu'une société traverse. → *Dig relie le titre à son époque.*
11. **Partenaires** — Dig est ouvert au monde de la musique. → *Artistes et labels ajoutent leurs histoires.* → *Les médias musicaux apportent des sources vérifiées.* (vision, pas construit)
12. **Questions** — À vous de creuser. → *Des questions ?*
