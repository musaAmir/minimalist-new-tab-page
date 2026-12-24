# Minimalist New Tab Page

A clean and minimalist new tab page for Chrome that shows the time and a list of links of your choosing. No tracking, no network requests — your links are stored with Chrome's sync storage so they follow you across devices.

## Features

- **Clock** — a simple clock, front and center, in 12-hour or 24-hour time
- **Custom links** — add your favorite sites as plain text, one per line
- **Columns and headers** — organize links into columns with headers
- **Pomodoro timer** — optional; turn it on in the edit panel. Pomodoro, break, and long break (after every 4th pomodoro), custom lengths, an optional notification when time's up (Chrome asks the first time you press start), and a focus mode that hides your links while you work
- **Themes** — light, dark, black, red, blue, purple, and yellow
- **Fonts** — system, monospace, sans-serif, or serif
- **Synced** — settings sync across your Chrome profiles

## Usage

Click **edit** in the bottom-left corner and type your links, one per line:

```
work
github.com github
mail.google.com gmail
---
fun
news.ycombinator.com hacker news
youtube.com youtube
```

- `URL title` — a URL, a space, then the link title
- `localhost:3000 title` works too, for pages on your own computer
- A line without a URL becomes a **header**
- `---` on its own line starts a new **column**

## Install from source

1. Clone this repository
2. Open `chrome://extensions` in Chrome
3. Enable **Developer mode** (top right)
4. Click **Load unpacked** and select this folder
5. Open a new tab

## Tests

`npm install` and `npm test` (only needed for development, leave `node_modules` out of the store upload).

GitHub also runs `npm run test:browser` on every pull request: it loads the extension in Chromium and presses real keys. See `.github/workflows/test.yml` for what it needs.

## License

[MIT](LICENSE)
