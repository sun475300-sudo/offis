# Claude Code 인수인계 — 2026-12-25

클라우드 작업 공간에서 하던 일을 개발 PC의 Claude Code가 이어받기 위한 문서다. 끝낸 일은 "이어서 할 일"에서 지우고, 모두 끝나면 이 파일도 지운다.

## 현재 상태

- `main`에서 작업한다. 멈춰 있던 PR 13~18을 합친 [PR 19](https://github.com/sun475300-sudo/offis/pull/19)를 2026-12-24에 병합했다.
- [PR 22](https://github.com/sun475300-sudo/offis/pull/22)에서 Windows 설치 파일을 확인했다. GitHub의 Windows에서 만들고 설치해 첫 실행, 설정 파일, 업무 실행, 중복 실행, 기록 복원이 모두 통과했다. 앱을 두 번 실행하면 뜨던 오류 창도 고쳤다.
- AI 응답은 같은 형식의 가짜 서버로만 확인했다. 실제 유료 AI에 연결한 적은 없다.
- Electron 42부터 그래픽 가속이 없는 Linux에서는 화면이 시작되지 않는다. Windows는 그래픽 카드가 없어도 실행된다.

## 이어서 할 일

위에서부터 중요한 순서다.

1. **브랜치 지우기(사용자가 승인함).** 클라우드에서는 삭제가 거부돼 남아 있다. 모두 `main`에 들어 있다.

   ```powershell
   git push origin --delete claude/audit-and-coverage claude/bug-sweep-round-2 claude/consolidated-all claude/gpu-acceleration claude/gpu-acceleration-round2 claude/logic-audit-fixes codex/offis-real-workflow-20261207 integrate/resume-20261224
   ```

2. **실제 AI로 한 번 실행.** 설정 파일에 제공사, 모델, 키를 넣고 계획, 단계별 결과, 재시도를 확인한다. 키는 사용자가 직접 입력한다.
3. **README의 [이어갈 작업](../README.md#이어갈-작업).** 프로젝트별 기록 보관, 실제 도구 연결, GitHub 적용 흐름, 실제 시험 실행기는 아직 시작하지 않았다. 새 기능이므로 순서를 사용자와 정하고 시작한다.

## 주의할 점

- API 키 이름 앞에 `VITE_`를 붙이지 않는다. 붙이면 브라우저 코드에 키가 들어간다.
- 설치한 앱은 `127.0.0.1:43180`으로 화면을 연다. 이 주소가 바뀌면 저장된 업무 기록이 보이지 않으므로 포트를 바꾸지 않는다.
- 업무 기록은 최근 50건만 남는다.

## 시험

```powershell
npm ci
npm test
npm run build
```
