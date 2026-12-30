# Offis Video Studio 변경안과 시험 결과

> 이 문서는 720p 초판의 시험 기록이다. 현재 실행 방법과 변경 사항은 [v1.1 검수 보고서](AUDIT.md)에 있다.

## 1. 시험 개요

목표는 별도 작업 폴더에서 공개 가능한 영상을 콘티로 편집하고, AI나 서버 없이도 실제 MP4를 만드는 것이다. 기준은 Offis `663066856cad1eb8e575372894ffcc4906ea6900`이다. 원본의 작업 브랜치와 기존 수정 내역은 유지했다. 독립 복제본에서 원격을 제거하고 `video-studio` 브랜치로 작업했다. 변경안은 새 파일과 복제본의 `src/main.ts` 두 줄로 구성된다.

기존 `TeamOffice`의 메뉴와 `setupTeamOffice` 초기화 시점, `EventBus`의 업무 상태 변경, `TaskInfo`와 `TaskStatus`, `agentPortrait`를 확인했다. 앱 준비 후 ‘영상 제작’ 버튼을 추가하고 클릭 시 편집기를 불러온다. 회사 자료나 대화가 섞이지 않도록 기존 업무 이벤트 원문은 구독하지 않는다. 스튜디오의 출력 단계만 별도 메모리 기록에 남기며 기존 상태 열거형과 픽셀 초상을 재사용한다. 기존 채팅, 팀 업무, 사용자 대기 지시, 서버, LLM 경로에는 변경이 없다. 원래 API의 루프백·Origin 제한, 본문 128 KiB, 60초 제한, 동시 요청 3개를 유지한다.

실행 환경은 Linux, Node 24.22.3, npm 11.19.1, Python 3.12.14, Playwright 1.62.0, Chromium 156.0.8078.79, FFmpeg와 ffprobe 7.1.5다. 준비된 도구 및 기존 의존성 사본을 사용했다. 자동화 시험의 색상 영상 생성에 FFmpeg의 libx264 인코더를 썼다. 신규 설치, 모델 추론·학습, 유료 API, 계정 연결, 배포, 푸시, 병합을 수행하지 않았다.

### 산출물 안내

- `recorded/portfolio.mp4`는 실행 녹화 3개와 모의 그래픽 2개, 실제 출력 기록을 재생한 메이킹으로 구성한 90초 본편이다. `short/portfolio.mp4`는 같은 순서의 15초 시험판이다. 두 폴더에는 장면별 MP4, 콘티, 작업 기록과 편집기 화면도 있다.
- `Studio-tour.mp4`는 스튜디오 사용과 시험 출력을 별도 실행하여 촬영한 31초 화면 녹화다. 스튜디오 내부만 238회 캡처해 실제 대기 시간을 줄이고 24fps로 편집했다. 1280×800, 무음, 744프레임이다. `logs/ui-tour-record.json`은 이 별도 실행 기록이므로 시험판 파일 크기와 처리 시간에 차이가 있다.
- `recordings/`에 편집 입력으로 쓴 3개 무음 MP4가 있다. [촬영 근거와 라이선스](NOTICES.md), [90초 콘티](STORYBOARD.md), [제작자 조사와 적용 사항](CREATOR-REVIEW.md)을 함께 읽을 수 있다.
- 패치 파일과 `logs/`의 명령별 결과는 배포 자료 묶음에 들어 있다. 원본 프로젝트 파일, 외부 프로젝트 코드, 인증 정보 및 작업 데이터는 묶음에 넣지 않았다.

## 2. 시험 항목별 결과 요약

| 번호 | 항목과 명령 | 기준 | 실측 결과 | 판정 |
| --- | --- | --- | --- | --- |
| 1 | 기준 사본에서 `npm test` | 기존 회귀와 신규 19개 | 21개 파일 329개 성공 | 통과 |
| 2 | 기존 미커밋 26건을 포함한 사본에서 `npm test` | 전체 회귀 | 22개 파일 350개 성공 | 통과 |
| 3 | 두 사본 각각 `npm run build` | TypeScript 검사와 Vite 빌드 | 두 빌드 종료 코드 0 | 통과 |
| 4 | `python scripts/check-video-studio.py 4275` | 데스크톱, 구간 편집, 미지원 환경, 모바일 2종 | 1280×800 세 시나리오 및 390×844, 320×660 통과 | 통과 |
| 5 | `python scripts/check-team-office.py 4276` | 기존 변경 포함 사본에서 업무 중단, 큐, 역할 선택, 모바일 | 4개 성공 | 통과 |
| 6 | `python scripts/check-project-chat.py 4276` | 팀 채팅과 모의 응답 | 2개 성공 | 통과 |
| 7 | `python scripts/check-held-requests.py 4276` | 모바일, 인계, 저장 실패, Web Locks 및 IndexedDB 경합 | 5개 성공 | 통과 |
| 8 | `python scripts/test-video-verifier.py -v` | 잘못된 파일, 출처 누락, 정보 과다, 단계 오류 거부 | 3개 성공 | 통과 |
| 9 | 기본 콘티 15초 출력 및 검증 | 연결 파일 없이 360프레임 | 모의 소개 5개와 메이킹 1개 및 합본 검증 | 통과 |
| 10 | 녹화 3개 연결 후 15초 출력 및 검증 | 2.5초씩 여섯 장면 | 360프레임, 6,643,867바이트 | 통과 |
| 11 | 녹화 3개 연결 후 90초 출력 및 검증 | 15초씩 여섯 장면 | 2,160프레임, 27,039,882바이트 | 통과 |
| 12 | `git diff --check HEAD` 및 `git apply --check` | 기준 커밋, 미커밋 변경 사본 모두 적용 | 공백 오류 없음, 두 사본에 적용 성공 | 통과 |

