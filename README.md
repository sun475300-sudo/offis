# Offis — AI 직원 업무 공간

기존 픽셀 사무실을 유지하면서, 요청을 역할별 작업으로 나누고 **실제 응답을 산출물로 받는 흐름**을 연결한 개발 버전입니다.

## 현재 구현

| 기능 | 동작 |
|---|---|
| 업무 요청 | 자연어 요청을 최대 8개 단계로 분해 |
| 역할별 처리 | 기획·작성·검토 등 기존 역할을 사용해 텍스트/코드 초안 생성 |
| 결과 전달 | 선행 작업의 실제 본문을 다음 작업의 입력에 포함 |
| 완료 조건 | 응답 본문이 성공적으로 저장되어야 완료; 애니메이션 시간과 분리 |
| 결과 확인 | 업무별 상태, 담당, 실행 모드, 본문, 오류, 소요시간 |
| 내보내기 | Markdown / JSON 다운로드 |
| 중단·재시도 | 진행 작업 취소 및 실패 작업 수동 재시도 |
| API 연결 | 로컬 Node 서버에서 공급자 호출; 키는 브라우저에 전달하지 않음 |
| 체험 모드 | 키 없이 고정된 예시 흐름 확인; 실제 AI 산출물과 구분 |

**지원 범위:** 텍스트 분석, 보고서·문서·코드 초안 생성 및 검토입니다. 모델이 생성한 코드가 자동으로 실행되거나 GitHub에 적용되지는 않습니다. 검색·파일 수정·배포·외부 컴퓨터 시험 도구는 이 작업 실행기에 연결되어 있지 않습니다.

## 바로 실행

Node.js 22.12 이상 또는 24 환경에서:

```bash
npm ci
npm run dev
```

브라우저에서 **http://127.0.0.1:3000** 을 엽니다. 처음에는 체험 모드이며 API 비용이 발생하지 않습니다.

업무 입력 예:

```text
드론축구 경기 분석 프로그램의 개발 요구사항 초안을 작성하고,
필수 기능과 시험 기준을 표로 정리한 뒤 누락된 항목을 검토해줘.
확인되지 않은 경기 결과는 만들지 마.
```

체험 결과에는 예시라는 표시가 붙습니다. 실제 생성은 아래 설정 후 화면에서 실제 AI 모드를 선택해야 합니다.

## 실제 AI 연결

1. `.env.example`을 `.env`로 복사합니다.
2. 공급자, 계정에서 사용할 수 있는 모델 ID, 해당 공급자의 키를 설정합니다.
3. 서버를 다시 시작하고 화면의 설정 확인 버튼을 누릅니다.
4. 실제 AI 모드를 선택하고 업무를 제출합니다.

예시 설정 형식:

```dotenv
OFFIS_LLM_PROVIDER=openai
OFFIS_LLM_MODEL=YOUR_ENABLED_MODEL_ID
OPENAI_API_KEY=YOUR_LOCAL_API_KEY
```

| 공급자 값 | 키 환경변수 |
|---|---|
| `openai` | `OPENAI_API_KEY` |
| `claude` | `ANTHROPIC_API_KEY` |
| `minimax` | `MINIMAX_API_KEY` |

키를 채팅·업무 입력란·GitHub에 붙여 넣지 마세요. **`VITE_` 접두사가 붙은 키 설정은 사용하지 않습니다.** `.env`는 Git에서 제외됩니다. 설정 확인은 키·모델의 존재만 확인하며, 유효성·잔액·실제 연결 성공을 보증하지 않습니다.

실제 모드는 공급자 이용료가 발생할 수 있습니다. 작업 분해와 단계별 생성이 각각 API 요청이며, 자동 재시도는 하지 않습니다. 기본 출력 한도는 호출당 4,096토큰이고 서버 요청 제한 시간은 60초입니다. 도중에 취소해도 이미 처리된 요청의 비용까지 취소되는 것은 아닙니다.

## 검증

```bash
npm test
npm run build
npm run preview
```

빌드 미리보기: **http://127.0.0.1:4173**. 로컬 API는 dev/preview 서버에 포함됩니다.

- `npm test`: 실제 프로그램 로직을 검증하는 Vitest 단위·통합 테스트.
- API 관련 자동 테스트: 외부 응답을 고정한 로컬 검증. 유료 공급자의 실제 응답 품질·연결 성공 검증과는 별개입니다.
- 화면의 기존 러너·부하·토론 기능: 별도로 표시된 시뮬레이션. 실제 장비나 CI 성적이 아닙니다.
- Windows 설치형 Electron의 `file://` 실행에는 로컬 API 서버가 포함되지 않습니다. 이번 버전의 실제 AI 기능은 `npm run dev` 또는 `npm run preview`에서 사용하세요.

## 주요 코드

| 경로 | 역할 |
|---|---|
| `src/core/Orchestrator.ts` | 업무 분해·배정·순차 실행·취소·재시도 |
| `src/services/TaskService.ts` | 업무 상태·결과·오류 관리 |
| `src/services/LLMService.ts` | 체험/실모드 구분, 응답·계획 검증 |
| `server/llm-gateway.mjs` | 서버 API 키, 공급자 요청, 시간 제한 |
| `src/ui/TaskWorkspace.ts` | 입력·실행 모드·업무 카드·내보내기 |
| `src/agent/Agent.ts` | 실행 상태를 표현하는 픽셀 직원 |

## 이어갈 작업

- 작업·산출물의 재시작 후 복원과 프로젝트별 보관
- 실제 검색/파일 읽기 도구 연결 및 도구 실행 이력
- 변경안을 검토한 뒤 적용하는 GitHub 작업 흐름
- 실제 테스트 프로세스와 연결된 실행기
- Windows 앱에 로컬 API 서버 묶기

완료 판정은 각 기능의 실제 실행 기록을 기준으로 합니다. 기존 소개 문서에 있는 자동 배포·코드 수정·영상 추출은 구현 완료 기능으로 해석하지 마세요.

## API 참고 문서

- [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat)
- [Anthropic Messages](https://platform.claude.com/docs/en/api/messages)
- [MiniMax Text Generation](https://platform.minimax.io/docs/api-reference/text-post)

작성자: sun475300-sudo
