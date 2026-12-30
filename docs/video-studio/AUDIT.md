# Offis Video Studio v1.1 검수 보고서

## 1. 시험 개요

첨부 문서 01의 콘티, 02의 상세 설계, 03의 인수 기준, 04의 작업 범위를 사용자 요청과 대조했다. 기존 720p 작업본은 유지하고 별도 사본에서 오류를 재현한 뒤 수정했다. 지정한 Project Audit Repair 도구가 이 세션에 없어 Git 비교, TypeScript, Vitest, Playwright, FFmpeg와 ffprobe로 직접 확인했다. 원본 저장소와 기존 변경안은 모두 보존했다.

- 기준 커밋은 `663066856cad1eb8e575372894ffcc4906ea6900`이다. 기존 26개 파일 패치를 다시 적용한 사본과 미커밋 26건을 포함한 별도 사본을 사용했다. 두 26건은 서로 다른 변경 집합이다.
- 네 문서는 설계·검수 자료로 사용했다. 예약 작업과 외부 협업 도구를 실행하지 않았다. 모델 추론, 유료 API, 신규 설치, 계정 연결, 외부 전송, 배포, 커밋, 푸시 및 병합은 수행하지 않았다.
- 기존 Orchestrator의 업무·대화 본문은 가져오지 않는다. 영상 제작은 로컬 전용 처리 흐름에서 동작한다. API의 루프백 및 Origin 제약, 요청 본문 128 KiB, 동시 요청 3개, 60초 제한을 유지했다.
- 개발 환경은 Linux, Node 24.22.3, Python 3.12.14, Chromium 156, Playwright 1.62, FFmpeg와 ffprobe 7.1.5다. 미디어 시험 도구는 Python 3.11 이상을 사용한다.

## 2. 산출물과 콘티

쇼릴은 무음 H.264 MP4, 1920×1080, 30fps다. 6개 프로젝트는 순서를 고정한다. 장면 내부 자막 컷을 추가·삭제·이동할 수 있다. 4초 오프닝과 6초 엔딩은 별도 클립이다. 기획서에 명시된 개발자 이름과 공개 GitHub 주소만 타이틀에 넣었다.

| 구간 | 프로젝트와 프레임 수 | 실제 사용한 소재와 공개 범위 |
| --- | --- | --- |
| 00–04초 | 오프닝 120 | BUILT BY OFFIS, 개발자 이름, 독립 제작한 여섯 아이콘 |
| 04–16초 | SC2 게임 AI 360 | 기존 공개 봇 이동 모듈의 시험 모니터에서 2–14초 사용. 모의 좌표의 이동 경로이며 실제 경기·게임 클라이언트나 승률은 제시하지 않는다. |
| 16–28초 | 민간 ATC 360 | SDACS 민간 웹 데모의 14.5초 지점 한 프레임을 PNG로 추출했다. 정지 화면 위에 제목과 영상 진행 표시만 더했다. 비공개 기술이나 실제 운항 정보는 포함하지 않았다. |
| 28–40초 | AI Training Lab 360 | 4초 동안 피아노와 타자를 모의 연출하고 실제 퍼즐 처리 함수의 시험 화면을 8초 동안 재생한다. 실제 학습과 모델 호출은 없다. |
| 40–52초 | SKY LOG Class40 360 | 비공개 프로젝트의 화면과 데이터를 사용하지 않았다. 가상 경기의 기체 ID, 추적 경로, 검수 예시를 새로 그렸다. |
| 52–64초 | 드론축구 시뮬레이터 360 | 가상의 조종기 입력과 링 접근 장면이다. Windows 프로그램 실행 화면이나 경기 결과는 사용하지 않았다. |
| 64–84초 | Offis 메이킹 600 | 먼저 완료한 5개 클립의 순서·프레임 수·파일 크기와 로컬 소재의 축소 화면을 사용했다. 픽셀 직원과 역할 연기는 연출이다. |
| 84–90초 | 엔딩 180 | 개발자 이름과 공개 포트폴리오 주소 |

