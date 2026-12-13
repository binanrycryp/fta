<p align="center">
  <a href="https://math.pkay.fun">
    <picture>
      <source srcset=".github/logo.png" media="(prefers-color-scheme: dark)">
      <source srcset=".github/logo.png" media="(prefers-color-scheme: light)">
      <img src=".github/logo.png" alt="FTA Project" width="120">
    </picture>
  </a>
</p>

<p align="center">F T A</p>

<p align="center">
  <a href="https://t.me/M3NG15AP">
    <img alt="Contact Developer" src="https://img.shields.io/badge/Contact-Developer-26A5E4?style=flat-square&logo=telegram&logoColor=white" />
  </a>
</p>

FTR turns a pool of FTR accounts into a single OpenAI-compatible API with a desktop console for monitoring, routing and coding work.

## Features

- **One endpoint, many accounts** — expose pooled accounts through a familiar completions API and point any compatible client at it.
- **Account pool** — add accounts, watch health, quota and cooldowns, and let the scheduler route each request to a working account.
- **Model catalog** — discover the models available to your account automatically, or attach any OpenAI-compatible provider with its own base URL and key.
- **API keys** — issue scoped keys, limit models and rate, and revoke them at any time.
- **Requests and usage** — live request log, latency, success rate and per-model volume.
- **Agent Coding** — a built-in coding assistant that can read and edit project files and run commands, with approval before anything changes.
- **Trading workspace** — nine markets with candles, liquidity heatmap, order-flow insights and an attached market snapshot you can hand to the coding agent for analysis.
- **Desktop app** — launch, start services and open the console from one window; settings and data stay on your machine.

## Getting started

1. Run the FTR Pool installer and open the app.
2. Press **Start FTR Pool** on the launcher; the console opens once services are ready.
3. Sign in with the credentials below, add an account, then create an API key.
4. Send requests through the pooled endpoint, or open **Agent Coding** to work with the assistant.

Console: `http://127.0.0.1:8080`

| What | Value |
| --- | --- |
| Email | `rememberbinary@free.com` |
| Password | `rememberbinary` |

User data is kept in `%APPDATA%\ftr` and is never removed by upgrades or uninstalls.

## Contributing

1. Fork the repository and create a branch for your change.
2. Keep changes focused: one feature or fix per pull request.
3. Run the app and check the affected screens and flows before opening a pull request.
4. Write a short description of what changed and why, with screenshots for interface changes.
5. Never commit credentials, session tokens, generated data or log files.

Bug reports and feature ideas are welcome through issues. For anything sensitive, contact the developer directly.
