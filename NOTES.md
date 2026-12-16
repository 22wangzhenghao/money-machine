# Project notes

- The AI key comes from the server-only `getKey()` helper in `minddo-key.mjs`.
- `getKey()` requests a temporary key from MindDo, caches it until `expiresAt`, and refreshes it after expiry or an invalid-key response.
- Keep credentials in `.env`. The page never receives the MindDo token or OpenAI key.
- Accessible OpenAI model with “luna”: `gpt-5.6-luna`.
- The tracker supports an editable monthly budget, per-category limits and warnings, separate income entries, month-by-month comparisons, estimate-labeled AI saving tips, JSON export, and a session-only delete-all control.
