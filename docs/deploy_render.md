# Deploying to Render

[`render.yaml`](../render.yaml) describes the whole setup (the site and its Postgres database), so Render can create both from the repo. It's sized at the smallest always-on plans; check [Render's pricing](https://render.com/pricing) for the current cost.

## First deploy

1. **Register a Twitch app** at <https://dev.twitch.tv/console/apps>. For now, set its OAuth Redirect URL to `http://localhost:5000/auth/twitch/callback`. Keep the Client ID and a new Client Secret at hand.
2. **Check the region** in `render.yaml` (`ohio`, in two places). It can't be changed once created.
3. **Create the Blueprint**: in the [Render Dashboard](https://dashboard.render.com), choose New > Blueprint and pick this repo. Enter the Twitch Client ID and Client Secret when asked. The database tables are created before the site starts.
4. **Point Twitch at the site**: copy the site's address from the Dashboard and add `https://<address>/auth/twitch/callback` to the Twitch app's redirect URLs. It has to match exactly.
5. **Try it**: log in, open the capture page, and open one of your layouts.

If you add a custom domain later, add its callback URL to the Twitch app too.

## Updating the site

Deploys are manual (Manual Deploy in the Dashboard), because every live race and room is held in the server's memory and a deploy ends them. Don't deploy during an event. For the same reason the site has to stay at one instance.

`scripts/setup_db.js` runs before every deploy. It creates the tables in an empty database and leaves an existing one alone. When an update adds a dated file to `setup/`, run that file on the database by hand. The database accepts no outside connections, so temporarily allow your own IP address on the database's page in the Dashboard first, then connect with `psql`.

## Other logins

Discord and Google logins work too. A login button only appears once that provider's settings are filled in: add them under the site's Environment page.

| Provider | Settings | Redirect URL |
| --- | --- | --- |
| Discord | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | `https://<address>/auth/discord/callback` |
| Google | `GOOGLE_AUTH_CLIENT_ID`, `GOOGLE_AUTH_CLIENT_SECRET`, `GOOGLE_AUTH_REDIRECT_URL` (the redirect URL itself) | `https://<address>/auth/google/callback` |

## When to use a bigger plan

CPU runs out before memory: each player capturing costs a steady amount, since every frame is relayed to every open layout. If layouts start to stutter or the Dashboard shows CPU near its limit, raise `plan` to `1c-2g`.
