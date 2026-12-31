# Tonga Radio Live — In-Browser Tongan to English Translation

**Live Website:** https://alexjmoore83-spec.github.io/tonga-radio-live/

A **100% static GitHub Pages** web app that streams live Tongan radio and translates spoken (and sung) Tongan into English in real time—with **no backend server** and **no shared API keys**.

## Privacy & Bring-Your-Own API Key
- **Zero API keys in this repository:** No keys are hardcoded or stored on GitHub.
- **Private to each user:** When a visitor enters their own **Google Gemini** (free tier) or **OpenRouter** API key in the UI, it is saved **only in their own browser's `localStorage`** and sent directly from their browser to the API provider they chose. No other user can see or use your key.

## Screenshots

### Dark Mode (Neon Glass Sci-Fi)
![Tonga Radio Live — Dark Mode](docs/screenshots/dark-mode.png)

### Light Mode
![Tonga Radio Live — Light Mode](docs/screenshots/light-mode.png)

## Features
- **6 Live Tongan Radio Stations:**
  - Kalofiama 'O E 'Amanaki — Tongan Radio
  - Letio Tonga Broadcom 87.5 FM
  - BroadComRadio ONE
  - BroadCom Two
  - FM89.1 Station Two
  - Ekinakiaki
  - Plus **Custom HTTPS Stream URL** support
- **Multiple Translation Engines:**
  - **Google Gemini** (default: `gemini-3.5-flash-lite`)
  - **OpenRouter** (audio-capable models)
  - **Custom OpenAI-Compatible** endpoints
  - **Local Browser ONNX** (experimental offline mode)
- **Fetch Models:** Dynamically loads all available models from your chosen API provider so you can switch anytime.
- **Live Captions (Newest First) & Export:** Displays English translations (with optional Tongan text) and lets you export the full chronological transcript as a `.txt` file via **Save .txt**.
- **Cross-Browser Audio Capture:** Uses Web Audio `AudioWorklet` in Chrome/Edge/Firefox with an automatic `fetch()` MP3 stream fallback for **Safari on macOS**.

## Run Locally
```bash
python3 -m http.server 8765
```
Open `http://localhost:8765/` in your browser.