첫 세 장면의 원자료는 이전에 이 가상 컴퓨터에서 직접 실행·녹화한 자료를 재사용했다. 초판에서 캡처한 영상은 720p다. 이번 1080p 출력에서는 그 영상을 확대하고 타이틀과 그래픽은 1080p 캔버스에 그렸다. [원자료 출처와 사용 조건](NOTICES.md)에 공개 리비전과 라이선스가 있다. 원본 게임 화면, 회사 자료, 미승인 영상·음원은 추가하지 않았다. 이번 결과물은 로컬 검토본이며 외부 공개를 승인하거나 게시한 것은 아니다.

### 프로젝트 동작

1. **영상 제작**에서 기본 프로젝트 또는 **1080p 쇼릴 시작**을 선택한다. 타임라인에서 장면을 선택하고 5–30초 길이, 자막과 세부 컷을 편집한다. 각 장면은 최대 다섯 개의 자막 컷을 균등하게 배분한다. 6개 주제에는 임의의 삽입이나 재정렬을 허용하지 않는다.
2. **MP4 · 이미지 연결**에서 공개 범위를 검토하고 소재를 지정한다. MP4 최대 256 MiB, 5초 이상, PNG·JPEG 최대 16 MiB를 지원한다. MP4는 시작 시각을 0.1초 단위로 지정한다. 음성은 제외한다.
3. **콘티 저장**은 파일 경로와 원본을 제외한 프로젝트 ID, 버전, 장면, 자막, 길이, 출처 종류, 시작 시각, 파일 체크섬을 JSON으로 저장한다. 저장 이후 첫 편집에서 버전이 증가한다. 이전 버전을 보존하려면 JSON 파일을 각각 보관한다. 720p 초판 JSON은 새 일반 프로젝트로 읽으며 초판에 없던 연결 정보는 복구할 수 없다.
4. **콘티 열기**에서 `reel/storyboard.json`을 열고 1번에 `inputs/sc2.mp4`, 2번에 `inputs/atc.png`, 3번에 `inputs/lab.mp4`를 연결한다. 같은 파일인지 확인한 후 출처와 구간을 복구한다. 원본이 없으면 출력을 차단한다. 해당 장면을 직접 **모의로 전환**하고 자막을 확인하면 대체할 수 있다.
5. **15초 시험 출력**은 타이틀을 제외한 주요 장면을 각각 2.5초, 720p·24fps로 확인한다. **90초 MP4 만들기**는 사용자에게 검토를 요청하고 편집한 길이에 맞춰 본편을 출력한다. H.264 WebCodecs를 지원하는 localhost 또는 HTTPS의 브라우저가 필요하다.
6. **작업 기록**의 MP4, `record.json`, `activity.json`을 저장한다. 전자는 기계 검증용 출력 로그이고 후자는 역할, 장면 ID, 단계, 상대 시각, 모드, 버전만 포함한다. 수동 입력은 manual, 실제 프로그램 수행은 actual, 모의 장면은 mock으로 표시한다. 자동화의 확인 동작은 인간 승인과 구분한다. 한 장면에서 모의 그래픽을 실제로 인코딩할 수 있어 두 모드는 함께 나타날 수 있다.
7. 역할은 PD·조사·작가·디자인·편집·QA의 작업 분류다. 실제 모델 직원이 자동으로 제작하거나 승인했다고 표시하지 않는다. 마지막 성공본과 최근 6개 출력 기록은 현재 프로젝트 탭에서만 유지한다. 프로젝트를 바꾸거나 새로고침하기 전에 별도로 저장한다.

## 3. 재현한 결함 및 조치

