# Money Machine Now

Open index.html directly in a browser to run the latest standalone version.

Older editable source and savepoints are stored in archive/ so the project root stays clean.

For live AI helper answers, use Node 18 or newer and start the included secure server from this folder:

```powershell
node server.mjs
```

Then open http://localhost:8787/. Opening index.html directly still works as a static site, but the live AI endpoint will not be available. The server obtains the temporary AI key through `getKey()`; never put the MindDo token or AI key in index.html or share them in the project ZIP.
