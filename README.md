<p align="center"><a href="https://aclclouds.com/en/bots"><img src="https://raw.githubusercontent.com/ACL-Cloud/.github/main/profile/assets/aclclouds-logo.png" alt="ACLClouds" width="96" height="96"></a></p>

**English** · [Français](https://github.com/ACL-Cloud/bot-ticket-discord) · [Español](https://github.com/ACL-Cloud/bot-de-tickets-discord) · [Deutsch](https://github.com/ACL-Cloud/discord-ticket-bot-deutsch) · [Português](https://github.com/ACL-Cloud/bot-ticket-discord-portugues)

# Discord Ticket Bot

A free, open-source **Discord ticket bot** you host yourself. Members open a private ticket from a panel with buttons or a select menu, fill in a short form if you want one, and talk to your staff in a private channel or a private thread. Staff claim, close and reopen tickets; every closed ticket produces an **HTML transcript**, a log entry and an optional 1 to 5 star rating. Written in plain JavaScript with discord.js v14, two dependencies, JSON storage, no database to install.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](https://nodejs.org/)
[![discord.js v14](https://img.shields.io/badge/discord.js-v14-5865F2.svg)](https://discord.js.org/)

[![Host on ACLClouds](https://img.shields.io/badge/Host%20it%20on-ACLClouds-1f5fbf?style=for-the-badge)](https://aclclouds.com/en/bots)

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Quick start (5 minutes)](#quick-start-5-minutes)
- [Create the Discord application](#create-the-discord-application)
- [Host it on ACLClouds](#host-it-on-aclclouds)
- [Run it on your computer, a VPS or Docker](#run-it-on-your-computer-a-vps-or-docker)
- [Set up the tickets in Discord](#set-up-the-tickets-in-discord)
- [Commands](#commands)
- [Settings reference](#settings-reference)
- [Environment variables](#environment-variables)
- [Data and backups](#data-and-backups)
- [FAQ](#faq)
- [Contributing](#contributing)
- [Related](#related)
- [License](#license)

## Features

| Feature | Details |
| --- | --- |
| Ticket panels | Post a panel with `/panel`: one button, one button per category (up to 25), or a select menu. Panels keep working after a restart. |
| Categories | Up to 25 categories, each with its emoji, description, staff role, Discord category, ticket type and welcome message. |
| Forms | Up to 5 questions per category, asked in a Discord form (modal) before the ticket opens. Answers appear in the ticket, the logs and the transcript. |
| Channels or threads | A ticket is a private text channel (default) or a private thread, per server or per category. |
| Claim | A staff member claims a ticket with a button or `/ticket claim`; others see who handles it. |
| Close, reopen, delete | Close with a button (optional reason) or a command. Closed tickets are locked, and can be reopened or deleted. You can also delete the channel at closing. |
| HTML transcripts | A single HTML file per ticket, readable in any browser, light and dark: messages, images, files, embeds, form answers. Sent to the transcript channel and, if you want, to the member by DM. |
| Staff notes | `/ticket note` adds a private note, kept in the logs and in the staff copy of the transcript only. |
| Ratings | After closing, the member gets a DM with 1 to 5 star buttons. `/stats` shows the average. |
| Auto-close | Close tickets left without a message for N hours. A warning comes first, with a "Keep it open" button. |
| Logs | Opened, claimed, released, member added or removed, note, closed (with transcript), reopened, deleted, rated. |
| Statistics | `/stats`: open and closed tickets, last 7 days, average time to close, average rating, most active staff, top categories. |
| 5 languages | English, French, Spanish, German, Portuguese. Each server picks its language; command descriptions follow the Discord client language. |
| Light | Two dependencies (`discord.js`, `dotenv`), tight caches, messages are never cached. Settings and tickets are JSON files written atomically. |

## How it works

1. An admin runs `/setup` (staff role, log channel), adds categories with `/category add` and posts a panel with `/panel`.
2. A member presses a button on the panel (or picks a topic in the menu). If the category has questions, a form opens.
3. The bot creates `ticket-0001`, visible only to the member, the staff roles and the bot, and posts a welcome message with **Close** and **Claim** buttons.
4. A staff member claims the ticket and answers. Others can be added with `/ticket add`.
5. Someone presses **Close**. The bot saves the HTML transcript in the transcript channel, sends the member a DM (transcript + rating buttons), then locks the channel. **Reopen**, **Transcript** and **Delete** buttons stay available to the staff.

## Quick start (5 minutes)

```bash
git clone https://github.com/ACL-Cloud/discord-ticket-bot.git
cd discord-ticket-bot
npm ci
cp .env.example .env      # then paste your bot token in DISCORD_TOKEN
npm run dry-run           # checks the setup without connecting
npm start
```

The console prints an invite link with the right permissions. Open it, add the bot to your server, then run `/setup` in Discord.

Requirements: Node.js 20 or newer (22 recommended) and a Discord application (next section).

## Create the Discord application

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application**. Give it a name (for example "Tickets").
2. Open the **Bot** tab:
   - click **Reset Token**, then copy the token. This is your `DISCORD_TOKEN`. Keep it secret: anyone with it controls your bot;
   - under **Privileged Gateway Intents**, turn on **Message Content Intent** and save. The bot needs it to write the message text in transcripts. Without it, Discord refuses the connection and the console tells you so.
3. Invite the bot: start it once and open the invite link printed in the console. It asks for exactly the permissions below. You can also build the link yourself in **OAuth2 > URL Generator** with the scopes `bot` and `applications.commands`.

| Permission | Why |
| --- | --- |
| View Channels, Send Messages, Embed Links, Attach Files, Read Message History | Panels, ticket messages, transcripts |
| Manage Channels | Create, lock, rename and delete ticket channels |
| Manage Roles | Set the permissions of each ticket channel |
| Create Private Threads, Send Messages in Threads, Manage Threads | Thread tickets |
| Mention Everyone | Mention staff roles that are not mentionable |

Put the bot's role above the staff roles in **Server Settings > Roles**.

## Host it on ACLClouds

[ACLClouds](https://aclclouds.com/en/bots) hosts Discord bots, including a free plan. This bot is small enough to run on it.

[![Host on ACLClouds](https://img.shields.io/badge/Host%20it%20on-ACLClouds-1f5fbf?style=for-the-badge)](https://aclclouds.com/en/bots)

| Free bot plan | |
| --- | --- |
| RAM | 315 MB |
| CPU | 0.25 vCPU |
| Storage | 715 MB |
| Upload | .zip up to 100 MB, or a GitHub repository |
| Renewal | free, every 4 days, possible during the last 2 days |
| Node.js | 20, 22 or 24 (22 by default) |

### 1. Create the bot

1. Create an account on [aclclouds.com](https://aclclouds.com/en/bots), or log in.
2. In your client area, open **Discord bots** and click **Create a bot**.
3. Pick the **Free offer**, the **Node.js** technology, enter a service name (for example "Ticket bot") and click **Create for free**. No payment is asked.

The bot page opens on the **Console** tab. You will also use **Files**, **Startup**, **Deployments** and **Settings**.

### 2. Send the code

Choose one way:

- **GitHub (easiest to update):** fork this repository. In the **Settings** tab, enter your fork's URL and the `main` branch, or connect your GitHub account and pick it from the list. You can turn on automatic deployment on every push.
- **.zip upload:** on GitHub, click **Code > Download ZIP**. Make sure the root of the .zip contains `package.json`, `package-lock.json`, `index.js`, `src/` and `locales/` (no `node_modules/`, no `.env`). Drop it in the **Deployments** tab.

### 3. Set the token

In the **Startup** tab:

1. Paste your token in **Discord bot token** and save. It is stored encrypted as `DISCORD_TOKEN`.
2. Leave the start command empty: the panel runs `npm start`.
3. Optional, in **Environment variables**: `DEFAULT_LANGUAGE` (`en`, `fr`, `es`, `de`, `pt`) and `GUILD_ID` (your server ID, so commands appear instantly).

The bot does not need a port.

### 4. Start it

Open **Console** and click **Start**. The first start installs the dependencies (`npm ci`), then you should read:

```text
Starting Discord Ticket Bot: 7 commands (33 with subcommands), default language en.
Logged in as Tickets#1234, on 1 server(s).
Invite link: https://discord.com/oauth2/authorize?client_id=...
```

Open the invite link if the bot is not on your server yet, then go to [Set up the tickets in Discord](#set-up-the-tickets-in-discord).

### 5. Keep it online

- Renew the free bot every 4 days from the **Settings** tab (button **Renew**, available in the last 2 days).
- Before replacing the code with a .zip, download the `data/` folder from the **Files** tab: it holds your settings and tickets.
- Need more room or no renewal? Paid bot plans are listed on the [bot hosting page](https://aclclouds.com/en/bots).

## Run it on your computer, a VPS or Docker

### Node.js

```bash
git clone https://github.com/ACL-Cloud/discord-ticket-bot.git
cd discord-ticket-bot
npm ci --omit=dev
cp .env.example .env
nano .env                 # DISCORD_TOKEN=...
npm start
```

To keep it running on a Linux VPS, use a systemd service:

```ini
# /etc/systemd/system/ticket-bot.service
[Unit]
Description=Discord ticket bot
After=network-online.target

[Service]
WorkingDirectory=/opt/discord-ticket-bot
ExecStart=/usr/bin/node index.js
Restart=always
User=ticketbot
EnvironmentFile=/opt/discord-ticket-bot/.env

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now ticket-bot
journalctl -u ticket-bot -f
```

### Docker

```bash
cp .env.example .env      # fill DISCORD_TOKEN
docker compose up -d --build
docker compose logs -f
```

Tickets and settings are kept in the `ticket-bot-data` Docker volume. To back them up: `docker compose cp ticket-bot:/app/data ./data-backup`.

The `data/` folder is mounted as a volume, so tickets survive updates. Without compose:

```bash
docker build -t ticket-bot .
docker run -d --name ticket-bot --env-file .env -v "$PWD/data:/app/data" --restart unless-stopped ticket-bot
```

## Set up the tickets in Discord

### 1. Basic setup

```text
/setup staff_role:@Support log_channel:#ticket-logs
```

Optional: `category:` (the Discord category where ticket channels go) and `mode:` (private channels or private threads).

### 2. Categories (optional)

Without a category, the panel shows a single "Open a ticket" button. With categories, members choose a topic:

```text
/category add name:Technical support emoji:🛠️ description:Bugs and errors questions:Your username | What happened? | Steps to reproduce
/category add name:Billing emoji:💳 staff_role:@Billing
/category add name:Partnership emoji:🤝 mode:Private thread welcome:Hello! Tell us about your project.
```

- `questions`: up to 5 questions separated by `|`, shown in a form before the ticket opens (45 characters max each, a Discord limit).
- `staff_role`: only this role (and server managers) sees these tickets. Without it, the server staff roles are used.
- `parent`, `mode`: override the server settings for this category.
- Running `/category add` again with the same name updates the category.

### 3. Post the panel

```text
/panel channel:#support
/panel channel:#support style:Select menu title:Help center description:Choose a topic below.
/panel channel:#billing categories:Billing
```

You can post several panels, each with its own categories.

### 4. Recommended extras

```text
/config transcripts channel:#transcripts   # transcripts in their own channel
/config auto-close hours:48                 # close silent tickets after 48 h
/config max-open value:2                    # two open tickets per member
/config close-action value:Delete the channel
/config name-format value:{category}-{number}
```

## Commands

`<option>` is required, `[option]` is optional. Commands marked "Manage Server" are hidden from other members by default; you can change this in **Server Settings > Integrations**.

| Command | What it does | Who |
| --- | --- | --- |
| `/help` | List the commands | Everyone |
| `/setup <staff_role> <log_channel> [category] [mode]` | Basic setup in one command | Manage Server |
| `/config show` | Show every setting | Manage Server |
| `/config language <value>` | Bot language on this server | Manage Server |
| `/config staff-add <role>` / `staff-remove <role>` | Staff roles (up to 10) | Manage Server |
| `/config logs [channel]` | Log channel (empty to turn off) | Manage Server |
| `/config transcripts [channel]` | Transcript channel (empty = log channel) | Manage Server |
| `/config parent [category]` | Discord category for ticket channels | Manage Server |
| `/config mode <value>` | Private channel or private thread | Manage Server |
| `/config max-open <value>` | Open tickets per member (1 to 10) | Manage Server |
| `/config auto-close <hours>` | Auto-close after N hours of silence (0 = off) | Manage Server |
| `/config feedback <enabled>` | Ask for a rating after closing | Manage Server |
| `/config dm-transcript <enabled>` | Send the transcript by DM | Manage Server |
| `/config ping-staff <enabled>` | Mention staff in new tickets | Manage Server |
| `/config close-action <value>` | Keep (locked) or delete the channel | Manage Server |
| `/config name-format <value>` | Channel name with `{number}`, `{user}`, `{category}` | Manage Server |
| `/category add <name> [...]` | Create or update a category | Manage Server |
| `/category remove <name>` | Remove a category | Manage Server |
| `/category list` | List the categories | Manage Server |
| `/panel [channel] [style] [title] [description] [categories]` | Post a ticket panel | Manage Server |
| `/ticket open [category]` | Open a ticket without a panel | Everyone |
| `/ticket close [reason]` | Close the ticket | Staff, ticket owner |
| `/ticket claim` / `unclaim` | Take or release the ticket | Staff |
| `/ticket reopen` | Reopen a closed ticket | Staff |
| `/ticket add <user>` / `remove <user>` | Give or remove access | Staff |
| `/ticket rename <name>` | Rename the channel | Staff |
| `/ticket note <text>` | Private staff note | Staff |
| `/ticket transcript` | Get the HTML transcript now | Staff |
| `/ticket delete` | Delete the ticket (transcript kept in logs) | Staff |
| `/stats` | Ticket statistics | Staff |

"Staff" means: a member with a staff role of the server or of the ticket's category, or with the Manage Server permission.

## Settings reference

| Setting | Default | Command |
| --- | --- | --- |
| Language | `DEFAULT_LANGUAGE` | `/config language` |
| Staff roles | none (server managers only) | `/setup`, `/config staff-add` |
| Log channel | none | `/setup`, `/config logs` |
| Transcript channel | log channel | `/config transcripts` |
| Discord category | none | `/setup`, `/config parent` |
| Ticket type | private channel | `/setup`, `/config mode` |
| Open tickets per member | 1 | `/config max-open` |
| Auto-close | off | `/config auto-close` |
| Rating after closing | on | `/config feedback` |
| Transcript by DM | on | `/config dm-transcript` |
| Ping staff | on | `/config ping-staff` |
| When closed | keep the channel, locked | `/config close-action` |
| Channel name | `ticket-{number}` | `/config name-format` |

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `DISCORD_TOKEN` | (required) | Bot token |
| `GUILD_ID` | empty | Register commands on one server only (instant). Empty = every server |
| `DEFAULT_LANGUAGE` | `en` | `en`, `fr`, `es`, `de` or `pt` |
| `DATA_DIR` | `./data` | Where JSON files are saved |
| `AUTO_CLOSE_CHECK_MINUTES` | `10` | How often inactive tickets are checked |
| `TRANSCRIPT_MAX_MESSAGES` | `3000` | Messages saved per transcript |
| `KEEP_CLOSED_TICKETS` | `5000` | Closed tickets kept per server for `/stats` |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| `DRY_RUN` | empty | `1` checks the setup and exits without connecting |

## Data and backups

Everything is in `data/guild-<server id>.json`: settings, categories, the ticket counter and the ticket records (owner, staff, dates, form answers, notes, rating). Writes are atomic (temporary file then rename), so a crash cannot leave a half-written file. To back up, copy the `data/` folder. To move the bot to another host, copy `data/` along with the code.

Transcripts are not stored by the bot: they are sent as HTML files to Discord (transcript channel and DM).

## FAQ

### How do I make a ticket bot on Discord for free?

Create a Discord application, put this bot's code on a host and paste the token (see [Quick start](#quick-start-5-minutes)). The code is free (MIT) and the [ACLClouds free bot plan](https://aclclouds.com/en/bots) runs it at no cost.

### The slash commands do not appear

Global commands can take a few minutes the first time. Set `GUILD_ID` to your server ID and restart: they appear at once. Also check that the bot was invited with the `applications.commands` scope (the link printed in the console includes it).

### "Used disallowed intents" at startup

Turn on **Message Content Intent** in the Developer Portal (your application > Bot) and restart.

### Tickets fail with "the bot is missing a permission"

Give the bot's role Manage Channels and Manage Roles, and move it above the staff roles. If you set a Discord category with `/config parent`, the bot also needs access to that category.

### Private channel or private thread?

Channels are the classic choice: easy to find and clean permissions. Threads keep the channel list short: tickets live under the panel channel. In thread mode, the staff roles are mentioned in each new ticket, which is how Discord adds them to the private thread; members with Manage Threads see every private thread.

### Images in old transcripts no longer load

Discord attachment links expire after a while. The text of the transcript stays readable; download important files while the ticket is open.

### Can I change the texts?

Yes. Each language is a JSON file in `locales/`. Edit the text after the key you want (keep the `{placeholders}`) and restart. `npm run dry-run` checks that every language still has every key.

### How much RAM does it use?

Little: the bot caches no message and keeps only small caches of members and users. It runs on 315 MB free hosting with a wide margin. `docker-compose.yml` sets a 256 MB limit as a safety net.

### Does it work on several servers?

Yes. One instance can serve many servers; each has its own settings, language, categories and counter.

### Where is the web dashboard?

There is none on purpose: everything is configured with slash commands, which keeps the bot small and avoids opening a port. If you want a dashboard and many more modules (moderation, antiraid, music...), see [ACLClouds Bot](https://github.com/ACL-Cloud/free-multipurpose-discord-bot).

## Contributing

Issues and pull requests are welcome. Run the tests before opening a pull request:

```bash
npm ci
npm test
npm run dry-run
```

The code is plain CommonJS JavaScript without a build step:

```text
index.js                 entry point
src/bot.js               Discord client, events, command registration
src/commands.js          slash command definitions
src/handlers/            slash commands, buttons, menus and forms
src/tickets/             ticket logic, transcripts, logs, auto-close, stats
locales/                 translations (en, fr, es, de, pt)
test/                    node:test tests
```

## Related

- [minecraft-discord-bot](https://github.com/ACL-Cloud/minecraft-discord-bot): live Minecraft server status, player list and chat bridge in Discord
- [discord-ai-chatbot](https://github.com/ACL-Cloud/discord-ai-chatbot): an AI chatbot for your Discord server with OpenAI, Anthropic, Gemini or a local Ollama model
- [discord-giveaway-bot](https://github.com/ACL-Cloud/discord-giveaway-bot): giveaways with button entries, role and account-age requirements, bonus entries and fair draws
- [discord-verification-bot](https://github.com/ACL-Cloud/discord-verification-bot): image captcha verification, welcome messages, kick of unverified members and raid mode on join floods

## License

[MIT](LICENSE). Made by [ACLClouds](https://aclclouds.com/en/bots), host for Discord bots, game servers and VPS.
