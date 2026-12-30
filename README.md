<img src="docs/icon.png" width="72" alt="">

# Margin

Select code in any app, press a hotkey, and a card opens beside your cursor: your code on the left, what each part means on the right. Or press another hotkey and ask out loud.

It is made for people learning to read code. Margin knows your project folder, so it explains what a line does *in your project*, not just in general.

![Code on the left with a bracket joining each part to a plain-English note on the right](docs/notes.png)

*Screenshots use the sample project in this repo and sample answers. Real answers depend on the model you pick.*

## Install

**Windows 10 and 11:** download `Margin-Setup` from [Releases](https://github.com/kaustubh999/margin/releases/latest) and run it. The installer is not code-signed yet, so Windows may warn you. Choose *More info*, then *Run anyway*, or build it yourself from source.

**Linux (X11):** download the AppImage from the same page, or run from source.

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

Listening stops by itself when you do. Esc cancels it, and hides the card when the card is focused. Both hotkeys can be changed in Settings. File links open in VS Code.

![A question about the project, answered with the files to look at and the order things happen in](docs/question.png)

## Cost

Written answers are free with the default `openrouter/free` model, within OpenRouter's limits for free use. It picks a different free model each time, so quality varies. Any OpenRouter model ID works.

Voice uses a paid speech model, charged by the second. You need some OpenRouter credit for it.

## Privacy

There is no Margin server. Your computer talks directly to the AI service you choose.

**Sent when you ask something:** the code you selected, code around it and linked to it, your list of code file names, and the start of your README and package file. A project question also sends the parts of files that match it, and a tour sends the start of up to 40 files. A spoken question sends that recording.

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
| `src/settings.js` | Settings and the encrypted key |

`npm test` checks the logic. `npm run test:app` drives the real app with real hotkeys against a stand-in AI service (on Linux it needs `xdotool`). `npm run dist` builds an installer. Every push is tested on Windows and Linux.

## Contributing

Bug reports and pull requests are welcome. For a wrong or odd explanation, please include the model name. For a selection that did not copy, include the app you were in.

The app has no runtime dependencies beyond Electron, and it should stay easy to read. Please keep changes small and add a test for a bug you fix.

## License

[MIT](LICENSE)
