# Offis: AI 직원들이 일하는 픽셀 사무실

**한국어** | [English](README.en.md)

[![자동 시험](https://github.com/sun475300-sudo/offis/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/sun475300-sudo/offis/actions/workflows/ci.yml)

업무를 글로 부탁하면 **여러 AI 직원이 나누어 맡아 글이나 코드 초안을 만들어 주는 프로그램**입니다. 직원들이 일하는 모습은 픽셀 그림으로 된 사무실에서 볼 수 있습니다.

![Offis 실행 화면. 가운데는 직원들이 있는 사무실, 오른쪽은 업무를 부탁하는 곳](docs/images/office.png)

## 어떻게 일하나요?

![업무가 처리되는 순서](docs/images/how-it-works-ko.svg)

예를 들어 "동아리 모집 안내문을 써 줘"라고 적으면 기획 담당이 내용을 정리하고, 다음 직원이 초안을 쓰고, 검토 담당이 빠진 것을 확인합니다.

## 바로 해 보기

처음에는 **체험 모드**로 열립니다. AI 키가 필요 없고 비용도 들지 않습니다. 준비물은 [Git](https://git-scm.com/downloads)과 [Node.js 24](https://nodejs.org/ko/download)입니다(22.12 이상도 됩니다).

1. 터미널(Windows는 명령 프롬프트)을 열고 한 줄씩 입력합니다.

   ```bash
   git clone https://github.com/sun475300-sudo/offis.git
   cd offis
   npm ci
   npm run dev
   ```

2. 브라우저에서 <http://127.0.0.1:3000> 을 엽니다.
3. 오른쪽 **어떤 결과가 필요한가요?** 칸에 부탁할 일을 적고 **업무 시작**을 누릅니다.
4. 아래로 내려 **업무와 결과**에서 직원별 결과를 봅니다. Markdown이나 JSON 파일로 저장할 수 있습니다.

<img src="docs/images/result.png" alt="업무 결과 화면. 체험 모드라서 예시라는 표시가 붙어 있음" width="370">

체험 모드의 결과는 정해진 예시입니다. 끝낼 때는 터미널에서 `Ctrl+C`를 누릅니다.

## 직원들과 대화하기 (단톡방)

<img src="docs/images/group-chat.png" alt="왼쪽 단톡방에서 직원을 부르고 답을 받은 화면" width="640">

채팅창에 `@`로 직원을 부르면 앞 대화를 보고 차례로 답합니다. 직원끼리도 서로 부를 수 있습니다.

| 입력 예 | 답하는 직원 |
|---|---|
| `@all 안녕` | 역할별 대표 5명 |
| `@기획 일정 어때?` | 기획 담당 |
| `@김철수 확인해 줘` | 이름이 같은 직원 |

`@` 없이 쓰면 새 업무로 등록됩니다. 메시지 하나에 답은 최대 8번(직원당 2번)이고, **대화 정리**와 **중단** 버튼이 있습니다. 대화는 저장되지 않아 새로고침하면 사라집니다. 채팅창은 화면 폭이 860픽셀 이하인 휴대폰 등에서는 보이지 않습니다.

체험 모드의 답은 정해진 예시입니다. 실제 AI 모드에서는 답변 하나와 대화 정리 한 번마다 AI를 한 번씩 부르므로 비용이 나올 수 있습니다.

## 실제 AI 연결하기

OpenAI, Claude, MiniMax 중 하나의 API 키가 필요하고, **이용료가 나올 수 있습니다.**

1. `.env.example` 파일을 복사해 이름을 `.env`로 바꿉니다.
2. `.env`에 회사 이름, 모델 이름, 키를 적습니다.

   ```dotenv
   OFFIS_LLM_PROVIDER=openai
   OFFIS_LLM_MODEL=사용할_모델_ID
   OPENAI_API_KEY=내_API_키
   ```

   | `OFFIS_LLM_PROVIDER` 값 | 키를 적는 곳 |
   |---|---|
   | `openai` | `OPENAI_API_KEY` |
   | `claude` | `ANTHROPIC_API_KEY` |
   | `minimax` | `MINIMAX_API_KEY` |

3. 프로그램을 껐다 켜고 **서버 설정 확인**을 누릅니다. 키를 적었는지만 확인하며, 맞는 키인지는 첫 업무를 실행해야 알 수 있습니다.
4. 실행 모드를 **실제 AI**로 바꾸고 업무를 시작합니다.

> [!WARNING]
> 키는 `.env`에만 적으세요. 업무 입력 칸이나 GitHub에 올리면 다른 사람이 쓸 수 있습니다. `.env`는 GitHub에 올라가지 않도록 설정되어 있습니다.

업무를 나눌 때와 단계마다 AI를 한 번씩 부릅니다. 한 번의 답은 기본 4,096토큰(AI가 글을 세는 단위)까지, 기다리는 시간은 60초까지입니다. 도중에 취소해도 이미 보낸 요청의 비용은 나올 수 있습니다.

## 할 수 있는 일과 없는 일

| 할 수 있는 일 | 아직 할 수 없는 일 |
|---|---|
| 보고서, 안내문, 코드 초안 쓰기와 검토 | 만든 코드를 실행하거나 GitHub에 적용하기 |
| 진행 중인 업무 취소, 실패한 업무 재시도 | 인터넷 검색, 내 컴퓨터의 파일 읽기와 수정 |
| 최근 업무 50건을 브라우저에 보관 | 프로젝트별로 기록 나누기 |

`시연`과 `배치` 탭, 러너, 토론, 부하 시험은 화면으로 보여 주는 시뮬레이션이며 실제 작업 결과가 아닙니다.

화면 아래 명령 칸에서 쓸 수 있는 기능도 있습니다.

| 명령 | 하는 일 |
|---|---|
| `/chart` | 통계 차트 |
| `/audit`, `/logs` | 작업 이력, 실행 기록 |
| `/perf`, `/profile` | 화면 성능, AI 호출에 걸린 시간 |
| `/scan 소유자/저장소 번호` | GitHub 변경 제안(PR)에서 위험해 보이는 줄 찾기. 정해진 문자열로 찾으므로 직접 확인해야 합니다. |

## 컴퓨터 프로그램으로 쓰기

브라우저 대신 설치형 프로그램으로도 쓸 수 있습니다. 설치 파일을 받거나 만드는 방법은 [데스크톱 앱 안내](docs/ELECTRON_GUIDE.md)에 있습니다.

## 폴더 안내

| 위치 | 내용 |
|---|---|
| [`src/`](src/) | 화면과 업무 처리. 핵심은 [`Orchestrator.ts`](src/core/Orchestrator.ts) |
| [`server/`](server/) | API 키를 읽고 AI에 요청하는 부분 |
| [`electron/`](electron/) | 설치형 프로그램 |
| [`scripts/`](scripts/) | 설치형 프로그램 자동 확인 |
| [`docs/`](docs/) | [실행 안내](docs/QUICKSTART.md), [인수인계](docs/handover-claude-code.md), 설계 문서 |
| [`.claude/`](.claude/), [`manus_skills/`](manus_skills/) | Claude Code와 Manus용 역할·작업 지시문. 앱 실행에는 쓰지 않습니다. |

[운영 가이드](docs/OPERATIONS.md)는 예전 설계 시나리오입니다. 지금 되는 기능은 이 README를 기준으로 봐 주세요.

## 개발하는 사람을 위한 확인 방법

```bash
npm test
npm run build
npm run preview
```

마지막 명령은 완성된 화면을 <http://127.0.0.1:4173> 에서 보여 줍니다. 자동 시험은 가짜 AI 응답을 씁니다. 유료 AI에 실제로 연결한 시험은 아직 하지 않았습니다.

## 이어갈 작업

- 업무 기록을 프로젝트별로 보관하기
- 검색과 파일 읽기 도구를 연결하고 사용 기록 남기기
- 변경안을 검토한 뒤 GitHub에 적용하기
- 실제 시험을 돌리는 실행기 연결하기

## 라이선스

[MIT](LICENSE)