브라우저 시험에서는 일회용 프로필을 사용했다. 스튜디오 자동화는 로컬 정적 파일 GET만 허용하고 상태 조회는 미설정 응답을 반환했다. 예상하지 않은 API, 외부 HTTP 요청, 쓰기 요청은 차단하고 검사한다. WebSocket과 서비스 워커도 차단했다. 팀 채팅 테스트의 모델 응답은 모의 응답이다. 실제 API 성능은 측정하지 않았다.

### 단계별 변경 파일

| 단계 | 파일 | 변경 내용 |
| --- | --- | --- |
| 콘티와 근거 | `docs/video-studio/{STORYBOARD.md,recorded.json,NOTICES.md,CREATOR-REVIEW.md,REPORT.md}` | 최초 콘티, 녹화 편집판, 사용 조건, 영상 조사와 검증 |
| 진입과 편집 | `src/main.ts`, `src/video/{Menu,Layout,Studio}.ts`, `src/video/studio.css` | 메뉴, 모달, 키보드, 타임라인, 자막과 길이, 로컬 출력 이력 |
| 데이터와 녹화 | `src/video/{Storyboard,Recording}.ts` | 고정 순서, 입력 검증, 시각 매핑, 출처 구분, MP4 읽기 및 구간 지정 |
| 장면 제작 | `src/video/{Frames,Strategy,Training,Flight,Drone,PixelReplay}.ts` | 5개 소개 화면, 소재 고지, 프레임별 애니메이션, 출력을 재생하는 사무실 |
| 인코딩 | `src/video/{Production,Encoder,Mp4}.ts` | 작업 단계, 취소, H.264 인코딩, 프레임 순서 검사, MP4 연결 |
| 회귀와 검증 | `src/__tests__/VideoStudio.test.ts`, `scripts/{render-video,verify-video,check-video-studio,test-video-verifier}.py` | 자동화된 출력과 다운로드, 재생 검증, 오류·경합·모바일 회귀 |

## 3. 이슈 및 특이사항 분석

- **길이 오차** 초기 시험에서 장면에 3초씩 배정해 총 18초가 됐다. ffprobe로 발견해 24fps 기준 60프레임씩 배정했고, 360프레임과 2,160프레임의 경계를 회귀 테스트에 넣었다.
- **구간 오류** 잘못된 시작 시각을 입력한 뒤 장면을 바꾸면 이전 구간으로 되돌아가던 문제를 수정했다. 비어 있는 값, 음수, 범위와 0.1초 단위 오류를 차단한다. 빠른 탐색 중에는 마지막 지정 시각을 재확인한다. 빨간색과 파란색 구간이 있는 별도 시험 파일로 마지막 미리보기와 썸네일을 검사했다.
- **출력 중 오류** 중복 실행을 막고 취소 시 부분 MP4를 완성본으로 제공하지 않는다. 전체 로그는 취소와 실패를 구분한다. 취소 당시 단계는 기존 상태 열거형의 `failed`로 종료된다. 다시 실행하면 첫 장면부터 만든다. 프레임 누락·초과, 인코더 오류, 서로 다른 AVC 설정도 실패 처리한다.
- **성능과 지원** H.264를 지원하는 WebCodecs 구현과 보안 컨텍스트가 필요하다. 미지원 시 편집과 미리보기만 가능하다. 녹화본을 프레임마다 탐색해 키프레임 간격이 긴 입력이나 CPU 부하가 높은 환경에서는 영상 길이보다 오래 걸린다. 본편은 이번 병렬 테스트 중 366.947초가 걸렸다. 이 중 약 274초가 키프레임 2개인 ATC 입력을 읽고 인코딩하는 단계에 쓰였다. 길이가 긴 영상에는 키프레임 간격을 줄여 준비하는 편이 유리하다. 한 번의 출력에는 영상 전체를 담을 메모리가 필요하다. 실제 모바일 기기, Safari와 Electron 패키지에서는 검증하지 않았다. 기존 Vite 설정의 향후 `__dirname` 호환 경고가 빌드와 테스트에 남아 있다.
- **출처와 검수** 세 녹화본 중 ATC는 웹 시뮬레이터를 실행했고, SC2와 Training Lab은 공개된 일부 코드를 시험 화면과 함께 실행했다. 미확보 두 장면은 모의 소재다. 자막 필터가 모든 개인정보를 식별하지는 못한다. 영상 픽셀의 개인정보 검사, 자동 블러, 권리 판정 기능은 없다.
- **조사 한계** YouTube 재생 화면과 전체 자막에 접근할 수 없었다. 제공 링크 및 같은 제작자의 네 편에서 공개된 설명과 목차 일부를 대조했다. 제목에 언급된 성능이나 게임 결과는 독립 검증하지 못했다.
- **다음 작업** 공개를 허가받은 원본 영상이 준비되면 각 장면에서 교체하고 자막과 출처를 함께 검토한다. SC2 경기, Training Lab 전체 앱, SKY LOG 실행본, Windows 드론축구 화면이 해당된다. 배경음과 음성, 자동 업로드, 계정 연동은 구현하지 않았다.