| 결함 | 수정 전 재현 | 조치 및 재검사 |
| --- | --- | --- |
| 교체 실패로 기존 편집 소실 | 15초 장면에 18초 파일의 2초 지점을 설정한 뒤 8초 영상으로 교체하면 기존 파일이 사라졌다. | 새 후보의 길이와 읽기 검증을 통과한 후 기존 연결을 해제한다. 깨진 파일과 짧은 파일을 거부하고 기존 화면과 2초·모듈 출처를 유지했다. |
| 재개 후 잘못된 구간 출력 | 저장 후 파일이 없거나 같은 길이의 다른 파일을 연결해도 출력이 가능했다. | v2에 파일 경로를 제외하고 SHA-256 체크섬과 시작 시각을 기록한다. 일치하지 않으면 차단하고 일치하면 복구한다. |
| 재출력 취소 시 성공본 소실 | 새 작업을 취소하면 이전 MP4 7개 중 0개가 남았다. | 다음 성공 전까지 기존 결과를 유지한다. 취소 뒤 7개 전체의 바이트 체크섬과 성공 로그가 이전과 일치했다. |
| 30fps 구간 오차 | 새 출력 모드에서 초판의 24fps 마지막 프레임 보정이 남아 있었다. | 출력 모드의 프레임 간격을 명시해 첫 프레임부터 마지막까지 확인했다. |
| 프로젝트 의미 불일치 | SKY LOG가 비행 여정 예시로 표현됐고, ATC는 동작 화면이었다. | 01과 04의 공개 조건에 맞춰 모의 드론축구 경기 분석과 민간 데모 정지 화면으로 교체했다. |

## 4. 적용 및 실행

압축을 푼 자료 폴더의 절대 경로를 `BUNDLE`로 지정한다. 아래 명령은 기존 의존성과 브라우저가 준비된 로컬 환경을 가정한다. 별도 복제본에서만 실행한다. 아래 전체 패치는 처음 적용할 때 사용한다. **기존 720p 패치가 정확히 적용된 사본**은 전체 패치 대신 `upgrade-video-studio.patch`만 적용한다. 두 패치를 연속으로 적용하면 안 된다.

```bash
git clone --no-hardlinks --no-checkout /path/to/offis offis-studio-review
cd offis-studio-review
git switch -c video-studio-review 663066856cad1eb8e575372894ffcc4906ea6900
git apply --check "$BUNDLE/offis-video-studio-v1.1.patch"
git apply "$BUNDLE/offis-video-studio-v1.1.patch"
cp -a /path/to/offis/node_modules ./
npm test
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

다른 터미널에서 같은 작업 폴더를 열고 실행한다. 출력 폴더는 매번 새 경로여야 한다. `--approved-mp4`는 로컬 자료의 사용 범위를 확인한 후에만 쓴다. 정지 화면은 `still`로 지정한다. 브라우저가 내보낸 클립을 FFmpeg로 다시 연결할 때 입력 순서와 파일명은 검증된 프로필에서 선택하며 기존 출력은 덮어쓰지 않는다.

```bash
python scripts/check-video-studio.py 4173
python scripts/check-showreel.py 4173
python scripts/check-video-recovery.py 4173
python scripts/test-video-verifier.py -v
python scripts/render-video.py out/mock --port 4173 --test
python scripts/verify-video.py out/mock
python scripts/assemble-video.py out/mock
python scripts/render-video.py out/reel --port 4173 --showreel \
  --board "$BUNDLE/reel/storyboard.json" \
  --approved-mp4 1 module "$BUNDLE/inputs/sc2.mp4" \
  --approved-mp4 2 still "$BUNDLE/inputs/atc.png" \
  --approved-mp4 3 module "$BUNDLE/inputs/lab.mp4"
python scripts/verify-video.py out/reel
python scripts/check-video-project.py out/reel \
  --input 1 "$BUNDLE/inputs/sc2.mp4" --input 2 "$BUNDLE/inputs/atc.png" --input 3 "$BUNDLE/inputs/lab.mp4"
