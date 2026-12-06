# Connect Nano to n8n (AI answers)

Nano already works without this step: it has built-in answers and finds sessions from the site's data.
This step makes it smarter. Questions it doesn't know are sent to Claude (AI) through n8n.

## What you need
1. An n8n account. n8n Cloud (n8n.io) is easiest. n8n on your laptop only works while your laptop is on, and GitHub Pages can't reach `localhost`.
2. A Claude API key from https://console.anthropic.com (Settings → API keys). It costs a small amount per message.
   **Never put the key in the website files.** It goes only in n8n.

## Steps
1. In n8n click **Create workflow → ⋯ (top right) → Import from file**, then choose `docs/n8n/nano-workflow.json`.
2. Open the **Ask Claude** node. Under *Credential for Header Auth* choose **Create new**:
   - Name: `x-api-key`
   - Value: your Claude API key
   - Save.
3. Open the **Nano webhook** node and copy the **Production URL**. It looks like
   `https://YOUR-NAME.app.n8n.cloud/webhook/nano`.
4. Click **Publish** (or switch **Active** on) at the top of the workflow.
5. In VS Code open `docs/js/nano.js`. At the top, paste the URL:
   ```js
   webhookUrl: 'https://YOUR-NAME.app.n8n.cloud/webhook/nano',
   ```
6. Save, commit and push. The chat footer now says "AI answers via n8n".

## Good to know
- The webhook only accepts requests from `https://reemb46.github.io` and VS Code Live Server (`localhost:5500` / `127.0.0.1:5500`).
  If you open the site from somewhere else, add that address in the **Nano webhook** node → *Options → Allowed Origins*.
- Questions about sessions, tutors and "my bookings" are always answered from the site's live data, so they show cards you can tap.
  All other questions go to the AI.
- If n8n is off or slow (15 seconds), Nano uses its built-in answer instead, so the demo never breaks.
- The workflow uses the model `claude-opus-5-5` with a short, fast answer setting. To make it cheaper, change the model in the
  **Build prompt** node to `claude-haiku-5-5`. If Claude refuses a question, it automatically tries a backup model.
- Voice (🎤 talking and 🔊 reading answers) works in **Chrome** and **Edge**. The browser asks for microphone permission the first time.

## How the workflow works
`Nano webhook` (gets the question, role, page and live sessions) → `Build prompt` (adds a full guide to the website and the rules)
→ `Ask Claude` (Claude Messages API) → `Get reply text` → `Send reply to Nano` (`{ "reply": "..." }`).