## 4. 실행 및 재현

기존 파일을 보존하려면 별도 복제본을 준비한다. 아래 명령은 기준 저장소와 동급의 의존성이 이미 준비된 환경을 전제한다. 자료 묶음의 압축을 풀고 `BUNDLE`에 해당 절대 경로를 지정한다. 원본 저장소에서는 읽기 명령만 사용한다.

```bash
git clone --no-hardlinks --no-checkout /path/to/offis offis-studio-review
cd offis-studio-review
git switch -c video-studio 663066856cad1eb8e575372894ffcc4906ea6900
git apply --check "$BUNDLE/offis-video-studio.patch"
git apply "$BUNDLE/offis-video-studio.patch"
cp -a /path/to/offis/node_modules ./
npm test
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

일반 사용자는 브라우저에서 `http://127.0.0.1:4173/`을 열고 팀 오피스의 **영상 제작**을 선택한다.

1. 장면은 정해진 순서를 유지한다. 타임라인에서 장면을 선택해 한 줄 자막과 길이 5–30초를 편집한다. 녹화 없이 열면 처음 다섯 장면에 모의 그래픽이 나온다.
2. 실행판은 **콘티 열기**로 `docs/video-studio/recorded.json`을 불러온다. 1·2·3번에 `recordings/sc2.mp4`, `atc.mp4`, `lab.mp4`를 각각 연결한다. 출처는 순서대로 ‘모듈 실행 · 모의 입력’, ‘공개 데모 실행’, ‘모듈 실행 · 모의 입력’을 선택하고 2번의 시작 시각을 2초로 설정한다. 나머지 시작 시각은 0초다. 공개 사용 권한이 있는 무음 또는 음성 포함 MP4만 선택한다. 5초 이상, 256 MiB 이내 파일을 지원하며 음성은 제외한다.
3. **15초 시험 출력**이나 **90초 MP4 만들기**를 누른다. 콘티 길이를 바꾸면 본편 버튼의 길이도 바뀐다. 출력 전 메이킹 표시는 예시다. 실제 출력은 앞의 다섯 클립을 먼저 완료하고 메이킹을 만든 다음 여섯 클립의 압축 표본을 순서대로 연결한다.
4. 작업 기록에서 완성본, 각 장면과 기록 JSON을 저장한다. 최근 6개 실행 기록은 해당 탭에만 남고 영상 링크는 가장 최근 실행에만 제공한다. 새 출력이나 새로고침 전에 저장한다. 콘티 JSON은 자막과 길이만 보관하므로 파일, 출처 종류와 시작 시각은 다시 설정한다.

다른 터미널에서 프로그램을 자동으로 조작해 재현할 수 있다. 명령마다 새 출력 폴더를 사용한다. `--approved-mp4`는 사용 권한을 확인한 파일을 지정한다는 명시적 선택이다. 권한을 검토하지 않은 영상에는 사용하지 않는다.

```bash
python scripts/check-video-studio.py 4173
python scripts/test-video-verifier.py -v
python scripts/render-video.py out/mock --port 4173 --test
python scripts/verify-video.py out/mock
python scripts/render-video.py out/recorded --port 4173 \
  --board docs/video-studio/recorded.json \
  --approved-mp4 1 module "$BUNDLE/recordings/sc2.mp4" \
  --approved-mp4 2 demo "$BUNDLE/recordings/atc.mp4" --trim 2 2 \
  --approved-mp4 3 module "$BUNDLE/recordings/lab.mp4"
python scripts/verify-video.py out/recorded
```

실행판을 15초로 만들려면 마지막 출력 명령의 폴더를 `out/short`로 바꾸고 `--test`를 더한다. `python scripts/verify-video.py out/short`로 확인한다. 검증기는 14개 이벤트, 출처, 파일 크기, 타임스탬프, 1280×720, 24fps, H.264 단일 트랙, 각 영상의 전체 디코딩과 클립별 압축 패킷의 SHA-256 순서를 확인한다. 권리 여부와 장면 내용은 사람이 별도로 검토해야 한다.
