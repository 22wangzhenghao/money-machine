# Money Machine Now

Open `index.html` in a browser to run the standalone static website.

- `index.html` is the standalone build.
- `source/retirement-cashflow-machine.html` is the editable visualization source.
- `savepoints/` contains the project savepoints.

The static page works without a server, but the AI helper needs the secure Node server. Node 18 or newer is recommended because it includes `fetch`.

From the folder containing `server.mjs`, start the server with:

```sh
node server.mjs
```

Open the URL printed in the terminal. With the default settings and no local certificate, open [http://localhost:8787/](http://localhost:8787/). The server uses HTTPS when `.certs/localhost.pfx` is present. Set `HTTPS_REQUIRED=1` to require HTTPS on localhost as well.

To enable Live AI, copy `.env.example` to `.env` beside `server.mjs`, fill in the `KEYGEN_URL` and `KEYGEN_TOKEN` issued by MindDo, then restart the server. The server uses the token to request a temporary OpenAI key. Both credentials stay on the server. The helper sends your question and current simulator settings to the AI service, so avoid entering private financial or account information.

Live AI defaults to `gpt-5.6-luna`. If your existing `.env` specifies a different model, update `OPENAI_MODEL` to a model available to your MindDo-issued key.

## Deploying to Vercel

Use the repository root for the Vercel project. The build publishes the standalone page and runs Live AI through the `/api/ai-helper` function.

Set `KEYGEN_URL` and `KEYGEN_TOKEN` in the Vercel project’s Production environment variables, then redeploy. Set `OPENAI_MODEL` there only if your MindDo-issued key needs a different model.
