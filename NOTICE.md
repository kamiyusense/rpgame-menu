# NOTICE

RPGameMenu includes or adapts the following third-party work.

## Regia

By cryptosecco. MIT License, Copyright (c) 2026 cryptosecco. Full text: [licenses/regia-LICENSE.txt](licenses/regia-LICENSE.txt)

Parts of RPGameMenu were rewritten with Regia as the model:

| Files in RPGameMenu | What was adapted | Regia source |
| --- | --- | --- |
| `src/orca.js` | Fixed command forms, id checks, sending an answer once | `src/fonti.ts` (`COMANDI`, `argomentiCon`, `mandaScelta`) |
| `src/norma.js` | Reading questions and choices, cleaning text, building the answer | `src/norma.ts` (`quesitiDi`, `rigaPulita`, `messaggioScelta`, `normaDomanda`) |
| `src/desk.js` | Re-reading before sending, never sending twice, the stored record of sent answers | `src/worker.ts` (`scegli`, `invia`, `dimenticaChiuse`, `CHIAVE_INVIATE`) |
| `src/orcapath.js` | Finding the orca command, restoring environment variables on Windows | `src/fonti.ts` (`cliDiWindows`, `eseguibiliCli`, `envPerLaCli`) |
| `src/zu.js` | Reading bots, worktrees, workers, pull requests and the queue; deciding states; reading commands in turns | `src/norma.ts` (`normaCli`, `normaSchede`, `normaOperai`, `figliDi`, `orchestratoreTra`, `componiCoda`, `leggiTitolo`, `statoAgente`, `botUnici`), `src/fonti.ts` (`COMANDI`, `leggiCliAGiri`, `comandiARotazione`, `memoriaCli`, `stessoPosto`), `panel/viste.js` (`statoBot`, `flusso`, `disegno`) |
| `public/zu.js`, `public/zu.css` | Laying out the overview diagram, drawing and animating its lines | `panel/viste.js` (`diagramma`, `disegno`, `panoramica`, `flusso`, `tracciato`, `arco`), `panel/regia.css` (diagram lines) |
| `src/worker.ts` | Status bar text, staying awake, starting on `workspace.changed` | `src/worker.ts` (`statusBar.update`), `src/norma.ts` (`voceBarra`), `orca-plugin.json` |
| `src/party.js`, `src/worker.ts` | Opening the big screen as a custom editor in its own folder, opening a bot's chat, reading avatars, keeping two screens in step, opening the side panel from the status bar | `src/fonti.ts` (`cartellaLavagna`, `FILE_LAVAGNA`, `TESTO_LAVAGNA`, `argomentiCartella`, `stessaCartella`, `leggiFoto`, `NOMI_PFP`), `src/worker.ts` (`postoLavagna`, `apriLavagna`, `apriSe`, `orca.commands.register`), `panel/porta.js`, `orca-plugin.json` |
| `public/party-app.js` | Safeguards around sending an answer | `panel/risposte.js`, `src/worker.ts` (`scegli`) |
| `src/desk.js`, `src/orca.js`, `src/norma.js`, `src/party.js`, `public/party-ui.js`, `public/screen.js` | Choosing which bot receives answers | `panel/viste.js` (`menuScelte`, `botScelte`), `panel/regia.js`, `src/worker.ts` (`sceglieBot`, `caricaBotScelte`), `src/norma.ts` (`botScelteDa`, `destinoScelte`, `messaggioScelta`), `src/fonti.ts` (`COMANDI.sceltaChat`) |
| `public/party-office.js`, `public/party-ui.js`, `public/party.css` | Idea only: one room per place of work | `panel/viste.js` (`ufficio`) |
| `public/party-map.js` | Idea only: routing lines through the gaps between characters | `panel/viste.js` (`disegno`) |

## QR Code generator library

By Project Nayuki. MIT License, Copyright (c) Project Nayuki. <https://www.nayuki.io/page/qr-code-generator-library>
Full text: [licenses/qrcodegen-LICENSE.txt](licenses/qrcodegen-LICENSE.txt)

`public/qr.js` is a reduced JavaScript port of parts of the library's TypeScript version (`qrcodegen.ts`).

Taken from the library: GF(256) multiplication (`reedSolomonMultiply`), error-correction division (`reedSolomonComputeDivisor`, `reedSolomonComputeRemainder`), the codeword count (`getNumRawDataModules`), block interleaving including its padding element (`addEccAndInterleave`), data placement (`drawCodewords`), function patterns, format and version bits (`drawFunctionPatterns`, `drawFinderPattern`, `drawAlignmentPattern`, `drawFormatBits`, `drawVersion`) and the eight masks (`applyMask`).

Changes made:

- Only error-correction level M, versions 1–10 and byte mode. The library has four levels, versions 1–40, more modes and automatic level boosting.
- Functions instead of the `QrCode` and `QrSegment` classes; the board is returned as `boolean[][]`; the division uses `shift` and `push`; the masks are a list of functions.
- Alignment pattern positions come from a table for versions 1–10.
- The penalty score finds finder-like patterns by searching for `1011101` with four light modules before or after it, instead of the library's run history. Modules outside the board are not counted as light.
- The SVG output (`qrSvg`) is new.
- Comments are in Japanese.

QR Code is a registered trademark of DENSO WAVE INCORPORATED.

## Artwork

Unless noted otherwise, the artwork is covered by the MIT License too.

| Location | Origin |
| --- | --- |
| `public/sprites/` | Characters, worker robots and the coffin were made with ChatGPT and Grok as pixel-art sheets, then cut out and reduced. |
| `public/sprites-try/` | Made with ChatGPT and Grok as pose sheets and cards, then cut out. Cards and poses for more classes were added later. `card/` holds the class cards and `stand/` the figures without background and frame. |
| `public/sprites/orchestrator-*.png`, `public/sprites-try/orchestrator-*.png`, `public/sprites-try/card/orchestrator.png` | The Orchestrator class. Original character made by kamiyusense. |
| `public/pwa/pixel-192.png`, `public/pwa/pixel-512.png` | Made for RPGameMenu from `public/sprites/yusha-idle.png`, enlarged on a plain background. |
| `public/pwa/` (all other icons) | Phone home-screen icons. Original characters made by kamiyusense. |

"Orca" belongs to its owner. RPGameMenu is an unofficial plugin.
