# Discord sign-in

The optional sign-in uses Discord OAuth2 with the `identify` scope. It creates a
separate game account on first sign-in. Existing password accounts and guest
progress are not automatically linked or transferred.

Create an application in the [Discord Developer Portal](https://discord.com/developers/applications).
Register the exact callback URL under OAuth2 redirects. Set these environment
variables on the game server.

~~~text
DISCORD_CLIENT_ID
DISCORD_CLIENT_SECRET
DISCORD_REDIRECT_URI=https://your-game-server.example/api/auth/discord/callback
DISCORD_GAME_URL=https://traystrees50.github.io/smokerz-sektion-the-underground/
CORS_ORIGINS=https://traystrees50.github.io
~~~

Configure the static client API base with `scripts/set-api.mjs` as described in
the deployment guide. The sign-in button appears only when the server reports
that Discord is configured. Keep the client secret on the server.

The browser game does not request a Discord friends list. Discord documents
friends and relationships through its [Social SDK](https://docs.discord.com/developers/discord-social-sdk/development-guides/creating-a-unified-friends-list).
The game offers manually named decorative crew displays in the menu.

OAuth state and one-time handoff tickets are held in server memory. Use one
server instance for this flow, or replace those stores with a shared expiring
store before scaling horizontally. A server restart cancels in-flight sign-ins.