python scripts/check-playback.py --expect 1920 1080 90 out/reel/portfolio.mp4
```

같은 쇼릴에서 시험판을 얻으려면 위 출력 명령에 `--test`를 추가하고 출력 경로를 `out/trial`로 바꾼다. `assemble-video.py`는 브라우저에서 출력한 장면을 다시 인코딩하지 않고 FFmpeg로 합쳐 `ffmpeg-master.mp4`를 별도로 만든다. 브라우저 인코더가 없는 기기에서 장면 자체를 만드는 기능은 없다.

## 5. 변경 파일 및 시험 결과

| 작업 영역 | 변경 파일 | 역할 |
| --- | --- | --- |
| 기존 앱 진입 | `src/main.ts`, `src/video/Menu.ts` | 메뉴 등록과 필요 시 로딩. 원본 기준으로 main.ts의 추가 두 줄 외에는 새 파일이다. 초판 대비 main.ts는 그대로다. |
| UI, 저장, 복구 | `src/video/{Studio,Layout,Project,Recording,Storyboard}.ts`, `studio.css` | 버전별 콘티, 이미지, 원본 일치 검사, 컷 관리, 작업 역할과 이전 결과 보존 |
| 그래픽 | `src/video/{Frames,Titles,LabIntro,Training,Strategy,Flight,Drone,Controls,PixelReplay}.ts` | 인트로·엔딩, 모의 연습, ID 분석과 조종 안내, 역할별 연출 |
| 출력 | `src/video/{Encoder,Mp4,Production}.ts` | 모드별 프레임 처리, 실제 완료 후 메이킹 제작, 타이틀과 합본 연결 |
| 단위 시험 | `src/__tests__/{VideoStudio,VideoRepair}.test.ts` | 19개 기존 스튜디오 시험과 13개 추가 시험 |
| UI·영상 검사 | `scripts/{check-video-studio,check-showreel,check-video-recovery,check-video-project,check-playback}.py` | 실제 브라우저 조작, 실패 전후 비교, 역할 기록과 재생 검사 |
| 제작 자동화 | `scripts/{render-video,assemble-video,verify-video,test-video-verifier}.py` | 로컬 렌더링, FFmpeg 조립, 잘못된 로그·파일 검출 |
| 근거와 콘티 | `docs/video-studio/` | 검수 보고서, 쇼릴 콘티, 출처와 초판 이력 |

| 명령 또는 검증 | 결과 | 증빙 |
| --- | --- | --- |
| 초판 독립 복원 및 `npm test` | 329개 성공, 기존 배포 ZIP 61개 항목 일치 | tests.log, files.log |
| 수정 사본 `npm test`, `npm run build` | 22개 파일, 342개 성공, 빌드 성공 | tests-new.log, build-new.log |
| 미커밋 변경 포함 사본에서 같은 명령 | 23개 파일, 363개 성공, 빌드 성공 | combined-tests.log, combined-build.log |
| `python scripts/check-video-studio.py 4283` | 데스크톱과 녹화 구간, 미지원 인코더, 390×844 및 320×660 시나리오 5개 성공 | check-video-studio.log |
| `python scripts/check-showreel.py 4283` | 타이틀·길이, 자막 이동과 화면 변화, v2 재개와 잘못된 순서, 모바일 2종 성공 | check-showreel.log |
| `python scripts/check-video-recovery.py 4281 --baseline`, 4283에서 일반 검사 | 이전 결함 3건 재현, 수정 후 3건 모두 통과 | before-recovery.log, check-video-recovery.log |
| `python scripts/check-team-office.py 4284`, `check-project-chat.py`, `check-held-requests.py` | 4개, 2개, 5개 시나리오. Web Locks와 IndexedDB의 동시 처리 경합 포함 | combined-*.log |
| `python scripts/test-video-verifier.py -v` | 검증기 시험 6개 성공 | verifier-new.log |
| `python scripts/render-video.py`와 `verify-video.py` | 실제 소재와 모의 그래픽을 혼합한 본편 90초 2,700프레임 45,903,727바이트, 혼합 시험판 15초 360프레임, 기본 모의 시험판 15초 360프레임 | reel.log, trial.log, mock.log |
| `python scripts/assemble-video.py` | 기본 시험판을 FFmpeg로 재조립하고 360프레임 디코딩과 패킷 순서 검증 | ffmpeg-mock.log |
| `python scripts/check-video-project.py` | 세 출력의 소재·버전·완료 순서 통과. 고의로 바꾼 파일과 기존 출력 덮어쓰기는 거부했다. 두 FAIL 표시는 잘못된 요청을 의도대로 거부한 결과다. | projects.log |
| `python scripts/check-playback.py` | 오프라인 Chromium에서 15초·90초 MP4를 두 배속으로 재생해 시간 진행, 프레임 표시와 재생 종료를 검사 | playback.log |

파일 디코딩은 전체 프레임 기준으로 검사했다. 화면은 대표 12개와 경계 18개 프레임을 따로 추출해 순서, 제목, 자막과 소재 표시를 점검했다. 사람의 눈으로 매 프레임을 검수한 것은 아니다. 시험 수는 사본 사이에서 중복되므로 합산하지 않는다. 사용자가 직접 걸어 둔 대기 지시는 실제로 실행하지 않았고 대기 관련 시험은 분리한 브라우저에서만 수행했다.

## 6. 남은 한계

- 출력용 역할 기록은 제작 도구 내부 기록이다. 대화·기존 업무 내용과 연결하지 않으며 자동으로 실제 직원이 일한 것처럼 표시하지 않는다. 수동 입력 여부는 일반 브라우저와 브라우저 자동화 여부에 따라 구분한다. 법적 동의나 권리 증명으로 사용할 수 없다.
- 6개 주제의 자유 재배열이나 삭제, 장면별 다중 원본 영상 트랙, 프로젝트 서버 저장소, 프로젝트 탭을 넘는 자동 복구는 지원하지 않는다. 수동으로 보관한 콘티와 원본 파일이 필요하다.
- 실제 SC2 경기, Training Lab 전체 화면, SKY LOG의 비공개 자료, Windows 시뮬레이터는 미확보다. 공개 사용을 확인할 수 있는 소재만 교체해야 한다. 자막 필터가 영상 속 민감정보까지 판별하지는 못한다.
- 새 인코더는 로컬 메모리와 CPU를 사용한다. 출력 중인 탭을 닫으면 작업도 중단된다. 이번 90초 출력 단계는 약 316초가 걸렸고 병렬 시험 중 측정한 단일 실행 기록이다. Vite의 기존 설정에서 향후 `__dirname` 호환 경고가 남는다. 실제 모바일 기기, Safari, Electron 설치본은 시험하지 않았다.
- 별도 계정이나 모델, 외부 협업 도구, 예약 기능은 연결하지 않았다. 외부 전송 및 GitHub 변경은 승인 범위에 포함되지 않는다.

### 검증 과정에서 확인한 사항

세 회귀 스크립트를 묶은 첫 실행은 시나리오 11개 모두에 통과 기록을 남겼지만 상위 셸이 종료 코드 1을 반환했다. 정확한 원인은 확정하지 못했다. 별도 명령으로 다시 실행해 팀 오피스, 전체 채팅, 대기 지시 각각의 종료 코드 0과 11개 시나리오의 재통과를 확인했다. 재실행 전체 기록은 `logs/combined-recheck.log`에 있다.

편집기 시연 영상 `Studio-tour.mp4`는 실제 1080p 모드에서 콘티를 열고 소재를 재연결해 15초 시험 출력을 마치는 과정이다. 94회 화면 캡처를 37.5초로 편집했다. 타임라인의 재생 속도나 작업 속도를 판단하는 용도로 쓸 수 없으며 일부 동작은 끊겨 보일 수 있다. 영상은 1440×900, 30fps, 무음이다. 이 시연에서 생성한 출력의 기록은 `logs/tour-record.json`이다.
