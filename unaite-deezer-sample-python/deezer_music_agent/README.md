# Deezer Music Agent configuration

These files define an application-level configuration for a conversational music agent.

## Files
- AGENTS_config.json: default runtime settings and file references.
- AGENTS_personas.json: interviewer, professor, DJ and journalist personas.
- AGENTS_behaviour.json: conversation style, question policy and accuracy rules.
- AGENTS_recommendation.json: recommendation logic and playback action contract.
- AGENTS_music_context.json: how to use the listener profile and liked songs.

## Important integration notes
1. These are your application's JSON configuration files, not a built-in Gradium agent schema.
2. Gradium provides voice services. Your LLM application should load these files and assemble the system prompt.
3. Replace `REPLACE_WITH_GRADIUM_VOICE_ID` with a real voice ID from your Gradium account.
4. Keep API keys in environment variables or a secrets manager, never in these JSON files.
5. Your backend must implement Deezer catalog search and playback. The `play_track` object is an application-level contract, not a Gradium-native tool.
6. The music-context file expects a `songs` array as an example. Adapt your loader to your existing `liked_songs.json` structure.
7. Validate Deezer track IDs before playback and avoid claiming playback succeeded until the backend confirms it.
