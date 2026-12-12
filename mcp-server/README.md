# Connect ChatGPT or Claude to the campaign tool

This folder is a small helper program, an **MCP server**, that lets ChatGPT work in your campaign tool: plan campaigns and Reels, keep the to-do list, look at what's planned and save hashtag sets. You just ask in ChatGPT, for example *"Plan a sunglasses campaign for the first two weeks of April and add a Reel with a script"*, and it shows up in the tool's Planner a few seconds later.

It works with your **ChatGPT Plus** subscription, with no extra costs from OpenAI.

## What you need

- The **shared folder** switched on in the tool (☰ menu → *Share between computers*). The helper works through that folder.
- **Node.js** (free) on the computer that runs the helper: download the *LTS* version from [nodejs.org](https://nodejs.org) and install it with the default options.
- A **tunnel** (free), so ChatGPT can reach the helper on your computer. See step 2.
- That computer has to be **on**, with the helper and the tunnel running, while you use it from ChatGPT.

## Step 1: start the helper

Double-click **`start-windows.bat`** (on a Mac: `start-mac.command`). The first time it:

1. installs what it needs (takes a minute),
2. asks for your shared folder: paste the full path, for example `C:\Users\Ice\OneDrive\Optiek Janssen\Campagnes`,
3. shows an address like `http://localhost:8787/mcp/Xy3k…`.

That last part after `/mcp/` is a **secret code**, made just for you. Anyone who knows the full address can change your planner, so treat it like a password. It's saved in `config.json`; delete that file to get a new code (and then update ChatGPT).

Keep the window open. Closing it stops the helper.

## Step 2: make it reachable for ChatGPT (tunnel)

ChatGPT runs on OpenAI's computers, not on yours, so it can't see `localhost`. A tunnel gives your helper a public `https://` address. Two free options:

**ngrok (recommended: the address stays the same)**
1. Make a free account at [ngrok.com](https://ngrok.com) and install it (follow their "Setup & Installation" page, including the `ngrok config add-authtoken …` step).
2. In the ngrok dashboard under *Domains*, claim your free fixed domain, for example `oj-campagnes.ngrok-free.app`.
3. Open a second window (Command Prompt) and run:
   `ngrok http --url=oj-campagnes.ngrok-free.app 8787`

**Cloudflare quick tunnel (no account, but a new address every time)**
1. Install `cloudflared` ([Cloudflare's download page](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)).
2. Run: `cloudflared tunnel --url http://localhost:8787`
3. It prints an address like `https://random-words.trycloudflare.com`. That changes every restart, so you then have to update it in ChatGPT too.

Your ChatGPT address is the tunnel address plus the `/mcp/<secret>` part from step 1, for example:
`https://oj-campagnes.ngrok-free.app/mcp/Xy3k…`

## Step 3: switch it on in the tool

In the campaign tool, open **☰ menu → AI** and tick **ChatGPT connection (MCP)**. Until then the helper refuses every request, even with the right address. Untick it any time to cut ChatGPT off straight away, on all computers. (This needs the shared folder to be connected.)

## Step 4: add it to ChatGPT

On **chatgpt.com in a browser** (not the phone app):

1. Go to **Settings → Apps → Advanced settings** and switch on **Developer mode** (OpenAI moves this around; in newer versions it's under *Plugins → + → Add custom MCP server* and no switch is needed).
2. Click **Create app** / **Add custom MCP server**.
3. Name: `Optiek Janssen`. Server URL: your full address from step 2. Authentication: **No authentication** (the secret code in the address protects it).
4. Tick *I understand and want to continue* and create it.
5. In a new chat, pick it from the **+** menu (or type **@Optiek Janssen**), and ask away.

ChatGPT asks you to confirm before it changes something. You can allow that per chat.

Plans and features at OpenAI change often: if a menu isn't where this says, search their help pages for "developer mode MCP".

## What ChatGPT can do with it

| Tool | What it does |
|---|---|
| `get_overview` | Today's date, house style (tone, audience, colours, calls to action), hashtag sets, and what's coming up in the next 2 weeks |
| `list_plan` | Campaigns and Reels in the Planner |
| `add_campaign` | Add a campaign (dates, channels, headline, idea, theme) |
| `add_reel` | Plan a Reel with a script (hook, shots, closing line, who) |
| `update_plan_item` / `delete_plan_item` | Change or remove one |
| `list_designs` | The designs you made, with their post date and status (read only) |
| `list_todos` / `add_todo` / `update_todo` | The team to-do list |
| `save_hashtag_set` | Make or change a hashtag set for the Caption panel |

**Designing (new):** ChatGPT and Claude can also work in the Design screen, as long as the campaign tool is **open in the browser on the same computer as the helper** (with the shared folder connected and the ChatGPT switch on). Under ☰ menu → AI you'll then see *● Design tools: connected*.

| Design tool | What it does |
|---|---|
| `list_templates` | The house-style templates (also your own, carousel and Reel ones) |
| `new_design` | Make a new design: post, square, story, carousel, Reel, Google, Facebook or A6–A3 print, with a template, headline, date and theme |
| `open_design` / `add_page` | Open an existing design, or add a page (for example the story version of a post) |
| `apply_template` | Put a different template on the page |
| `get_current_page` | Every element on the page: texts, photos, shapes, with their position and style |
| `set_page_text` / `add_text` / `update_element` / `delete_element` | Change, add, move, resize or recolour things |
| `set_page_info` | Page name, background colour, post date, status, theme |
| `list_photos` / `place_photo` | Photos from the photo inbox (the *Foto's* folder) or already in the design, put into the photo frame |
| `render_page` | A picture of the page, so ChatGPT can **see** what it made and fix it |
| `export_page` | Saves the full-quality PNG in the *Exports* folder inside the shared folder |

You see everything happen live in the tool, and it's saved like your own work (Ctrl+Z works too). ChatGPT can't upload its own photos into the tool; put photos in the *Foto's* folder (for example from your phone) and it can use those.

## Claude Pro on claude.ai (optional)

The same helper works with Claude too. With the helper and the tunnel running (steps 1 to 3), go to claude.ai → **Customize → Connectors → + Add → Add custom connector**, paste the same address (`https://…/mcp/<secret>`), choose **No sign-in**, and click **Add**. Then switch it on in a chat with the **+** menu.

## Claude Desktop (optional)

Claude Desktop can start the helper itself, without a tunnel. In Claude Desktop: *Settings → Developer → Edit config*, and add:

```json
{
  "mcpServers": {
    "optiek-janssen": {
      "command": "node",
      "args": ["C:\\path\\to\\campaign tool\\mcp-server\\server.js", "--stdio", "--folder", "C:\\Users\\Ice\\OneDrive\\Optiek Janssen\\Campagnes"]
    }
  }
}
```

Run `npm install` in this folder once first (or start `start-windows.bat` once).

## How it works behind the scenes

- **MCP** (*Model Context Protocol*) is a standard "plug" for AI assistants. The helper tells ChatGPT: *"I have these tools, this is what each one does, and these are its inputs."* ChatGPT reads those descriptions and decides by itself when a tool helps with your question. Calling a tool is a small web request to the helper with the inputs; the helper does the work and answers with the result as text.
- **No database of its own.** The tool already writes its planner (`planner.json`) and hashtag sets (`captions.json`) into the shared folder. The helper reads and writes those same files. Every item has a *last changed* time; the tool in your browser checks the folder every 20 seconds and takes over anything newer. That's why changes from ChatGPT appear by themselves, and nothing in the browser part had to change for it.
- **Safe writing.** The helper writes to a temporary file first and then renames it over the real one. Renaming is one single step for the computer, so the browser never reads a half-written file. Changes are done one at a time so two quick requests can't overwrite each other.
- **Deleting** works like in the tool: the item is removed and its id goes on a "deleted" list with the time, so the other computers remove it too.
- **The tunnel** is a program on your computer that keeps a connection open *to* ngrok or Cloudflare. When ChatGPT calls the public address, they pass the request back through that connection. So nothing has to be opened in your router or firewall, and the helper itself only listens on your own computer (`127.0.0.1`).
- **Designing goes through the open tool ("the bridge").** The real editor (templates, fonts, photos, drawing) only exists in the browser, so the helper doesn't design by itself. When ChatGPT calls a design tool, the helper puts the job in a queue. The open tool keeps asking the helper *"anything for me?"*; it waits up to 25 seconds for an answer each time, so a job is picked up almost at once without using much. The tool then runs the job with the same functions as the buttons and sends the result back, including a picture of the page when asked. If no tool has asked for a while, ChatGPT gets a clear message that the tool isn't open.
- **How the tool finds the helper.** At startup the helper writes `mcp-bridge.json` (its port and a separate password) into the shared folder. The tool reads that and only talks to `localhost`, the helper on the same computer. On other computers there's no helper, so the tool just checks again later. If the browser asks whether the page may access devices on your local network, choose **Allow**.
- **One list of design tools.** They're described once, in the tool's `js/design-tools.js`. The chat window in the tool uses the same list, and the helper reads that file too. That's why `mcp-server` must stay inside the tool folder.
- **The on/off switch** in the tool writes `ai-settings.json` into the shared folder. The helper reads it before every tool call, so switching off works immediately and doesn't need a restart.
- **The secret in the address** is a random code of 32 characters. A request without exactly that code gets "not found", as if there's nothing there.

## Files

```
server.js            starts the helper (web address or --stdio for Claude Desktop)
bridge.js            passes design jobs to the open tool in the browser
tools.js             the list of tools ChatGPT sees, with their descriptions
store.js             reads and writes planner.json and captions.json in the shared folder
test.js              a quick self-check: npm test
start-windows.bat    double-click to start on Windows
start-mac.command    double-click to start on a Mac
config.json          made on the first start: your folder, port and secret (not shared on GitHub)
```
