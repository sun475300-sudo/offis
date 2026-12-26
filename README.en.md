# Offis: a pixel office of AI workers

[한국어](README.md) | **English**

[![Tests](https://github.com/sun475300-sudo/offis/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/sun475300-sudo/offis/actions/workflows/ci.yml)

Describe a task in plain words and **several AI workers share it and write a draft for you**, such as a text or code. You can watch them in a pixel-art office. The app itself is in Korean.

![The Offis screen: the office in the middle and the request form on the right](docs/images/office.png)

## How does it work?

![How a request is handled](docs/images/how-it-works-en.svg)

For example, if you ask for a club recruitment notice, a planner organizes the content, the next worker writes a draft and a reviewer looks for gaps.

## Try it

The app opens in **demo mode**, which needs no AI key and costs nothing. You need [Git](https://git-scm.com/downloads) and [Node.js 24](https://nodejs.org/en/download) (22.12 or later also works).

1. Open a terminal (Command Prompt on Windows) and enter these lines one by one.

   ```bash
   git clone https://github.com/sun475300-sudo/offis.git
   cd offis
   npm ci
   npm run dev
   ```

2. Open <http://127.0.0.1:3000> in your browser.
3. On the right, type your request under **어떤 결과가 필요한가요?** (What result do you need?) and press **업무 시작** (Start).
4. Scroll down to **업무와 결과** (Tasks and results) to read each worker's result. You can save it as Markdown or JSON.

<img src="docs/images/result.png" alt="The results panel, labelled as a simulation in demo mode" width="370">

Demo results are fixed examples. Press `Ctrl+C` in the terminal to stop the app.

## Chat with the workers (group chat)

<img src="docs/images/group-chat.png" alt="The group chat on the left, with a worker answering" width="640">

Call workers with `@` in the chat box. They read the earlier messages and answer in turn, and they can call each other.

| Example | Who answers |
|---|---|
| `@all hello` | Five workers, one for each main role |
| `@기획 ...` | The planner (기획 means planning) |
| `@김철수 ...` | The worker with that name |

A message without `@` becomes a new task. One message gets at most eight answers, two per worker. **대화 정리** summarizes the chat and **중단** stops it. The chat is not saved, so reloading the page clears it. The chat box is hidden on screens 860 pixels wide or less, such as phones.

Demo answers are fixed examples. In real AI mode, each answer and each summary calls the AI once and may cost money.

## Connect a real AI

You need an API key from OpenAI, Claude or MiniMax, and **the provider may charge you**.

1. Copy `.env.example` and name the copy `.env`.
2. Enter the provider, model and key in `.env`.

   ```dotenv
   OFFIS_LLM_PROVIDER=openai
   OFFIS_LLM_MODEL=YOUR_MODEL_ID
   OPENAI_API_KEY=YOUR_API_KEY
   ```

   | `OFFIS_LLM_PROVIDER` | Where to put the key |
   |---|---|
   | `openai` | `OPENAI_API_KEY` |
   | `claude` | `ANTHROPIC_API_KEY` |
   | `minimax` | `MINIMAX_API_KEY` |

3. Restart the app and press **서버 설정 확인** (Check server settings). This only checks that the settings are filled in. You find out whether the key works when you run the first task.
4. Change the mode to **실제 AI** (Real AI) and start a task.

> [!WARNING]
> Put the key only in `.env`. If you type it in the request box or upload it to GitHub, others may use it. Git is set to ignore `.env`.

The AI is called once to split the work and once for each step. By default an answer is limited to 4,096 tokens (the unit AI uses to count text) and a request to 60 seconds. Cancelling does not cancel the cost of requests already sent.

## What it can and cannot do

| It can | It cannot yet |
|---|---|
| Draft and review reports, notices and code | Run the code or apply it to GitHub |
| Cancel running tasks and retry failed ones | Search the web, or read and change your files |
| Keep the last 50 tasks in your browser | Group records by project |

The `시연` (Demo) and `배치` (Placement) tabs, runners, debates and load tests are on-screen simulations, not real work.

You can also type these commands in the box at the bottom.

| Command | What it does |
|---|---|
| `/chart` | Statistics charts |
| `/audit`, `/logs` | Task history and run log |
| `/perf`, `/profile` | Display performance and AI call times |
| `/scan owner/repo number` | Looks for risky lines in a GitHub pull request. It uses fixed text rules, so check the results yourself. |

## Use it as a desktop app

See the [desktop app guide](docs/ELECTRON_GUIDE.md) (Korean) for how to download or build the installer.

## Folders

| Location | Contents |
|---|---|
| [`src/`](src/) | Screen and task handling. The core is [`Orchestrator.ts`](src/core/Orchestrator.ts) |
| [`server/`](server/) | Reads the API key and sends requests to the AI |
| [`electron/`](electron/) | Desktop app |
| [`scripts/`](scripts/) | Automatic check of the desktop app |
| [`docs/`](docs/) | Guides, handover notes and design documents (Korean) |
| [`.claude/`](.claude/), [`manus_skills/`](manus_skills/) | Role and task instructions for Claude Code and Manus. The app does not use them. |

## For developers

```bash
npm test
npm run build
npm run preview
```

The last command shows the finished build at <http://127.0.0.1:4173>. The tests use fake AI responses. The app has not been tested with a paid AI service yet.

## License

[MIT](LICENSE)
