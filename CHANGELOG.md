# Changelog

All notable changes to RPGameMenu are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## 0.1.6

- On the map in the side panel, the top edge of the Barracks box is no longer cut off when the map is scrolled even slightly.
- In Config, the ally in the Class row can now also be picked from a dropdown list (the ◀ ▶ arrows still work, and both stay in step).
- In Config, the two choices for Small art are now named A and B (they were "Trial" and "Portrait"). The pictures and your saved choice stay the same.
- When the side panel is not showing (the right sidebar is closed), the big screen shows a short yellow hint at the top right that opening the right sidebar shows the panel. It goes away as soon as the side panel shows, and it does not flash briefly while the side panel is loading or right after the window is restored.
- In Config, picking a class now shows right away on every screen (Party, Roster, the side panel and the map). Before, it could take up to about 8 seconds. If the choice cannot be saved, the old class comes back with a short message.
- The phone view can answer Decisions (send an answer, go to the next) as soon as it is connected. The "Reply from phone" switch and the view-only mode are gone, and a saved OFF from an earlier version no longer blocks answering. The access key, allowed hosts, pairing and Funnel checks stay as they were.
- Turning Phone view off now also stops an answer that arrives while it is shutting down, and the old "Reply from phone" value is removed from the saved settings (other settings stay the same).
- Config now opens on the phone too (under More), and you can change your settings there; they are saved in the same place as on the computer. The phone never shows the access key, the QR code or a pairing code, and the Phone view settings stay in Config on the computer.
- From the start, the phone can do what the computer does where a phone can: answer Decisions, turn Skip confirm on or off, and change the map layout, ❗ only and positions. Opening a chat or a terminal tab stays on the computer. Every change from the phone passes the same checks as an answer.
- The phone can also change your name for the map and the answer destination, and it can answer a bot's question about merging like any other question. RPGameMenu still never merges anything itself.
- On the phone, the Swap hint no longer mentions dragging, which the phone does not have.
- Choosing Talk → Yes (on the map, in the side panel or on the big screen) now brings that bot's chat to the front again. Before, Orca could switch to the bot's workspace but keep another tab in front, so the chat did not show.

## 0.1.5

- Character pictures no longer go blank when many show at once (for example, the class picker in Config): pictures now load a few at a time and are kept.
- Shorter phone icon names in Config: "Pixel face" and "Pixel full body" (no "facing left").
- The plugin page and the README now say that RPGameMenu shows in both the big screen tab and the side panel, and that the two stay in step.
- The first time you use the plugin, the big screen opens once by itself (it never reopens after you close it; if it could not open, it tries once more at the next start).
- The side panel button and the status bar item use the star icon again (the agent icon looked small and blurry).

## 0.1.4

- Screenshots for the plugin page and the README.
- Bot icons now show on the big screen too (before, the circle next to a name could stay as the first letter).

## 0.1.3

- Smaller download again: the character cards are lighter (256 colors), as in 0.1.1.

## 0.1.2

- Character cards are back to full quality.
- New class: Orchestrator (34 classes in all), with its own pixel art and card.
- Phone home-screen icons: new pixel art (the Orchestrator, facing left) for "Pixel full body" and "Pixel face", and clearer names for the icons ("Real upper body", "Chibi full body").
- README: a notice to read before using the phone view.
- Class picker: the pictures in each row line up, whether the name takes one line or two.
- The side panel button and the status bar item now use the "agent" icon instead of the star.

## 0.1.1

- Smaller download: the character cards take less space, and spare artwork that was not normally shown is no longer included. Nothing changes in how the plugin works.

## 0.1.0

First public release.

### What is in it

- Side panel with your party and the number of questions waiting for you. Up to 9 bots are shown as a formation, 10 or more as a map.
- Big screen with seven pages: Party, Status, Quests, Guild, Decisions, Log and Config.
- Answer bots' questions from the Decisions page, by picking a choice or writing a message. An answer is checked just before sending and is never sent twice.
- Status for each bot: class, HP (usage limit left), MP (room left in the conversation) and LV (finished Items).
- Optional phone view over Tailscale. It is off by default and read-only until you allow replies.
- 33 character classes, 5 color themes and 9 languages (English, Japanese, Simplified and Traditional Chinese, Korean, German, Spanish, French and Portuguese).

### Known limits

- Used day to day on Windows only. Not yet tested on a real Mac, a real Linux PC or a real iPhone.
- Needs Orca 1.4.290 or later.
- Unofficial community plugin, provided "as is" with no warranty.
