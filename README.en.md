# Offis · A pixel office for AI workers

[한국어](README.md) | **English** · [![Tests](https://github.com/sun475300-sudo/offis/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/sun475300-sudo/offis/actions/workflows/ci.yml)

Offis splits a request into steps and assigns them to AI workers. Watch each worker in the pixel office, then review the document or code draft on their task card. The interface is in Korean.

**Try the simulation without an API key.** It walks you through a fixed example. [Connect an AI provider](#connect-an-ai-provider) to generate a draft from your own request.

[Quick start](#try-it) · [Save and retry](#save-results-and-retry-steps) · [Group chat](#chat-with-the-workers) · [Commands](#in-app-commands) · [Development](#development-and-tests)

The first screen is **팀 오피스** (Team office). Choose **전체 채팅** (Team chat) to send one goal to the team. Select one of the eight seated workers or search 42 roles under **전체 에이전트** (All agents). Choose **업무 대시보드** (Task dashboard) for the pixel office, group chat, automatic assignment and exports.

[Role inputs and outputs](docs/MYCLAW-ROLES.md) · [Research and test report](docs/MYCLAW-REVIEW.md) · [Inbox and handoff tests](docs/OFFIS-FOLLOWUP.md) (Korean)

![The dashboard with the pixel office in the center and the task form on the right](docs/images/office.png)

## Try it

The browser version requires [Git](https://git-scm.com/downloads), [Node.js](https://nodejs.org/en/download) and [pnpm](https://pnpm.io/installation).
These steps were tested with Node.js 24 and pnpm 11.25.0. This version of pnpm requires Node.js 22.13 or later.

```bash
git clone https://github.com/sun475300-sudo/offis.git
cd offis
pnpm config set --location=project node-linker hoisted
pnpm install --ignore-scripts
pnpm run dev
```

The project-level `hoisted` setting lets TypeScript find the Node.js types used by the tests during the build.
The browser setup skips installation scripts. For the desktop version, see the [desktop app guide](docs/ELECTRON_GUIDE.md) in Korean.

1. Open <http://127.0.0.1:3000>. In **업무 대시보드 → 업무** (Task dashboard → Tasks), check that **시뮬레이션 · AI 호출 없음** (Simulation · no AI calls) is selected.
2. Enter this request under **어떤 결과가 필요한가요?** (What result do you need?) or select **보고서 예시** (Sample report) to fill in the form.

   > Write a recruitment notice for our drone soccer club. Put the meeting time and what to bring in a table.

3. Select **업무 시작** (Start). The simulation runs through planning, drafting and review. **업무와 결과** (Tasks and results) shows the last step at the top.
4. On a completed card, expand **시뮬레이션 기록 보기** (View simulation record). Press `Ctrl+C` in the terminal to stop the server when you finish.

<img src="docs/images/result.png" alt="A completed review card with the sample output expanded" width="370">

## Make something together in team chat

In **전체 채팅**, describe your goal and constraints. Select a starter to fill the composer, edit it and send. No mentions are needed.

1. Sunwoo registers the project and assigns one to four tasks from the directory of 42 roles. Expand **분담안 보기** to see the plan.
2. Each worker gets the goal, the plan and any required contributions. A website project can start design and copywriting together, then pass both drafts to the site specialist.
3. An acceptance reviewer checks the work against the goal. The project manager receives every contribution and the review, then prepares a consolidated draft. Use **Markdown 저장** to download it.
4. **이어서 수정** creates a revision using the selected request and final draft. Other requests stay separate. **재시도** resumes unfinished steps in the same mode, keeping successful results.

Simulation uses local rules and sample templates. The website example offers a sandboxed static preview and **HTML 예시 저장** to download the sample. A full live run can make **4–7 billable calls** for planning, one to four work steps, review and integration. Revisions and retries may incur additional charges. Generated text and code are drafts. Offis does not run or deploy them, run the proposed tests or send external messages.

The dashboard group chat keeps `@all` for discussions. **전체 채팅에서 만들기** opens the project composer for review before sending. Closing the browser interrupts work. Reloading does not resubmit it.

## Assign a task to one worker

1. Select **선우** (Sunwoo) in the office. Choose **업무 예시** (Example) to fill the form. Each profile lists the inputs, output and review criteria.
2. Edit the request and press **Enter** or the arrow button to send. **Shift+Enter** inserts a line break. Each worker retains their unsent draft until you reload.
3. Expand **처리 이력** (History) to review registration, assignment, execution, outcome and retries. Simulation shows a receipt. A live direct assignment makes one call. Each request is independent, so include any previous text the worker needs.

Busy workers queue new assignments. Up to three AI calls can run at once per tab. In the task dashboard you can also use **에이전트 선택** (Select agent) and return to **변경 → 팀 자동 배정** (Change → Automatic team assignment).

Sunwoo is an Offis assistant. Mention `@선우` in group chat to call this worker. MyClaw skills, integrations and schedules are reference information. Offis does not sign into those services, run scheduled jobs, send emails or edit videos.

## Hand off a result or hold a request

- Select **팀에 이어 맡기기** (Continue with the team) under a completed direct assignment. Only that request and its result accompany the new goal when you send it. Choose **새 요청** (New request) to detach them.
- Choose **대기함에 저장** (Save for later) in either chat to keep the request, recipient and mode in this browser. The optional local review time changes the badge. It never triggers a notification or an automatic submission.
- Select **대기함 → 지금 실행** (Inbox → Run now) in the original mode. Live mode asks you to confirm the cost before starting. Already submitted requests waiting for a busy worker proceed automatically.
- Offis keeps any original results referenced by held requests. Clearing site data in your browser removes both.

## Save results and retry steps

With automatic assignment in live mode, the AI plans **one to eight steps**. Workers take turns and use the results of the earlier steps they depend on.

![A request becomes a plan, workers complete the steps in order and you can save the results](docs/images/how-it-works-en.svg)

| Goal | What to do under **업무와 결과** (Tasks and results) |
| --- | --- |
| Read a draft | Expand **결과 본문 보기** (View output) on a live task card. |
| Save one step | Select **Markdown 저장** or **JSON 저장** on the card. |
| Save all cards | Select **전체 JSON 저장** (Save all as JSON) above the list. |
| Stop a step | Select **취소** (Cancel). The card will show the step as failed. |
| Retry a step | Return to the original mode and select **재시도** (Retry). Retry any failed prerequisites first. |

The browser keeps the **50 most recent task cards** plus unfinished work, its prerequisites, complete project threads at the cutoff and their revision sources. Other tabs on the same origin show active requests as **다른 창** (Other tab). Manage them in the original tab. If the owner disappears or the response is lost, check the provider before retrying to avoid duplicate charges. Offis never resubmits automatically. A single request can create several cards.
Each address and port has its own history. Download any results you want to keep.

## Connect an AI provider

**Your provider may charge for API calls.** Have your API key and an enabled model ID ready.

1. For the web app, copy [`.env.example`](.env.example) to `.env` in the project root.
   For an installed desktop app, edit the `.env` file under **앱 → AI 설정 파일 위치 열기** (App → Open AI settings folder).
2. Choose one provider. Replace the example model ID and API key with your own values.

   ```dotenv
   OFFIS_LLM_PROVIDER=openai
   OFFIS_LLM_MODEL=YOUR_MODEL_ID
   OPENAI_API_KEY=YOUR_API_KEY
   ```

   | Provider | `OFFIS_LLM_PROVIDER` | API key variable |
   | --- | --- | --- |
   | OpenAI | `openai` | `OPENAI_API_KEY` |
   | Anthropic Claude | `claude` | `ANTHROPIC_API_KEY` |
   | MiniMax | `minimax` | `MINIMAX_API_KEY` |

3. Restart the server or app and select **서버 설정 확인** (Check server settings). This checks the local configuration without calling the provider.
4. Under **실행 모드** (Execution mode), choose **실제 AI · API 사용량 발생** (Live AI · API charges may apply) and start a task. The first request tests whether your key and model work.

> [!WARNING]
> Keep the API key in your local `.env` file. Never prefix the key variable with `VITE_`, paste the key into a request or chat, or upload it to GitHub.

With automatic assignment, Offis makes one call to plan the work and one per step. A three-step task takes four calls if it succeeds on the first try.
The default output limit is 4,096 tokens per call. The server waits up to 60 seconds per request.
Your provider may charge for retries and requests sent before cancellation.

## Chat with the workers

Use `@` in **AI 단톡방** (Group chat) on the left. Workers read the conversation, reply in turn and can invite each other.
A plain message without a mention starts a new task.

| Example | Who replies first |
| --- | --- |
| `@all What is missing from the notice?` | One representative each for planning, design, frontend, backend and review |
| `@기획 Draft a recruitment schedule.` | The planner |
| `@김철수 Review the sign-up screen.` | The worker named 김철수 |

<img src="docs/images/group-chat.png" alt="A worker replying to a mention in the group chat" width="640">

- Each message can trigger up to eight replies, with at most two per worker. Choose **중단** (Stop) to end the round.
- The simulation uses sample replies. In live mode, each reply and each **대화 정리** (Summarize chat) request makes one AI call.
- Reloading the page clears the conversation. The chat panel is hidden at screen widths of 860 pixels or less.

## In-app commands

Enter these in the command box at the bottom of the app.

| Command | What it does |
| --- | --- |
| `/chart`, `/perf` | Show statistics charts and display performance. |
| `/audit`, `/logs` | Show recent actions in this window and a log summary. |
| `/logs error`, `/logs save` | Show recent errors or save the log to a file. |
| `/profile` | Show how long AI calls and GitHub requests took. |
| `/scan owner/repo 123` | Flag added lines in a GitHub pull request using text patterns. |
| `/github owner/repo 123` | Request a review draft based on the PR title, author, description and first 3,000 characters of the diff. |

Replace `owner/repo` and `123` with the repository and PR number. Both PR commands contact GitHub even in simulation mode.
In live mode, `/github` sends the review material to your AI provider. Check any findings from `/scan` manually.

## Development and tests

After [installation](#try-it), run these commands in the project root.

```bash
pnpm test
pnpm run build
pnpm run preview
```

The tests use mock AI responses. Paid API calls have yet to be verified. With Python Playwright and system Chromium available, run `python scripts/check-team-office.py`, `python scripts/check-project-chat.py` and `python scripts/check-held-requests.py` against the development server for routing, recovery, team handoffs and cross-tab coordination.
Open <http://127.0.0.1:4173> after the preview server starts. Both development and preview servers include the AI gateway.
Hosting the static `dist/` files alone leaves out the gateway.

| Location | Contents |
| --- | --- |
| [`src/`](src/) | Interface and task handling. The [orchestrator](src/core/Orchestrator.ts) coordinates the steps. |
| [`server/`](server/) | The [AI gateway](server/llm-gateway.mjs) reads the configuration and sends requests to the provider. |
| [`electron/`](electron/) · [`scripts/`](scripts/) | Desktop app and installation checks |
| [`docs/`](docs/) | [Quick start](docs/QUICKSTART.md) · [Handover notes](docs/handover-claude-code.md) · [Earlier operations scenarios](docs/OPERATIONS.md) in Korean |
| [`.claude/`](.claude/) · [`manus_skills/`](manus_skills/) | Instructions for Claude Code and Manus, separate from the running app |

## Planned work

Offis currently drafts and reviews reports, notices and code. It does not run generated code or modify your files.
The **시연** (Demo) and **배치** (Placement) tabs, runners, debates and load tests are simulations.
The following features are planned.

- Organize task history by project.
- Connect web search and local file readers and log their use.
- Apply reviewed changes to GitHub.
- Run generated code and tests.

## License

[MIT](LICENSE)
