# offis 작업 지침

픽셀 사무실 화면에서 업무를 나누어 AI에 맡기는 TypeScript 앱이다. 처음이면 [README](README.md)와 [인수인계](docs/handover-claude-code.md)를 먼저 읽는다.

## 구조

- `src/`: 화면과 업무 처리. 시험은 `src/__tests__/`
- `server/`: API 키를 읽고 AI에 요청하는 로컬 서버. 시험은 `server/__tests__/`
- `electron/`: 설치형 앱
- `scripts/`: 확인 도구
- `docs/`: 문서와 그림. 새 문서는 최상위가 아니라 여기에 둔다.

## 안전 규칙

1. 파일 삭제, 큰 구조 변경, 외부 모듈 제거는 목록(Before, After)을 먼저 보여 주고 승인받는다.
2. `git push -f`, `git reset --hard`처럼 기록을 없애는 명령을 쓰지 않는다. 파일은 `git mv`로 옮긴다.
3. 병합되지 않은 브랜치는 `archive/<브랜치명>` 태그를 만들고 SHA를 확인한 뒤 지운다.
4. 파일을 옮기면 `import`, 상대 경로, 빌드 설정, 문서 링크를 함께 고친다.
5. `.env`, API 키, 토큰, 인증서를 커밋하지 않는다. 키 이름에 `VITE_`를 붙이지 않는다.
6. 연결되지 않은 모듈은 [연결 가능 / 삭제 대상] 표로 승인받고 5~10개씩 처리한다.

## 확인과 커밋

- 바꾼 뒤 `npm test`와 `npm run build`를 실행한다.
- 커밋 메시지는 `<타입>: <변경 요약>`으로 쓴다. 예: `docs: README 실행 안내 수정`
- README를 바꾸면 `README.en.md`도 함께 바꾼다.
- `_old`, `_copy`, `test2` 같은 임시 이름을 남기지 않는다.
