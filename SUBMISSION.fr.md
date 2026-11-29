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
