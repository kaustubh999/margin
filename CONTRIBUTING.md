# Contributing

Thanks for helping. Small, clear changes are the easiest to accept.

## Reporting a problem

- **An explanation is wrong or odd:** say which model you used and paste the code, if you can share it.
- **A selection did not copy:** say which app you were in.
- Leave out API keys and private code.

## Changing the code

```
npm install
npm start
npm test
npm run test:app
```

`npm run test:app` drives the real app with real hotkeys, so leave the keyboard and mouse alone while it runs. On Linux it needs `xdotool`.

- Margin has no runtime dependencies beyond Electron. Please keep it that way.
- Keep it easy to read: many people here are learning from it.
- Add a test for a bug you fix.
- For anything large, open an issue first so we can agree on it.
