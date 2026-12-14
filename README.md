# RPGameMenu

**Your [Orca](https://orca.dev/) bots and workers, shown as a role-playing game party.** Each bot gets a class, HP, MP and a level. When one of them is waiting for your decision, a mark appears on its character, and you answer from the game menu.

**Two views that stay in step.** RPGameMenu shows up in two places: the **big screen**, a tab in Orca's main area (`party.rpgparty`), and the **side panel** in Orca's right sidebar. Click a menu item or an ally in the side panel and the big screen opens that page. The ally you picked, an answer you sent and the color theme show in both. Open the side panel with **RPG** in the status bar (pick the RPGameMenu tab if the sidebar shows another one), and the big screen with the command **RPGameMenu: Open big screen**. The first time you use the plugin, the big screen opens once by itself.

[日本語の README](README.ja.md)

![Left: the big screen's Party page with RPG character cards (class, level, HP, MP), the menu and the ally list. Right: the side panel's party map and Barracks.](docs/images/party.webp)

```text
orca plugin install kamiyusense/rpgame-menu
```

Orca lists what the plugin asks for before it installs anything. Read the list, approve it if you agree, then click **RPG** in Orca's status bar. Details are under [Install](#install).

> RPGameMenu is an unofficial, community-made plugin. It is not made, endorsed or supported by the makers of Orca. It comes with no warranty.

**Why you might like it**

- One look tells you who is working, who is resting and who is waiting for you.
- Usage limits become HP, and the room left in a conversation becomes MP, so "running low" is easy to see.
- Answering a bot is picking a line in a menu window, like choosing a command in a game.
- Pixel-art characters in 34 classes, 5 color themes and 9 languages.

**Status of version 0.1.6:** used day to day on Windows. **Not yet tested on a real Mac, a real Linux PC or a real iPhone.**

## Screenshots

**Answer a question from the game menu**

![Left: the big screen's Decisions page, where you pick a choice or write a reply. Right: the side panel's party map and Barracks. Sea theme.](docs/images/decide.webp)

**Follow each bot's tasks**

![Left: the big screen's Quests board for one bot: 2-3 tasks per column (Building, Testing, Review, Ready). Right: the side panel in Formation view. Paper theme.](docs/images/quest.webp)

**Side panel and the optional phone view**

![Left: the side panel. Middle: the optional phone view showing the party. Right: the QR code for the phone view from Config, with a sample address.](docs/images/shelf-phone.webp)

## What it does

- **Side panel** – your party and the number of questions waiting for you. With up to 9 bots it shows a formation; with 10 or more it switches to a map (you can lock it to either view in Config).
- **Big screen** – seven pages: Party, Status, Quests, Guild, Decisions, Log and Config.
- **Decisions** – read a bot's question and answer by picking a choice or writing a message.
- **Status** – each bot has a class, HP, MP and a level:
  - **HP** is how much of your AI account's usage limit is left.
  - **MP** is how much room is left in the bot's current conversation.
  - **LV** is the number of finished Items.
  - A `?` means the value could not be read.
- **Phone view** (off by default) – open the same information on your own phone through Tailscale.
- 34 character classes, 5 color themes and 9 languages: English, Japanese, Simplified and Traditional Chinese, Korean, German, Spanish, French and Portuguese.

RPGameMenu does not merge, delete or change your bots' instructions. It sends a bot a message only when you answer a question.

## Requirements

- Orca 1.4.290 or later.
- Windows, Mac or Linux. Day-to-day use has been on Windows. **Not yet tested on a real Mac or Linux PC.**
- For the phone view: [Tailscale](https://tailscale.com/) on both the computer and the phone. On iPhone, iOS 15.4 or later (16.4 or later recommended). **Not yet tested on a real iPhone.**

## Install

```text
orca plugin install kamiyusense/rpgame-menu
```

The plugin ID is `kamiyusense.rpgame-menu`. RPGameMenu runs code with your computer account's permissions, so Orca does not install it right away. It first lists what the plugin asks for and prints the command that approves it. Read the list, then run that command if you agree.

| Permission | Used for |
| --- | --- |
| `settings:own`, `storage:own` | Its own settings, the last view of your party (see [Where data is kept](#where-data-is-kept)), and the phone view's key and sessions |
| `workspace:read` | Finding the folder that holds the big screen, and noticing when your workspaces change |
| `workspace:write` | Adding and opening the folder that holds the big screen, hiding that folder from Orca's list (the approval screen mentions renaming workspaces and hiding projects), opening chats and terminal tabs, and showing the side panel |
| `appearance:write` | Matching Orca's colors to your theme, only if you turn on "Recolor Orca's frame too" |

To update, run `orca plugin update kamiyusense.rpgame-menu`. To remove it, run `orca plugin uninstall kamiyusense.rpgame-menu`; the files under [Where data is kept](#where-data-is-kept) may stay behind, and you can delete them yourself.

## Use

1. Click **RPG** in Orca's status bar. The side panel opens. If it shows another tab, click the RPGameMenu tab once; Orca remembers it. If the panel closes instead, it was already open: click **RPG** again.
2. Click a party member or use the panel's menu to open the big screen.
3. When a bot needs you, open **Decisions**. Choose an answer, or write one.

By default the answer goes to the chat of the bot that owns the Item. You can choose another bot as the recipient. Just before sending, RPGameMenu checks that the question is still open, and it does not send the same answer twice. If it cannot check its record of sent answers, it sends nothing.

**Talk** opens that bot's normal chat in Orca.

## View on your phone

> **⚠️ Before you use the phone view**
>
> This feature is off at first. Whether to use it is your decision, and you use it **at your own risk**. See [Safety and privacy](#safety-and-privacy) for details.
>
> - **Do not tap buttons in ads.** Ads may appear, for example after a "security check" screen in a QR code app. Be careful not to tap "Open", "Download", "Install", "Continue" or similar buttons in an ad by mistake. RPGameMenu shows no ads. Before you open the link, check that the address matches the one on your computer.
> - **The QR code and URL are your key.** Do not show them to anyone or include them in photos, screen shares or streams. Anyone who gets them may be able to see your bots' information, send replies as you and change your settings.
> - **Use it only on a Tailscale network that is yours alone.** Do not use it on a network shared with a company or other people, or with Funnel, which opens it to the whole internet.
> - **If you lose your phone or the key may have leaked,** press **New key** on the computer right away.
> - A reply sent from your phone can make a bot start real work. Check it before you send it.
> - We cannot help with faults, ads, charges or wrong settings in Tailscale or any other company's service or app.
> - It has not been tested on a real iPhone and may not work on every phone.
>
> **The author is not liable for any damage from using this feature, including leaked information, mistaken actions, harm from ads or fake buttons, lost data, or charges.**

### First time

1. **On the computer**, install Tailscale and sign in.
2. **On the phone**, install Tailscale, sign in with the same account, and make sure it is connected.
3. **On the computer**, open a terminal and run this once. If Tailscale shows a link for turning on HTTPS, open it, turn HTTPS on and run the command again.

   **Already using `tailscale serve` for something else?** Skip this step: this command could replace what you have. Go to step 4, press **Connect phone**, and run the command it shows, which picks a free port.

   | Computer | Command |
   | --- | --- |
   | Windows, Linux, or Mac with Homebrew Tailscale | `tailscale serve --bg 19865` |
   | Mac with the App Store or standalone Tailscale | `/Applications/Tailscale.app/Contents/MacOS/Tailscale serve --bg 19865` |

   On Linux, if you are told you lack permission, run `sudo tailscale set --operator=$USER` once and try again.
4. On the big screen, open **Config → Phone view → Connect phone**, read the note, and show the QR code.
5. Scan it with the phone's built-in camera and open the link, after checking that the address matches the one on the computer.

### Put it on your home screen

- **Android:** in Chrome, open the menu and choose "Add to Home screen".
- **iPhone:** in Safari, open the Share menu and choose "Add to Home Screen". The first time you open the new icon it asks you to reconnect, because iOS keeps Safari and home-screen apps apart. On the computer, open **Config → Phone view → Advanced → Pairing code** and enter the 8 digits on the phone within 90 seconds.

### Use it from your phone

Once the phone is connected, you can do from it, right away, what you do on the computer, as far as a phone can. There is nothing to turn on.

- Answer **Decisions**: pick an answer or type one, choose the answer destination, send it, go to the next, and turn **Skip confirm** on or off.
- Change **Config** (under **More**): color, font, language, your name for the map, classes, MP limit, side panel and map options, and the other items. They are saved in the same place as on the computer, so both show the same settings.
- On the map, change the map layout, show only bots waiting for you (**❗ only**) and swap positions (**⇄ Swap**).

Some things stay on the computer:

- Opening a bot's chat and opening a worker's terminal tab. These open Orca windows on the computer, so the phone cannot do them.
- The **Phone view** settings (access key, QR code, pairing code, turning the phone view off, New key). The phone never shows the access key, the QR code or a pairing code.

You can answer a bot's question about merging from the phone too, like any other question. RPGameMenu never merges anything itself, from the computer or the phone: it only sends your answer to the bot.

### Stop

Press **Stop** in Config. To close the Tailscale side as well, run `tailscale serve --https=443 off`, with your own port number if you used another one (on a Mac with the App Store or standalone Tailscale, use `/Applications/Tailscale.app/Contents/MacOS/Tailscale` in place of `tailscale`). This closes everything on that port, so check `tailscale serve status` first if you use Tailscale serve for other things.

## Settings

These are in Orca's plugin settings. Everything else is in the big screen's **Config** page.

The language is the one you choose in **Config**. Until you choose, it follows Orca's language, and then your computer's.

| Setting | What it does | Default |
| --- | --- | --- |
| `theme` | Color theme | `yozora` (Night) |
| `orcaCli` | Where the `orca` command is, if it is not found automatically | empty |
| `queueBot` | ID or name of the bot that holds your shared queue | empty (all bots' Items are shown together) |

### Where data is kept

Besides Orca's own storage for the plugin, where it also saves what it last saw (bot and worker names, and open questions with their choices) so the screen fills in quickly next time, RPGameMenu makes two folders: `rpg-party-menu` (the record of sent answers) and `rpg-party-menu-screen` (a small file that opens the big screen). They are in:

| OS | Folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%` |
| Mac | `~/Library/Application Support` |
| Linux | `$XDG_DATA_HOME`, or `~/.local/share` |

## Safety and privacy

**What leaves your computer**

- RPGameMenu has no telemetry and contacts no website or server of its own.
- When you answer a question, the answer is handed to Orca for the bot you chose. From there it is treated like any other message to that bot, including being read by the AI service the bot uses.
- If you turn on the phone view, what it shows travels to your phone through your Tailscale network.

**What it reads on your computer**

- Your bots, Items, workers and usage limits, through the `orca` command.
- A bot's chat, when you open its Log page.
- The latest 40 messages between bots, in full, to show who is talking to whom.
- The AI account list in Orca, for usage limits. It also contains details such as email addresses; RPGameMenu picks out the limits and keeps none of the rest.
- When you connect a phone, `tailscale status` and `tailscale serve status`.
- The number of tokens used in each chat, from Orca's local session database. The database is opened read-only, and the text of your chats is not read from it.
- Your bots' avatar pictures.

**Phone view**

- It is **off until you turn it on**, and it listens only on `127.0.0.1` (port `19865`), so other devices cannot reach it directly. Other apps and users on the same computer can reach that port, but see nothing without the key. RPGameMenu never changes your Tailscale settings; you run `tailscale serve` yourself.
- **Use it only on a Tailscale network that is yours alone.** Do not use Tailscale Funnel, which opens it to the whole internet. As a safety net, RPGameMenu hides the QR code when it finds Funnel in use, and refuses ordinary Funnel traffic, but it may not catch every setup.
- **The QR code and URL contain your access key.** Anyone who has them and can reach the address can get in. Do not show them in photos, screen shares or streams. They are hidden after one minute, but **the key in them keeps working until you press New key**, so a photographed QR code stays usable.
- Scan with the phone's built-in camera. Third-party QR apps and search results may show ads or lead you to the wrong page.
- If a key may have leaked, press **New key** in Config → Phone view → Advanced. Old QR codes, URLs and paired phones stop working.
- How long a phone stays signed in depends on how it connected:
  - **With a pairing code:** until 30 days without use, or 90 days in any case. Up to 20 phones.
  - **With the QR code or URL:** until 30 days without use. While it is used, it stays signed in, with no limit on days or phones. If you lose such a phone, press **New key**.
- The key is stored on your computer in Orca's plugin storage, which is not encrypted. On Mac and Linux, RPGameMenu limits that folder to your own account.

## Troubleshooting

**"Can't read Orca" or the party is empty.** Find the command with `which orca` (Mac), `which orca-ide` (Linux) or `where.exe orca` (Windows) and put the path in the `orcaCli` setting. On Mac you can also enter the location of `Orca.app`. On Linux, `/usr/bin/orca` may be GNOME's screen reader, not this Orca.

**The phone cannot connect.** Check that Tailscale is connected on both devices, that the computer is awake, and that the command in step 3 was run. Then press **Connect phone** again (**Search again** while the phone view is running) and follow the message.

**"Port 19865 is used by another app."** Close the other app. The phone view comes back by itself, usually within a minute.

**The phone says "Please reconnect".** Get a new pairing code on the computer (Config → Phone view → Advanced → Pairing code).

**MP shows `?`.** RPGameMenu could not read the chat's token count. Other features still work.

**The right panel switches to another tab.** Click the RPGameMenu tab once. Orca remembers the last tab you used.

## Reporting a problem

Open an issue on this repository's Issues page. Say which OS and Orca version you use and what you saw. Reports from a real Mac, Linux PC or iPhone are especially useful, because those have not been tested yet.

**Never paste a QR code, a phone-view URL, a pairing code or the text of your chats into an issue.** If you posted a QR code or URL by mistake, press **New key** right away.

## Artwork and credits

- The pixel-art characters, worker robots and cards were made with ChatGPT and Grok, then cut out and reduced.
- The phone home-screen icons are original characters made by kamiyusense.
- The Orchestrator class (pixel art and card) is an original character made by kamiyusense.
- Parts of the code were rewritten with [Regia](licenses/regia-LICENSE.txt) by cryptosecco (MIT) as the model. The QR code drawing is a reduced port of the [QR Code generator library](licenses/qrcodegen-LICENSE.txt) by Project Nayuki (MIT).

[NOTICE.md](NOTICE.md) lists every borrowed part and the origin of each artwork folder.

## License

MIT. See [LICENSE](LICENSE) for the plugin and [NOTICE.md](NOTICE.md) for borrowed code and artwork. Unless noted otherwise, the artwork is covered by the MIT License too.

**No warranty.** RPGameMenu is provided "as is", without warranty of any kind, and you use it at your own risk. It sends your answers to AI bots that may act on them, so check what you send. The authors are not liable for any damage, including from a leaked key or QR code, an address opened by mistake, or ads and downloads shown by other apps and websites.

"Orca", "Tailscale" and other product names belong to their owners. QR Code is a registered trademark of DENSO WAVE INCORPORATED.
