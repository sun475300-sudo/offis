# Offis · AI Team Office and Video Studio

[한국어](README.md) | **English** · [![CI](https://github.com/sun475300-sudo/offis/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/sun475300-sudo/offis/actions/workflows/ci.yml) · [MIT](LICENSE)

Offis is a local workspace with **42 roles**. Send one goal to the team or pick a worker at a desk, then follow the drafts, handoffs and review. **Video Studio** lets you edit a six-scene portfolio and export a silent MP4. The interface is in Korean.

**No API key is needed** for the sample bookstore website or the 15-second video test. The simulation uses local templates. The browser encodes a real MP4. [Connect a provider](#connect-an-ai-provider) for AI drafts based on your request.

[Quick start](#quick-start) · [Assign work](#assign-work) · [Hold and recover](#held-requests-and-history) · [Video Studio](#video-studio) · [Development](#development-and-tests)

![Offis opens on eight workers at their desks, with team chat, the 42-role directory, Video Studio and the dashboard in the sidebar](docs/images/team-office.jpg)

## Quick start

### Run in a browser

Use [Git](https://git-scm.com/downloads) and the latest [Node.js 24](https://nodejs.org/en/download) patch (24.15.0 or later) with npm. This follows the [CI workflow](.github/workflows/ci.yml) and uses the committed `package-lock.json`.

```bash
git clone https://github.com/sun475300-sudo/offis.git
cd offis
npm ci
npm run dev
```

1. Open <http://127.0.0.1:3000>, select **전체 채팅** (Team chat) and check for **시뮬레이션 · AI 호출 없음** (Simulation · no AI calls).
2. Select **책방 웹사이트** (Bookstore website) or **요청 예시** (Sample request) if you already have a conversation. This fills in the following Korean example for you to edit.

   > Build a website for our neighborhood bookstore, Between the Lines. Include an introduction, reading groups, opening hours from 10:00 to 19:00 and directions.

3. Press **Enter** or the arrow button. Expand **분담안 보기** (Plan), **초안 보기** (Drafts) and **검토 의견 보기** (Review) to see how the team shared its work.
4. On the final card, choose **HTML 예시 저장** for the static example or **Markdown 저장** for the consolidated result. Press **Ctrl+C** in the terminal to stop the server.

<details>
<summary>See the bookstore example and download buttons</summary>

![The simulated bookstore page with HTML and Markdown downloads and a revision button](docs/images/team-project.png)

</details>

### Windows desktop app

Open a successful `main` run in [GitHub Actions → CI](https://github.com/sun475300-sudo/offis/actions/workflows/ci.yml?query=branch%3Amain). Download **Artifacts → windows-installer** and extract the archive. GitHub requires sign-in to download artifacts. The installer is unsigned. The [desktop guide](docs/ELECTRON_GUIDE.md) covers local builds and configuration in Korean.

## Assign work

| Goal | Start here | Result |
| --- | --- | --- |
| Give one goal to a team | **전체 채팅** (Team chat) | Sunwoo’s plan, contributions, review and final document |
| Assign a single worker | Select one of eight desks or search 42 roles under **전체 에이전트** (All agents) | A direct response with **처리 이력** (History) |
| Manage individual steps | **업무 대시보드 → 업무 → 팀 자동 배정** (Dashboard → Tasks → Automatic assignment) | Pixel office activity and a card for each step |
| Gather opinions | Mention `@all` in **업무 대시보드 → AI 단톡방** (Dashboard → Group chat) | Replies from planning, design, frontend, backend and review representatives |

**Team chat** lets you describe the goal and constraints. Sunwoo selects the roles and assigns one to four tasks. In the bookstore example, design and copywriting can proceed in parallel. Both drafts go to the site specialist. After review, the project manager combines the work. **이어서 수정** (Revise) carries the selected request and final draft into a new version. The HTML preview and download are available for the simulated website example.

**Direct chat** shows the selected worker’s inputs, output and review criteria. Choose Sunwoo (**선우**) or another worker and edit **업무 예시** (Example task). Each request stands alone. **Shift+Enter** inserts a line break. Simulation shows a receipt. Choose **팀에 이어 맡기기** (Continue with team) on a completed task to attach just that request and result to team chat. **새 요청** (New request) removes the attachment.

[Inputs and outputs for all 42 roles](docs/MYCLAW-ROLES.md) · [Comparison with public MyClaw materials](docs/MYCLAW-REVIEW.md) · [Handoff tests](docs/OFFIS-FOLLOWUP.md) (Korean)

<details>
<summary>Pixel office and group chat</summary>

![The task dashboard with a pixel office and the assignment form on the right](docs/images/office.png)

In **업무** (Tasks), select **보고서 예시 → 업무 시작** (Sample report → Start) to try planning, drafting and review. Live automatic assignment plans one to eight sequential steps. **에이전트 선택** lets you assign one worker. **변경 → 팀 자동 배정** restores automatic assignment.

![Automatic task assignment in the dashboard, from request and planning to sequential execution and export](docs/images/how-it-works-en.svg)

Mention `@선우`, `@기획` or `@all` in group chat. Workers can invite each other. Each message can trigger up to eight replies, with at most two per worker. Choose **중단** (Stop) or move the request to **전체 채팅에서 만들기** (Create in team chat) for review before sending. Plain messages without a mention start a task.

The group chat panel is hidden at widths of 860 pixels or less. Reloading clears this conversation. See the [group chat](docs/images/group-chat.png) and [completed task](docs/images/result.png) screenshots.

</details>

## Held requests and history

| What you see | What to do |
| --- | --- |
| **대기함에 저장** (Save for later) | The request stays unsent. The review time is a visual reminder. Select **대기함 → 지금 실행** (Inbox → Run now) in the original mode to submit it. |
| **대기 중** (Queued) | The worker has received the request. It will run when the worker is free. Sending again could duplicate it. |
| **다른 창** (Other tab) | Manage the task in the tab that started it. Closing that tab can interrupt ordinary tasks. |
| **결과 확인 필요** (Check outcome) | A response was lost. Check the provider’s records first to avoid duplicate charges. |
| **실패** (Failed) or cancelled | Resolve the problem and choose **재시도** (Retry) in the original mode. Team chat skips completed steps. On the dashboard retry failed prerequisites first. |

Under **업무 대시보드 → 업무와 결과** (Dashboard → Tasks and results), open a card to review its output and history or export Markdown or JSON. **전체 JSON 저장** exports the card list. Check requests and outputs for sensitive data before sharing.

The browser retains the latest **50 task cards** per origin, plus unfinished work, related project threads and sources referenced by held requests. One request may create several cards. Different addresses and ports have separate histories. Clearing site data removes history and held requests.

## Video Studio

For a first export, choose **팀 오피스 → 영상 제작 → 15초 시험 출력 · 720p** (Team office → Video production → 15-second test). Built-in mock graphics let you render all six scenes without source files. Choose **작업 기록 → 완성본 MP4 저장** (Activity → Save final MP4) when it finishes. On mobile, return to **오피스** (Office) if the menu is hidden.

![Video Studio showing the pixel office making-of preview, scene timeline, caption editor and export controls for the 1080p showreel](docs/images/studio-making-hd.png)

The fixed order is **SC2 game AI → Civil ATC research simulator → AI Training Lab → SKY LOG Class40 → Drone soccer simulator → Making the video in Offis**. The final scene replays actual frame counts and file sizes from the first five clips. The editor preview uses sample data. The pixel workers’ movements are staged.

| Export | Default timing | Silent H.264 MP4 |
| --- | --- | --- |
| 15-second test | Six scenes of 2.5 seconds each | 1280×720 · 24 fps |
| Standard 90-second cut | Six scenes of 15 seconds each | 1280×720 · 24 fps |
| 90-second 1080p showreel | 4-second opening, five 12-second introductions, 20-second making-of and 6-second ending | 1920×1080 · 30 fps |

- **Edit** a scene in the timeline. Adjust its duration (5–30 seconds) and captions (up to five cuts). The full runtime changes with your edits. **MP4 · 이미지 연결** accepts authorized MP4 files up to 256 MiB and PNG or JPEG images up to 16 MiB.
- **Save** the storyboard JSON, which keeps edits, source labels, start times and file checksums. Keep the original media separately and reconnect it when reopening the project. Save the MP4 and logs before reloading or completing another export, which replaces the manual download links.
- **If export is disabled**, open the local URL in a Chromium-based browser with WebCodecs H.264 encoding. Editing and preview remain available without an encoder. Check for missing media that needs to be reconnected.

### Request a video in team chat

Start a **새 요청** (New request) and use an explicit command. Video commands cannot be saved to the ordinary inbox.

| Command | Requirements and behavior |
| --- | --- |
| `/홍보영상` | Opens the manual 90-second storyboard in the regular app. This path requires five approved MP4 recordings even for a test. Use **영상 제작** for a trial with mock graphics. |
| `/자동영상 15초` · `/자동영상 90초` | Requires the [separate Linux production service](docs/video-studio/AUTOMATION.md). It captures registered sources or re-edits approved recordings, then provides a download after verification. |

The service requires separate configuration and approved inputs, which are not bundled in this repository. Work continues after the browser closes while the service is running. Select **이어서 제작** (Resume production) to restart a manually held job. Ordinary chat on this service uses simulation. On the regular app in live AI mode, a free-form request for a video may be billed as a text task.

[Automation setup and recovery](docs/video-studio/AUTOMATION.md) · [Source permissions](docs/video-studio/NOTICES.md) · [Editor audit](docs/video-studio/AUDIT.md) (Korean)

## Connect an AI provider

Live mode sends the request and relevant earlier outputs to your chosen provider. **API charges may apply.** The development server, preview server and installed desktop app include the local AI gateway. Serving only the static `dist/` directory leaves out the gateway.

1. For the web app, copy [`.env.example`](.env.example) to `.env` in the project root. In the installed app, edit `.env` under **앱 → AI 설정 파일 위치 열기** (App → Open AI settings folder).
2. Choose one provider and enter an enabled model ID and key. This example uses OpenAI.

   ```dotenv
   OFFIS_LLM_PROVIDER=openai
   OFFIS_LLM_MODEL=YOUR_MODEL_ID
   OPENAI_API_KEY=YOUR_API_KEY
   ```

   | Provider | `OFFIS_LLM_PROVIDER` | Key variable |
   | --- | --- | --- |
   | OpenAI | `openai` | `OPENAI_API_KEY` |
   | Anthropic Claude | `claude` | `ANTHROPIC_API_KEY` |
   | MiniMax | `minimax` | `MINIMAX_API_KEY` |

3. Restart the server or app. **업무 대시보드 → 업무 → 서버 설정 확인** (Dashboard → Tasks → Check server settings) only reads local configuration. The first live request tests the key and model.
4. Under **실행 모드** (Execution mode), select **실제 AI · API 사용량 발생** (Live AI · API usage). Check the mode beside the composer before sending a request in the office.

> [!WARNING]
> Keep keys in your local `.env`. Never prefix key variables with `VITE_`, paste keys into tasks or chat, or commit them.

| Live text workflow | Calls | Breakdown for a successful run without retries |
| --- | --- | --- |
| Direct assignment | 1 | One reply from the selected worker |
| Team chat | 4–7 | One plan, one to four contributions, one review and one final draft |
| Dashboard automatic assignment | 2–9 | One plan and one call per step |
| Group chat | 1 per reply | One more each time you choose **대화 정리** (Summarize chat) |

The gateway defaults to 4,096 output tokens per call, a 60-second timeout and three concurrent requests. Revisions, retries and requests sent before cancellation may incur charges.

## See AI Training Lab history

Offis never opens `results/training.db` in [ai-training-lab](../ai-training-lab) directly. When the Lab records a generation it also writes a summary of recent runs to `results/lab-status.json`; Offis reads only that file and lists it under **업무 대시보드 → 업무 → AI Training Lab 기록** (Dashboard → Tasks → AI Training Lab history). The panel cannot start, stop or change training.

1. Put `ai-training-lab` and this repository under the same parent folder.
2. Add the line below to `.env` (the `.env` in the AI settings folder for the installed app) and restart the server.

   ```dotenv
   OFFIS_LAB_STATUS=../ai-training-lab/results/lab-status.json
   ```

A relative path is resolved from the project folder in development and from the AI settings folder holding `.env` in the installed app. A path starting with `~/` is also accepted.

3. Run the Lab for at least one generation to create the file. If it is missing, the panel says why. **새로 읽기** (Read again) reloads it.

Offis does not write the Lab file, and the Lab only checks Offis's status API (`/api/offis/status`). Both communicate over 127.0.0.1 or localhost only.

## In-app commands

Use the command field at the bottom of **업무 대시보드** (Task dashboard).

| Command | Action |
| --- | --- |
| `/chart`, `/perf` | Show statistics and display performance |
| `/audit`, `/logs`, `/logs error`, `/logs save` | Inspect current-window history, view log summaries and recent errors, or save logs |
| `/profile` | Show AI and GitHub request timings |
| `/scan owner/repo 123` | Flag added lines in a GitHub pull request using text patterns |
| `/github owner/repo 123` | Request a review draft using the PR title, author, description and first 3,000 characters of the diff |

Replace `owner/repo` and `123` with the repository and PR number. Both PR commands **contact GitHub even in simulation**. In live mode, `/github` sends review material to the AI provider. Check `/scan` findings manually.

## Development and tests

After [setup](#quick-start), run the following from the project root. Unit tests use mock AI responses.

```bash
npm test
npm run build
npm run preview
```

Open <http://127.0.0.1:4173> to check the build. For the optional checks below, leave the preview server running and use **a second terminal**. These checks use Python 3.11+, Python Playwright, Chromium and Korean fonts. Video checks also require FFmpeg and ffprobe.

Run `npm audit --package-lock-only --include=dev` to check dependencies including development tools. The [package overrides](package.json) apply only to dependencies of the Electron packaging tool `app-builder-lib` 26. The `node-gyp` upgrade keeps header extraction compatible with `tar` 8.

<details>
<summary>Desktop and mobile UI checks and video export tests</summary>

```bash
python3 -B scripts/check-team-office.py 4173
python3 -B scripts/check-project-chat.py 4173
python3 -B scripts/check-held-requests.py 4173
python3 -B scripts/check-video-studio.py 4173
python3 -I -B scripts/auto/test_auto.py -v
python3 -B scripts/test-video-verifier.py -v
```

These commands render an MP4 with mock graphics and verify clip order, frames and activity records. The renderer creates `./out/short`. For each subsequent run, use the same new directory name in all three commands.

```bash
python3 -B scripts/render-video.py ./out/short --port 4173 --test
python3 -B scripts/verify-video.py ./out/short
python3 -B scripts/check-video-project.py ./out/short
```

</details>

| Code | Responsibility |
| --- | --- |
| [Roles](src/agent/) · [UI](src/ui/) · [Orchestrator](src/core/Orchestrator.ts) | Worker directory, assignment, progress and results |
| [Video Studio](src/video/) · [Automation](scripts/auto/) | Browser editing and encoding, optional local production service |
| [AI gateway](server/llm-gateway.mjs) · [Electron](electron/) | Provider requests and desktop app |
| [Documentation](docs/) · [Checks](scripts/) | [Quick start](docs/QUICKSTART.md), feature tests and operations notes |

## Planned work

Generated documents and code are drafts for review. Offis does not automatically run or test generated code, change user files, apply changes on GitHub or deploy them. Dashboard demos, placement, runners, debates and load tests are simulations. MyClaw skills, integrations and schedules in the directory are reference information.

Future work includes organizing task history by project, adding scoped file access and web search, and providing a review step before running code or applying changes.

## License

[MIT](LICENSE) · Check publication and reuse rights for external footage and images separately.
