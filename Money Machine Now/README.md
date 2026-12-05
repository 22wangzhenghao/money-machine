# Money Machine Now

Open `index.html` in a browser to run the standalone static website.

- `index.html` is the standalone build.
- `source/retirement-cashflow-machine.html` is the editable visualization source.
- `savepoints/` contains the project savepoints.

The static page works without a server, but the AI helper needs the secure Node server. Node 18 or newer is recommended because it includes `fetch`.

Add your MindDo values to `.env` and start the server:

```powershell
node server.mjs
```

Then open `https://localhost:8787/`. The local server uses `.certs/localhost.pfx` for HTTPS and obtains the temporary AI key through `getKey()`; the MindDo token and AI key stay server-side and are never placed in `index.html`. The helper sends the typed question and current simulator settings to the configured AI service, so do not enter private financial or account information.
