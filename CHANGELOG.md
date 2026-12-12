# Changelog

All notable changes to RPGameMenu are listed here. Versions follow [Semantic Versioning](https://semver.org/).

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
