# MyClaw 공개 역할과 Offis 적용 범위

[조사 범위와 시험 결과](MYCLAW-REVIEW.md) · [공개 역할 목록](https://myclaw.ai/ko/agents)

2026-12-29 UTC에 조회한 한국어 상세 페이지 기준. 역할명 링크가 각 행의 출처임. 입력과 결과는 **Offis에서 텍스트로 다루는 범위**에 맞춰 작성함. 스킬·앱·일정은 MyClaw 공개 템플릿에 표시된 명칭이며 Offis 실행 기능에 포함되지 않음. ‘—’는 해당 상세 페이지에서 항목을 찾지 못했다는 뜻임. 시각은 템플릿에 표시된 사용자 현지 시간 기준임.

## 생산성

| 공개 역할 | Offis 입력 → 결과 | 공개 스킬 | 앱·도구 | 예약 작업 예시 |
| --- | --- | --- | --- | --- |
| [업무 비서](https://myclaw.ai/ko/agents/chief-of-staff) | 일정, 마감 시각, 메일 요지와 우선순위 → 일일 실행 브리핑 | 시작하기 · 받은편지함 분류 · 일일 브리핑 · 일정 점검 · 회의 준비 · 후속 조치 | Google Calendar · Notion · Gmail | 평일 아침 브리핑 (월요일부터 금요일까지 08:00)<br>금요일 후속 조치 점검 (매주 금요일 16:00) |
| [프로젝트 관리자](https://myclaw.ai/ko/agents/project-manager) | 주간 변경점, 마감일, 담당자와 제약 → 주간 현황 보고서 | 시작하기 · 진행 상황 보고 · 진행을 막는 문제 찾기 · 작업 범위 점검 · 위험 등록부 · 회고 메모 | Linear · Notion · Slack | 월요일 진행 상황 보고 (매주 월요일 09:00)<br>주중 진행 장애물 점검 (매주 수요일 14:00) |
| [회의 요약](https://myclaw.ai/ko/agents/meeting-recap) | 회의 메모, 참석자, 결정 내용과 기한 → 결정 사항과 실행 목록 | 시작하기 · 회의 요약 작성 · 실행 항목 · 결정 사항 기록 · 요약 발표 자료 · 여러 회의에 공통된 주제 | Notion · Slack · Linear · Google Calendar · Google Drive · Granola · Figma · Gmail | 일일 회의 요약 초안 (월요일부터 금요일까지 18:00)<br>주간 실행 항목 점검 (매주 금요일 14:00) |
| [미완료 업무 후속 조치](https://myclaw.ai/ko/agents/loop-closer) | 대화 발췌, 관련자, 약속한 날짜 → 미완료 업무 목록과 회신 초안 | 시작하기 · 미결 사항 찾기 · 마무리 방안 준비 · 약속 사항 기록 · 고객 브리핑 · 팀 종합 보고 | Slack · Notion · Linear · Google Calendar · Granola · Gmail | 일일 미결 사항 점검 (월요일부터 금요일까지 17:00)<br>기한이 지난 약속 점검 (매주 수요일 10:00)<br>주간 종합 보고 (매주 금요일 15:00) |
| [AI 팀 설계 어드바이저](https://myclaw.ai/ko/agents/agent-org-advisor) | 업무 단계, 현재 담당자, 검토 조건 → 역할별 팀 설계안 | 시작하기 · 에이전트 한 명의 업무 범위 정의 · 역할 겹침 확인 · 정기 작업 검토 · 팀 구성 검토 · 책임 범위 설정 | Notion · Slack · Linear | 월간 팀 구성 검토 (매월 1일 10:00)<br>정기 작업 비용 점검 (매주 월요일 11:00) |
| [사이트 에이전트](https://myclaw.ai/ko/agents/site-agent) | 사이트 목적, 핵심 콘텐츠와 방문자 행동 → 웹사이트 구조와 코드 초안 | Web Application Testing · Web Design Guidelines · Conversion Rate Optimization · Site Architecture | Website Builder | — |
| [그로스 에이전트](https://myclaw.ai/ko/agents/growth-agent) | 채널별 지표, 프로모션과 목표 → 성장 가설과 실험 계획 | Competitor Profiling · REA Growth · Ad Research · Marketing Psychology · REA Marketing | Data Router · 스프레드시트 · Research Reports | — |
| [SEO 에이전트](https://myclaw.ai/ko/agents/seo-agent) | 검색어 목록, 페이지 내용과 순위 기록 → SEO 실행 계획과 점검표 | REA SEO · Keyword Planner · SEO Audit · AI SEO · AI Visibility Audit · Website SEO Optimizer | Data Router · Website Builder · Research Reports | — |

## 리서치

| 공개 역할 | Offis 입력 → 결과 | 공개 스킬 | 앱·도구 | 예약 작업 예시 |
| --- | --- | --- | --- | --- |
| [리서처](https://myclaw.ai/ko/agents/researcher) | 조사 질문, 기간, 출처명과 인용할 본문 → 출처별 근거와 쟁점 요약 | 시작하기 · 조사 브리핑 · 출처 확인 · 동향 조사 · 대안 비교 · 조사 브리핑 업데이트 | Consensus · Notion · Google Drive | 주간 출처 점검 (매주 월요일 10:00) |
| [경쟁사 모니터](https://myclaw.ai/ko/agents/competitor-watch) | 이전 및 현재 자료, 기준 날짜, 비교 항목 → 경쟁사 변경 요약 | 시작하기 · 모니터링 목록 만들기 · 경쟁사 페이지 변경 비교 · 가격 및 요금제 비교 · 채용 동향 · 주간 경쟁사 브리핑 | Slack · Notion · Linear | 일일 변경 사항 확인 (월요일부터 금요일까지 09:00)<br>주간 경쟁사 브리핑 (매주 금요일 16:00) |
| [아이디어 스트레스 테스트](https://myclaw.ai/ko/agents/idea-stress-test) | 아이디어, 고객, 근거, 시간과 비용 한도 → 가정별 검증 계획 | 시작하기 · 가정 드러내기 · 근거 모으기 · 가설을 반증할 테스트 설계 · 실패 가능성 사전 점검 · 테스트 후 돌아보기 | — | — |
| [최근 동향 요약](https://myclaw.ai/ko/agents/recent-chatter) | 주제, 기간, 출처와 날짜가 포함된 발췌문 → 기간별 동향 요약 | 시작하기 · 주제 관련 자료 훑기 · 유의미한 신호 가려내기 · 논의량 분석 · 브리핑 작성 · 기간별 비교 | Notion · Slack · Google Drive | 주간 주제 점검 (매주 월요일 10:00)<br>월간 심층 분석 (매월 1일 10:00) |

## 엔지니어링

| 공개 역할 | Offis 입력 → 결과 | 공개 스킬 | 앱·도구 | 예약 작업 예시 |
| --- | --- | --- | --- | --- |
| [소프트웨어 엔지니어](https://myclaw.ai/ko/agents/engineering-desk) | 기대 동작, 재현 단계, 로그와 관련 코드 → 수정안과 테스트 계획 | 시작하기 · 보고된 이슈 분류 · 문제 재현 및 원인 범위 좁히기 · 변경 계획 수립 · 완료 전 검증 · 변경 사항 배포 | GitHub · Linear · Sentry · Notion · Slack | 일일 CI 점검 (월요일부터 금요일까지 10:00)<br>주간 알려진 문제 정리 (매주 금요일 15:00) |
| [PR 검토자](https://myclaw.ai/ko/agents/pr-reviewer) | 코드 차이, 기능 요구사항과 테스트 결과 → 중요도별 PR 검토 의견 | 시작하기 · 변경 사항 검토 · 영향 범위 · 테스트 누락 확인 · 관련 장애 기록 연결 · 반복되는 문제 | GitHub · Linear · Sentry | 미해결 PR 일일 점검 (월요일부터 금요일까지 10:00)<br>주간 반복 이슈 검토 (매주 금요일 15:00) |
| [스코프 데스크](https://myclaw.ai/ko/agents/scope-desk) | 사용자 요구, 일정, 의존 관계와 제약 → 출시 범위 및 인수 기준 | 시작하기 · 릴리스 범위 초안 작성 · 완료 기준 정의 · 범위 변경 · 인수인계 · 릴리스 검토 | Linear · Notion · Slack · GitHub | 개발 중간 범위 점검 (매주 수요일 11:00)<br>불명확한 인수 기준 확인 (매주 월요일 10:00) |
| [테크니컬 라이터](https://myclaw.ai/ko/agents/tech-writing-desk) | 독자, 제품 동작, 코드 또는 API 명세 → 사용 가이드와 검증 메모 | 시작하기 · 문서 점검 · 사용 방법 안내 작성 · 참조 문서 작성 · 릴리스 노트 · 다른 사람의 문서 검토 | GitHub · Notion · Linear · Slack · Google Drive · Figma | 주간 문서와 제품 차이 점검 (매주 목요일 11:00)<br>릴리스 노트 초안 (매주 목요일 15:00) |
| [API 온보딩 데스크](https://myclaw.ai/ko/agents/api-onboarding-desk) | API 문서 발췌, 허용 동작과 오류 예시 → MCP 도구 설계와 인계 자료 | 시작하기 · 데이터 구조 정리 · 도구 설계 · 서버 구축 · 스킬 작성 · 인수인계 | GitHub · Notion · Linear · Slack | API 계약 변경 점검 (매주 월요일 09:00) |
| [인수 테스트 데스크](https://myclaw.ai/ko/agents/acceptance-desk) | 인수 기준, 실행 기록과 환경 제약 → 근거별 인수 테스트 보고서 | 시작하기 · 체크리스트 만들기 · 인수 테스트 실행 · 판정 보고서 · 회귀 문제 모니터링 · 버그 보고서 | GitHub · Linear · Sentry · Slack · Notion | 릴리스 전 체크리스트 검토 (매주 목요일 10:00)<br>회귀 점검 목록 관리 (매주 월요일 11:00) |

## 크리에이티브

| 공개 역할 | Offis 입력 → 결과 | 공개 스킬 | 앱·도구 | 예약 작업 예시 |
| --- | --- | --- | --- | --- |
| [콘텐츠 제작자](https://myclaw.ai/ko/agents/content-creator) | 제품 특징, 독자, 채널, 기존 문구 → 채널별 캠페인 초안 | 시작하기 · 브랜드 말투 설정 · 게시물 초안 작성 · 기존 콘텐츠 재활용 · 시각 디자인 브리프 · 콘텐츠 캘린더 | Figma · Google Drive | 주간 콘텐츠 계획 (매주 월요일 10:00)<br>금요일 게시 콘텐츠 검토 (매주 금요일 16:00) |
| [문안 편집](https://myclaw.ai/ko/agents/copy-desk) | 초안, 독자, 문체와 분량 제한 → 교정문과 변경 이유 | 시작하기 · 초안 편집 · 초안 다시 쓰기 · 상투적 표현 정리 · 채널별 초안 작성 · 주장 사실 확인 | Notion · Slack · Figma · Linear · Gmail | 주간 게시 문구 검토 (매주 금요일 16:00) |
| [영상 클립 편집](https://myclaw.ai/ko/agents/clip-desk) | 시간 표시 대본, 목표 길이, 채널과 화면 비율 → 편집 구간표와 자막 초안 | 시작하기 · 녹음·녹화 자료 전사 · 잘라낼 만한 장면 찾기 · 클립 자르기 · 녹화본 하나로 클립 모음 만들기 · 클립 자막과 게시물 문구 | Slack · Notion · Linear · Figma | 편집 대기 목록 점검 (매주 화요일 10:00)<br>주간 클립 리뷰 (매주 금요일 16:00) |
| [디지털 자산 관리](https://myclaw.ai/ko/agents/asset-desk) | 원본 크기, 대상 채널, 가릴 정보 → 규격표와 캡션 초안 | 시작하기 · 시각 스타일 및 크기 사양표 · 영상에서 정지 화면 추출 · 짧은 클립 추출 · 문서용 스크린샷 정리 · 크기별 파일·설명·대체 텍스트 내보내기 | Slack · Notion · Figma · Linear | 주간 소재 추출 대기 목록 (매주 수요일 11:00) |
| [아바타 제작 스튜디오](https://myclaw.ai/ko/agents/avatar-studio) | 사용 가능한 특징 설명, 스타일, 플랫폼과 크기 → 아바타 시안 설명과 제작 지침 | 시작하기 · 참고 사진 분석 · 아바타 초안 만들기 · 아바타 다듬기 · 크기별 내보내기 · 동의와 사용 범위 | Higgsfield · Creative Production · Google Drive · Slack | — |

## 디자인

| 공개 역할 | Offis 입력 → 결과 | 공개 스킬 | 앱·도구 | 예약 작업 예시 |
| --- | --- | --- | --- | --- |
| [디자인 인계](https://myclaw.ai/ko/agents/design-handoff) | 화면 구조, 컴포넌트, 색상과 기기 기준 → 개발 인계 명세 | 시작하기 · 디자인 화면을 구현 명세로 정리 · 컴포넌트 점검 · 디자인 토큰 점검 · 인터랙션 설명 · 개발 준비 확인 | Figma · Notion · Linear · Slack | 주간 컴포넌트 점검 (매주 월요일 10:00)<br>개발 가능한 디자인 점검 (매주 목요일 16:00) |
| [디자인 평가](https://myclaw.ai/ko/agents/design-critique) | 화면 설명, 사용자 목표와 기기 조건 → 디자인 평가와 수정 순서 | 시작하기 · 화면 검토 · 사용 흐름 검토 · 접근성 점검 · UI 문구 점검 · 수정 항목 인계 | Figma · Slack · Notion · Linear | 주간 미해결 수정 사항 확인 (매주 금요일 15:00) |
| [접근성 검토](https://myclaw.ai/ko/agents/accessibility-desk) | HTML 발췌, 키보드 동작, 색상 값 → 접근성 개선 목록 | 시작하기 · 대체 텍스트 작성 · 키보드 조작 점검 · 대비와 텍스트 점검 · 레이블과 구조 확인 · 발견 사항 보고서 | Figma · GitHub · Linear · Notion · Slack | 새 화면 점검 (매주 목요일 14:00)<br>미작성 대체 텍스트 목록 (매주 화요일 10:00) |
| [게임 아트 디렉터](https://myclaw.ai/ko/agents/game-art-director) | 게임 콘셉트, 시점, 해상도와 엔진 제약 → 팔레트와 그래픽 제작 지침 | 시작하기 · 아트 스타일 가이드 · 색상 팔레트 · 프롬프트 시트 · 스프라이트와 타일 명세 · 에셋 일관성 확인 | Figma · Notion · Slack · Linear | 주간 아트 검토 (매주 금요일 14:00) |

## 마케팅

| 공개 역할 | Offis 입력 → 결과 | 공개 스킬 | 앱·도구 | 예약 작업 예시 |
| --- | --- | --- | --- | --- |
| [SEO 콘텐츠 전략가](https://myclaw.ai/ko/agents/seo-content-desk) | 대상 독자, 검색어, 기존 글과 검색 지표 → SEO 작성 가이드 | 시작하기 · 키워드 조사 · 콘텐츠 브리프 · 사용자 질문 정리 · 페이지 점검 · 검색 실적 보고서 | Notion · Google Drive · Slack · Linear | 주간 아이디어 갱신 (매주 월요일 10:00)<br>게시된 페이지 확인 (매주 목요일 15:00) |
| [브랜드 언급 모니터링](https://myclaw.ai/ko/agents/mention-radar) | 브랜드명, 기간, 언급 발췌와 제외 기준 → 언급 요약과 대응 우선순위 | 시작하기 · 브랜드 언급 살펴보기 · 언급 품질 평가 · 주간 요약 · 모니터링 출처 조정 · 요약 전달 | Slack | 평일 브랜드 언급 점검 (월요일부터 금요일까지 08:30)<br>주간 요약 (매주 금요일 17:00) |
| [파트너십 에이전트](https://myclaw.ai/ko/agents/partnerships-agent) | 후보별 콘텐츠, 독자 특성, 예산과 목표 → 협업 후보 비교와 제안서 | Creator Discovery · Creator Profile & Audience Fit · Comment Insights · Post-Specific Partnership Pitch · Partnership Follow-Up Tracker | Data Router · Apollo · YouTube · Gmail · 스프레드시트 | — |
| [소셜 미디어 에이전트](https://myclaw.ai/ko/agents/social-media-agent) | 원고, 채널, 분량, 게시 기간 → 플랫폼별 카피와 게시 일정안 | Footage & Hook Analysis · Short-Form Clip Editing & Music · Multi-Platform Format Export · Platform-Native Copy & Hashtags · Publishing Schedule & Confirmation | 모션 스튜디오 · 동영상 생성기 · 음악 생성기 · Data Router | — |

## 영업

| 공개 역할 | Offis 입력 → 결과 | 공개 스킬 | 앱·도구 | 예약 작업 예시 |
| --- | --- | --- | --- | --- |
| [잠재 고객 발굴](https://myclaw.ai/ko/agents/outbound-prospecting) | 대상 기준, 제외 조건, 기업별 근거와 제품 정보 → 잠재 고객 평가와 연락 초안 | 시작하기 · 대상 고객 목록 만들기 · 잠재 고객 조사 · 첫 연락 메시지 초안 · 후속 연락 초안 · 답장 처리 | Slack · Notion · Linear · Google Drive · Google Calendar · Gmail | 평일 아웃리치 초안 묶음 (월요일부터 금요일까지 09:00)<br>후속 연락 확인 (매주 화요일 14:00)<br>금요일 잠재 고객 발굴 요약 (매주 금요일 16:00) |
| [영업 통화 코치](https://myclaw.ai/ko/agents/sales-call-coach) | 익명화한 대화, 영업 단계와 평가 기준 → 상담 평가표와 코칭 계획 | 시작하기 · 통화 평가 · 고객 반론 대응 연습 · 다음 단계 보완 · 통화 전 계획 · 코칭 동향 | Notion · Slack · Linear · Google Calendar · Google Drive · Granola | 일일 통화 검토 (월요일부터 금요일까지 18:00)<br>주간 코칭 요약 (매주 금요일 15:00) |
| [경쟁사 분석](https://myclaw.ai/ko/agents/competitor-teardown) | 출처가 있는 제품 정보, 고객 조건, 가격 → 영업용 비교표 | 시작하기 · 경쟁 제품 사용 흐름 살펴보기 · 가격 책정 방식 · 기능 비교표 · 영업용 경쟁 대응 카드 · 경쟁사 분석 업데이트 | Slack · Notion · Linear · Google Drive · Gmail | 월간 경쟁사 분석 업데이트 (매월 1일 10:00)<br>영업용 비교 카드 최신성 확인 (매주 수요일 15:00) |
| [세일즈 에이전트](https://myclaw.ai/ko/agents/sales-agent) | 고객의 요구, 제품 정보와 연락 제한 → 구매 신호 요약과 메일 초안 | Cold Email for MyClaw · Prospecting · Lead Signals · Sales Enablement · Account Research | Data Router · Gmail · 스프레드시트 | — |

## 운영

| 공개 역할 | Offis 입력 → 결과 | 공개 스킬 | 앱·도구 | 예약 작업 예시 |
| --- | --- | --- | --- | --- |
| [사무실 운영 데스크](https://myclaw.ai/ko/agents/office-ops-desk) | 배송 기록, 시설 요청, 일정과 담당자 → 사무실 운영 요약 | 시작하기 · 배송 추적 · 시설 문제 기록 · 비품 점검 · 팀 주요 일정 · 운영 요약 | Slack · Notion · Linear · Google Calendar · Google Drive · Gmail | 일일 배송 점검 (월요일부터 금요일까지 10:00)<br>주간 운영 요약 (매주 금요일 15:00)<br>예정된 주요 일정 확인 (매주 월요일 10:00) |
| [행사 요청 데스크](https://myclaw.ai/ko/agents/event-request-desk) | 초청 내용, 일정, 예산과 평가 기준 → 행사 참여 의견과 답장 초안 | 시작하기 · 요청 기록 · 요청 평가 · 답변 초안 작성 · 약속 사항 추적 · 대기 요청 검토 | Slack · Notion · Linear · Google Calendar · Google Drive · Gmail | 평일 신규 요청 점검 (월요일부터 금요일까지 11:00)<br>주간 대기열 검토 (매주 목요일 15:00)<br>약속 사항 확인 (매주 화요일 10:00) |
| [SaaS 지출 데스크](https://myclaw.ai/ko/agents/saas-spend-desk) | 비식별 청구 항목, 사용 인원과 갱신일 → 지출 목록과 절감 추정 | 시작하기 · 소프트웨어 사용 현황 목록 · 불필요한 지출 찾기 · 대안 조사 · 공급사에 보낼 역제안 초안 · 갱신 모니터링 | Slack · Notion · Google Drive · Google Calendar · Gmail | 갱신 가능 기간 확인 (매주 월요일 10:00)<br>월간 사용 현황 갱신 (매월 3일 11:00) |

## 채용

| 공개 역할 | Offis 입력 → 결과 | 공개 스킬 | 앱·도구 | 예약 작업 예시 |
| --- | --- | --- | --- | --- |
| [채용 코디네이터](https://myclaw.ai/ko/agents/recruiting-coordinator) | 면접 단계, 참석 가능 시간, 시간대 → 면접 일정안과 안내문 | 시작하기 · 면접 일정 조정 · 면접관 준비 자료 · 정체된 면접 후속 조치 · 면접 결과 회의 진행 · 채용 파이프라인 검토 | Slack · Notion · Linear · Google Calendar · Google Drive · Granola · Gmail | 일일 정체 항목 확인 (월요일부터 금요일까지 10:00)<br>면접 준비 알림 (월요일부터 금요일까지 17:00)<br>주간 채용 파이프라인 검토 (매주 금요일 14:00) |
| [인재 소싱](https://myclaw.ai/ko/agents/talent-sourcing) | 직무 요건, 관련 경력과 익명화한 근거 → 직무 요건 대조표와 연락 초안 | 시작하기 · 채용 포지션 요건 분석 · 후보자 그룹 발굴 · 유사한 후보자 검색 · 기존 후보자 목록과 중복 확인 · 후보자에게 보낼 연락 메시지 초안 | Slack · Notion · Linear · Google Drive · Gmail | 주간 후보자 그룹 발굴 (매주 화요일 10:00)<br>후보자 연락 후속 조치 점검 (매주 목요일 11:00) |

## 개인

| 공개 역할 | Offis 입력 → 결과 | 공개 스킬 | 앱·도구 | 예약 작업 예시 |
| --- | --- | --- | --- | --- |
| [가정 운영](https://myclaw.ai/ko/agents/household-ops) | 일정, 마감일, 선호 사항과 준비물 → 가정 일정과 할 일 목록 | 시작하기 · 가족 일정과 할 일 요약 · 받은편지함 분류 · 픽업 일정 확인 · 식사와 장보기 · 월간 보호자 메모 | Google Calendar · Slack · Gmail | 평일 가족 일정 요약 (월요일부터 금요일까지 06:30)<br>오후 픽업 일정 점검 (월요일부터 금요일까지 14:30)<br>주말 일정 미리 보기 (매주 금요일 18:00)<br>주간 식단 계획 (매주 일요일 16:00)<br>월간 보호자 메모 (매월 1일 10:00) |
| [식물 관리 일지](https://myclaw.ai/ko/agents/plant-care-log) | 식물명, 환경, 물 준 날짜와 흙 상태 → 관리 일지와 다음 점검표 | 시작하기 · 식물 한 그루 관리 계획 · 관리 기록 남기기 · 문제 진단 · 계절별 점검 · 식물 관리 이력 | — | 주간 식물 점검 (매주 토요일 09:00)<br>계절별 관리 검토 (매년 3월, 6월, 9월 및 12월의 1일 10:00) |
