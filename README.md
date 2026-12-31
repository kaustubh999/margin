<div align="center">

<img src="docs/banner.png" alt="The line i = 0x5f3759df - ( i &gt;&gt; 1 ), what the f***, pouring into the word Margin">

[![Test and build](https://github.com/kaustubh999/margin/actions/workflows/build.yml/badge.svg?branch=main)](https://github.com/kaustubh999/margin/actions/workflows/build.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-2a3fb0)](LICENSE)
![Windows and Linux](https://img.shields.io/badge/runs%20on-Windows%20%7C%20Linux-2a3fb0)
![No Margin server](https://img.shields.io/badge/Margin%20server-none-2a3fb0)

**[Install](#install) · [Use](#use) · [Cost](#cost) · [Privacy](#privacy) · [Run from source](#run-from-source) · [Contributing](CONTRIBUTING.md)**

</div>

You are reading code you did not write. Select it, press a hotkey, and a card of liquid glass opens beside your cursor. The code pours into its meaning, line by line. Or press another hotkey and ask out loud.

Margin is made for people learning to read code. It knows your project folder, so it explains what a line does *in your project*, not just in general.

![Demo: Quake's fast inverse square root is selected, and every group of lines flows into a note that explains it](docs/demo.gif)

<div align="center"><sub>The answers are real, from <code>gemma3:12b</code>, a free model. The waiting is cut out. <a href="docs/demo.mp4">Watch in full quality</a><br>The wallpaper is made of the four colours inside the magic number: <code>5f 37 59 df</code></sub></div>

## What it does

<table>
<tr>
<td width="50%" valign="top"><img src="docs/ask.png" alt="An answer about the project that lists the exact lines to read"><br><b>Answers you can check</b><br>Ask about the whole project and get the files and lines to open. Files the model made up are dropped.</td>
<td width="50%" valign="top"><img src="docs/listen.png" alt="A small glass pill with a glowing orb, listening"><br><b>Ask out loud</b><br>Press, speak, stop. The orb moves with your voice, hears the silence, and answers.</td>
</tr>
</table>

- **Follows the code.** Links to where things are defined and used, in Python, JavaScript, TypeScript, C, C++, C#, Java, Kotlin, Go, Rust and more.
- **Takes its colour from your screen.** The glass bends what is behind it, and the notes pick up its strongest colour.
- **Gives you a tour.** What a project does and which files to read first.
- **Keeps your notes.** Copy a whole card as Markdown.

## Install

Ready-made installers will be on the [Releases](https://github.com/kaustubh999/margin/releases) page. If that page is still empty, [run it from source](#run-from-source): four commands.

**Windows 10 and 11:** download `Margin-Setup` from that page and run it. The installer is not code-signed yet, so Windows may warn you. Choose *More info*, then *Run anyway*, or build it yourself from source.

**Linux (X11):** download the AppImage from that page, or run from source.

**macOS:** run from source. Hotkeys cannot copy your selection there yet, so copy the code yourself and click *Explain what I copied*.

Then:

1. Create a key at [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys) and paste it into Settings. The default model is free.
2. Choose your project folder.

## Use

| Do this | Get this |
| --- | --- |
| Select code, press **Ctrl + Shift + Q** | A note for every line, where the code fits, and links to related code |
| Press **Ctrl + Shift + Space** and speak | An answer about the selected code, the card on screen, or the whole project |
| Click **Project tour** | What the project does and which files to read first |
| Type in the box at the bottom | A follow-up answer |
| Click **Copy notes** | Everything on the card as Markdown |

You can also click the orb on the card to ask. Listening stops by itself when you do. Esc cancels it, and hides the card when the card is focused. Drag the card by its top, and resize it from its bottom right corner. Both hotkeys can be changed in Settings. File links open in VS Code.

## Cost

Written answers are free with the default `openrouter/free` model, within OpenRouter's limits for free use. It picks a different free model each time, so quality varies. Any OpenRouter model ID works.

Voice uses a paid speech model, charged by the second. You need some OpenRouter credit for it.

## Which model?

Better models write better notes. This is how small free models did in our own short tests, through Ollama:

| Model | How it did |
| --- | --- |
| `gemma3:12b` | Clear notes on every line. Wrote everything in the demo |
| `gemma3:4b` | Good notes on every line. The best small one we tried |
| `qwen2.5-coder:3b` and `7b` | Mostly right but short, and they skip lines |
| `llama3.2:3b` | Fluent, but made up a discount that was not in the code |

You can run the same test on any model and your own code: `node test/models.js http://localhost:11434/v1 gemma3:4b`. Any model can be wrong, so the code is always there beside the note to check against.

## Privacy

There is no Margin server. Your computer talks directly to the AI service you choose.

**Sent when you ask something:** the code you selected, code around it and linked to it, your list of code file names, and the start of your README and package file. A project question also sends the parts of files that match it, and a tour sends the start of up to 40 files. A spoken question sends that recording.

**Your screen:** the glass bends a small picture of what is behind it, taken just before a window opens. It stays in memory, is replaced by the next one, and is never saved or sent. Turn off *See-through glass* in Settings for a plain dark card and no picture.

**Not read from your project:** hidden files and folders such as `.env`, installed packages, data and config formats like JSON and YAML (except the package file), and code files named config, settings, secrets or credentials. A password written inside any other code file can be sent like any other line, and so can anything you select yourself.

Free models may keep or train on what they receive. Check [OpenRouter's privacy settings](https://openrouter.ai/settings/privacy) before using private code, or keep everything on your computer:

1. Install [Ollama](https://ollama.com) and download a model that is good with code.
2. In Settings, open *Voice and local models* and set the API address to `http://localhost:11434/v1`.
3. Set *Model* to the name of the model you downloaded.

Your key is encrypted by the operating system and is never sent over plain http.

## Run from source

Needs [Node.js](https://nodejs.org) 22 or newer.

```
git clone https://github.com/kaustubh999/margin.git
cd margin
npm install
npm start
```

| File | Job |
| --- | --- |
| `src/main.js` | Decides what a question is about and runs it |
| `src/project.js` | Finds code, definitions, uses and matching files. No AI |
| `src/ai.js` | Prompts, streaming, speech to text |
| `src/capture.js`, `src/capture.ps1` | Copy the selection from the app in front |
| `src/windows.js`, `src/ui/` | The card and the listening pill |
| `src/ui/glass.js`, `src/ui/glass.css` | The liquid glass: picture, lens and orb |
| `src/settings.js` | Settings and the encrypted key |

`npm test` checks the logic. `npm run test:app` drives the real app with real hotkeys against a stand-in AI service (on Linux it needs `xdotool`). `npm run dist` builds an installer. Every push is tested on Windows and Linux.

Prefer the first look, dark code on pale paper? It is kept on the [`v0.2` branch](https://github.com/kaustubh999/margin/tree/v0.2).

## Contributing

Bug reports and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) is short.

## License

[MIT](LICENSE)
