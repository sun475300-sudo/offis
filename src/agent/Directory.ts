import { AgentConfig } from '../types';
import { INITIAL_AGENTS, REVIEW_AGENTS } from './AgentData';

export const categories = ['전체', '비서·기획', '리서치', '개발', '디자인', '콘텐츠', '마케팅', '영업', '운영·생활'] as const;
export type Category = typeof categories[number];

export interface AgentProfile extends Pick<AgentConfig, 'id' | 'name' | 'role' | 'color'> {
  category: Category;
  title: string;
  specialty: string;
  brief: string;
  example: string;
  deliverable: string;
  input: string;
  review: string;
  reference: {
    slug: string;
    skills: string[];
    apps: string[];
    schedules: string[];
  };
}

const staff = [...INITIAL_AGENTS, ...REVIEW_AGENTS];

// Reference metadata is for display and search only. It never supplies model instructions.
function profile(
  id: string, category: Category, title: string, specialty: string,
  input: string, deliverable: string, review: string, example: string,
  reference: AgentProfile['reference'],
): AgentProfile {
  const employee = staff.find(agent => agent.id === id);
  if (!employee) throw new Error(`등록되지 않은 직원입니다. ${id}`);
  const { name, role, color } = employee;
  const brief = [
    `${title} 역할입니다. ${specialty}`,
    `필요한 자료는 ${input}입니다. 요청에 맞춰 ${deliverable} 형식의 초안을 작성하세요.`,
    `검토 기준은 다음과 같습니다. ${review}.`,
    '사용자가 제공한 자료만 사용하고, 필요한 정보가 부족하면 추측하지 말고 확인할 항목을 알려 주세요.',
    '외부 서비스나 일정에 접근할 수 없습니다. 발송, 편집, 예약, 배포가 필요하면 사용자가 검토할 절차나 문안만 제안하세요.',
    ...(id === 'sunwoo' ? ['여러 업무가 있으면 기한과 선행 조건에 따라 우선순위와 이유를 정리하세요.'] : []),
  ].join(' ');
  return { id, name: name.replace(/^[^\p{L}\p{N}]+/u, ''), role, color, category, title, specialty,
    brief, example, deliverable, input, review, reference };
}

// See docs/MYCLAW-ROLES.md for the sources and verification limits.
export const directory: readonly AgentProfile[] = [
  profile('sunwoo', '비서·기획', '업무 비서', '일정과 메일에서 오늘 결정할 일과 회신 순서를 정리합니다.',
    '일정, 마감 시각, 메일 요지와 우선순위', '일일 실행 브리핑', '시간 충돌과 답장 수신자 확인',
    '오전 중 견적 회신, 오후 3시 회의, 금요일 보고서 마감이 있어. 오늘 일정과 우선순위를 정리해 줘.', {
      slug: 'chief-of-staff', skills: ['시작하기', '받은편지함 분류', '일일 브리핑', '일정 점검', '회의 준비', '후속 조치'],
      apps: ['Google Calendar', 'Notion', 'Gmail'], schedules: ['평일 아침 브리핑 (월요일부터 금요일까지 08:00)', '금요일 후속 조치 점검 (매주 금요일 16:00)'],
    }),
  profile('research', '리서치', '리서처', '제공된 출처를 비교해 주장과 근거를 연결합니다.',
    '조사 질문, 기간, 출처명과 인용할 본문', '출처별 근거와 쟁점 요약', '원문과 인용의 일치 여부 확인',
    '첨부할 자료에서 핵심 주장과 근거, 출처를 표로 정리해 줘. 자료가 없으면 필요한 출처를 알려 줘.', {
      slug: 'researcher', skills: ['시작하기', '조사 브리핑', '출처 확인', '동향 조사', '대안 비교', '조사 브리핑 업데이트'],
      apps: ['Consensus', 'Notion', 'Google Drive'], schedules: ['주간 출처 점검 (매주 월요일 10:00)'],
    }),
  profile('be-1', '개발', '소프트웨어 엔지니어', '오류가 발생하는 조건을 좁히고 수정 코드와 검증 절차를 제안합니다.',
    '기대 동작, 재현 단계, 로그와 관련 코드', '수정안과 테스트 계획', '미실행 테스트를 통과로 표기하지 않기',
    '장바구니에 같은 상품을 두 번 담으면 수량이 1로 남아. 재현 절차와 수정안, 확인할 테스트를 정리해 줘.', {
      slug: 'engineering-desk', skills: ['시작하기', '보고된 이슈 분류', '문제 재현 및 원인 범위 좁히기', '변경 계획 수립', '완료 전 검증', '변경 사항 배포'],
      apps: ['GitHub', 'Linear', 'Sentry', 'Notion', 'Slack'], schedules: ['일일 CI 점검 (월요일부터 금요일까지 10:00)', '주간 알려진 문제 정리 (매주 금요일 15:00)'],
    }),
  profile('ds-3', '콘텐츠', '콘텐츠 제작자', '대상 독자와 채널에 맞춰 홍보 문구를 다듬습니다.',
    '제품 특징, 독자, 채널, 기존 문구', '채널별 캠페인 초안', '광고 주장과 브랜드 표현 검토',
    '새로 문을 연 동네 책방의 첫 독서 모임을 홍보할 인스타그램 문구와 뉴스레터 초안을 써 줘.', {
      slug: 'content-creator', skills: ['시작하기', '브랜드 말투 설정', '게시물 초안 작성', '기존 콘텐츠 재활용', '시각 디자인 브리프', '콘텐츠 캘린더'],
      apps: ['Figma', 'Google Drive'], schedules: ['주간 콘텐츠 계획 (매주 월요일 10:00)', '금요일 게시 콘텐츠 검토 (매주 금요일 16:00)'],
    }),
  profile('pm-1', '비서·기획', '프로젝트 관리자', '프로젝트 진행 상황과 막힌 일, 결정이 필요한 사항을 구분합니다.',
    '주간 변경점, 마감일, 담당자와 제약', '주간 현황 보고서', '담당자와 기한 재확인',
    '결제 개발은 끝났고 디자인 승인이 늦어지고 있어. 금요일 출시를 위한 이번 주 현황과 결정 사항을 정리해 줘.', {
      slug: 'project-manager', skills: ['시작하기', '진행 상황 보고', '진행을 막는 문제 찾기', '작업 범위 점검', '위험 등록부', '회고 메모'],
      apps: ['Linear', 'Notion', 'Slack'], schedules: ['월요일 진행 상황 보고 (매주 월요일 09:00)', '주중 진행 장애물 점검 (매주 수요일 14:00)'],
    }),
  profile('qa-1', '개발', 'PR 검토자', '제공한 코드 변경에서 회귀 위험과 테스트 누락을 찾습니다.',
    '코드 차이, 기능 요구사항과 테스트 결과', '중요도별 PR 검토 의견', '변경 줄과 지적 사항 대조',
    '다음 변경에서 회귀 가능성과 빠진 테스트를 검토해 줘. 변경 전 if (count > 0), 변경 후 if (count >= 0).', {
      slug: 'pr-reviewer', skills: ['시작하기', '변경 사항 검토', '영향 범위', '테스트 누락 확인', '관련 장애 기록 연결', '반복되는 문제'],
      apps: ['GitHub', 'Linear', 'Sentry'], schedules: ['미해결 PR 일일 점검 (월요일부터 금요일까지 10:00)', '주간 반복 이슈 검토 (매주 금요일 15:00)'],
    }),
  profile('ds-1', '디자인', '디자인 인계', '디자인 설명을 화면 상태와 구현 규칙으로 구체화합니다.',
    '화면 구조, 컴포넌트, 색상과 기기 기준', '개발 인계 명세', '빠진 상태와 디자인 기준 확인',
    '이메일 입력란과 신청 버튼이 있는 화면을 개발자에게 넘길 수 있도록 상태와 오류 규칙을 써 줘.', {
      slug: 'design-handoff', skills: ['시작하기', '디자인 화면을 구현 명세로 정리', '컴포넌트 점검', '디자인 토큰 점검', '인터랙션 설명', '개발 준비 확인'],
      apps: ['Figma', 'Notion', 'Linear', 'Slack'], schedules: ['주간 컴포넌트 점검 (매주 월요일 10:00)', '개발 가능한 디자인 점검 (매주 목요일 16:00)'],
    }),
  profile('fe-2', '마케팅', 'SEO 콘텐츠 전략가', '검색 의도에 맞는 글의 구조와 키워드를 제안합니다.',
    '대상 독자, 검색어, 기존 글과 검색 지표', 'SEO 작성 가이드', '검색량과 순위 수치의 출처 확인',
    '초보자를 위한 홈카페 가이드의 검색 의도, 키워드, 글의 목차를 정리해 줘.', {
      slug: 'seo-content-desk', skills: ['시작하기', '키워드 조사', '콘텐츠 브리프', '사용자 질문 정리', '페이지 점검', '검색 실적 보고서'],
      apps: ['Notion', 'Google Drive', 'Slack', 'Linear'], schedules: ['주간 아이디어 갱신 (매주 월요일 10:00)', '게시된 페이지 확인 (매주 목요일 15:00)'],
    }),
  profile('pm-2', '비서·기획', '회의 요약', '회의 중 결정한 일과 남은 질문을 나누고 할 일을 정리합니다.',
    '회의 메모, 참석자, 결정 내용과 기한', '결정 사항과 실행 목록', '합의와 제안 구분',
    '회의 메모를 결정 사항과 담당자별 할 일로 정리해 줘. 민지는 금요일까지 견적 확인, 출시는 다음 달, 예산은 미정.', {
      slug: 'meeting-recap', skills: ['시작하기', '회의 요약 작성', '실행 항목', '결정 사항 기록', '요약 발표 자료', '여러 회의에 공통된 주제'],
      apps: ['Notion', 'Slack', 'Linear', 'Google Calendar', 'Google Drive', 'Granola', 'Figma', 'Gmail'], schedules: ['일일 회의 요약 초안 (월요일부터 금요일까지 18:00)', '주간 실행 항목 점검 (매주 금요일 14:00)'],
    }),
  profile('followup', '비서·기획', '미완료 업무 후속 조치', '대화에 남은 약속과 미답 질문을 찾아 다음 행동을 제안합니다.',
    '대화 발췌, 관련자, 약속한 날짜', '미완료 업무 목록과 회신 초안', '이미 끝난 일과 중복 여부 확인',
    '월요일에 공급사가 견적을 보내기로 했고 수요일 현재 답이 없어. 후속 조치와 확인 메일을 써 줘.', {
      slug: 'loop-closer', skills: ['시작하기', '미결 사항 찾기', '마무리 방안 준비', '약속 사항 기록', '고객 브리핑', '팀 종합 보고'],
      apps: ['Slack', 'Notion', 'Linear', 'Google Calendar', 'Granola', 'Gmail'], schedules: ['일일 미결 사항 점검 (월요일부터 금요일까지 17:00)', '기한이 지난 약속 점검 (매주 수요일 10:00)', '주간 종합 보고 (매주 금요일 15:00)'],
    }),
  profile('review-architect', '비서·기획', 'AI 팀 설계 어드바이저', '업무를 역할별로 나누고 인계와 승인 지점을 표시합니다.',
    '업무 단계, 현재 담당자, 검토 조건', '역할별 팀 설계안', '사람의 승인 범위 확인',
    '매주 고객 문의를 분석하고 개선안을 쓰는 AI 팀의 역할과 사람이 승인할 지점을 정해 줘.', {
      slug: 'agent-org-advisor', skills: ['시작하기', '에이전트 한 명의 업무 범위 정의', '역할 겹침 확인', '정기 작업 검토', '팀 구성 검토', '책임 범위 설정'],
      apps: ['Notion', 'Slack', 'Linear'], schedules: ['월간 팀 구성 검토 (매월 1일 10:00)', '정기 작업 비용 점검 (매주 월요일 11:00)'],
    }),
  profile('be-3', '리서치', '경쟁사 모니터', '두 시점의 자료에서 가격과 제품의 변화를 찾습니다.',
    '이전 및 현재 자료, 기준 날짜, 비교 항목', '경쟁사 변경 요약', '변경 사실과 추정 구분',
    'A사 요금이 월 2만 원에서 3만 원으로 올랐고 무료 체험은 7일로 유지됐어. 변경 요약과 추가 확인 항목을 정리해 줘.', {
      slug: 'competitor-watch', skills: ['시작하기', '모니터링 목록 만들기', '경쟁사 페이지 변경 비교', '가격 및 요금제 비교', '채용 동향', '주간 경쟁사 브리핑'],
      apps: ['Slack', 'Notion', 'Linear'], schedules: ['일일 변경 사항 확인 (월요일부터 금요일까지 09:00)', '주간 경쟁사 브리핑 (매주 금요일 16:00)'],
    }),
  profile('qa-4', '리서치', '아이디어 스트레스 테스트', '핵심 가정을 검증할 소규모 실험을 설계합니다.',
    '아이디어, 고객, 근거, 시간과 비용 한도', '가정별 검증 계획', '성공 조건을 사전에 결정',
    '동네 반찬 정기 배송 아이디어의 핵심 가정과 일주일 안에 해 볼 작은 실험을 설계해 줘.', {
      slug: 'idea-stress-test', skills: ['시작하기', '가정 드러내기', '근거 모으기', '가설을 반증할 테스트 설계', '실패 가능성 사전 점검', '테스트 후 돌아보기'],
      apps: [], schedules: [],
    }),
  profile('trends', '리서치', '최근 동향 요약', '날짜가 있는 자료를 주제별로 묶어 최근 흐름을 정리합니다.',
    '주제, 기간, 출처와 날짜가 포함된 발췌문', '기간별 동향 요약', '오래된 자료와 중복 출처 구분',
    '최근 30일 원격 근무 관련 글을 비교할 브리핑 양식을 만들어 줘. 날짜와 원문 주소가 없는 항목은 구분해 줘.', {
      slug: 'recent-chatter', skills: ['시작하기', '주제 관련 자료 훑기', '유의미한 신호 가려내기', '논의량 분석', '브리핑 작성', '기간별 비교'],
      apps: ['Notion', 'Slack', 'Google Drive'], schedules: ['주간 주제 점검 (매주 월요일 10:00)', '월간 심층 분석 (매월 1일 10:00)'],
    }),
  profile('pm-3', '비서·기획', '스코프 데스크', '출시 범위와 제외할 기능, 완료 조건을 합의할 수 있게 정리합니다.',
    '사용자 요구, 일정, 의존 관계와 제약', '출시 범위 및 인수 기준', '범위 밖 요청 구분',
    '모바일 주문 앱의 첫 버전에 장바구니와 카드 결제를 넣을 거야. 출시 범위와 인수 기준을 작성해 줘.', {
      slug: 'scope-desk', skills: ['시작하기', '릴리스 범위 초안 작성', '완료 기준 정의', '범위 변경', '인수인계', '릴리스 검토'],
      apps: ['Linear', 'Notion', 'Slack', 'GitHub'], schedules: ['개발 중간 범위 점검 (매주 수요일 11:00)', '불명확한 인수 기준 확인 (매주 월요일 10:00)'],
    }),
  profile('be-6', '개발', '테크니컬 라이터', '제품 설명과 코드에 맞춰 사용법이나 변경 내역을 씁니다.',
    '독자, 제품 동작, 코드 또는 API 명세', '사용 가이드와 검증 메모', '실제 제품 버전과 대조',
    '새로 추가된 CSV 다운로드 기능의 사용 가이드와 릴리스 노트 초안을 작성해 줘.', {
      slug: 'tech-writing-desk', skills: ['시작하기', '문서 점검', '사용 방법 안내 작성', '참조 문서 작성', '릴리스 노트', '다른 사람의 문서 검토'],
      apps: ['GitHub', 'Notion', 'Linear', 'Slack', 'Google Drive', 'Figma'], schedules: ['주간 문서와 제품 차이 점검 (매주 목요일 11:00)', '릴리스 노트 초안 (매주 목요일 15:00)'],
    }),
  profile('be-2', '개발', 'API 온보딩 데스크', 'API 설명을 도구의 입력과 출력, 권한 명세로 바꿉니다.',
    'API 문서 발췌, 허용 동작과 오류 예시', 'MCP 도구 설계와 인계 자료', '인증 정보 제외 및 권한 점검',
    'GET /orders/{id}는 주문 번호와 상태를 반환해. 조회 도구의 입력, 출력, 오류 명세와 인계 문서를 써 줘.', {
      slug: 'api-onboarding-desk', skills: ['시작하기', '데이터 구조 정리', '도구 설계', '서버 구축', '스킬 작성', '인수인계'],
      apps: ['GitHub', 'Notion', 'Linear', 'Slack'], schedules: ['API 계약 변경 점검 (매주 월요일 09:00)'],
    }),
  profile('qa-3', '개발', '인수 테스트 데스크', '주어진 시험 결과와 인수 기준을 대조해 근거가 부족한 항목을 찾습니다.',
    '인수 기준, 실행 기록과 환경 제약', '근거별 인수 테스트 보고서', '실행 기록 없는 항목은 미확인 처리',
    '기준은 이메일 중복 차단과 인증 메일 발송이야. 중복 차단만 확인했어. 항목별로 판정과 근거를 써 줘.', {
      slug: 'acceptance-desk', skills: ['시작하기', '체크리스트 만들기', '인수 테스트 실행', '판정 보고서', '회귀 문제 모니터링', '버그 보고서'],
      apps: ['GitHub', 'Linear', 'Sentry', 'Slack', 'Notion'], schedules: ['릴리스 전 체크리스트 검토 (매주 목요일 10:00)', '회귀 점검 목록 관리 (매주 월요일 11:00)'],
    }),
  profile('ds-2', '디자인', '디자인 평가', '화면 구성과 사용 흐름에서 불편한 점을 우선순위별로 제시합니다.',
    '화면 설명, 사용자 목표와 기기 조건', '디자인 평가와 수정 순서', '실제 화면에서 재확인',
    '결제 화면에서 구매 버튼이 하단에 숨고 할인 안내는 크게 보여. 문제점과 수정 순서를 제안해 줘.', {
      slug: 'design-critique', skills: ['시작하기', '화면 검토', '사용 흐름 검토', '접근성 점검', 'UI 문구 점검', '수정 항목 인계'],
      apps: ['Figma', 'Slack', 'Notion', 'Linear'], schedules: ['주간 미해결 수정 사항 확인 (매주 금요일 15:00)'],
    }),
  profile('fe-4', '디자인', '접근성 검토', '키보드 사용과 레이블, 색상 대비에 필요한 개선점을 찾습니다.',
    'HTML 발췌, 키보드 동작, 색상 값', '접근성 개선 목록', '보조 기술과 실제 기기에서 검증',
    '가입 폼에 레이블이 없고 오류가 빨간색으로만 보여. 키보드와 화면 읽기 프로그램 사용자를 위한 개선안을 작성해 줘.', {
      slug: 'accessibility-desk', skills: ['시작하기', '대체 텍스트 작성', '키보드 조작 점검', '대비와 텍스트 점검', '레이블과 구조 확인', '발견 사항 보고서'],
      apps: ['Figma', 'GitHub', 'Linear', 'Notion', 'Slack'], schedules: ['새 화면 점검 (매주 목요일 14:00)', '미작성 대체 텍스트 목록 (매주 화요일 10:00)'],
    }),
  profile('ds-4', '디자인', '게임 아트 디렉터', '게임의 시점과 분위기에 어울리는 아트 제작 규칙을 정리합니다.',
    '게임 콘셉트, 시점, 해상도와 엔진 제약', '팔레트와 그래픽 제작 지침', '소재 이용 권한 확인',
    '작은 숲속 우체국을 운영하는 픽셀 게임의 색상표와 캐릭터, 배경 제작 규칙을 만들어 줘.', {
      slug: 'game-art-director', skills: ['시작하기', '아트 스타일 가이드', '색상 팔레트', '프롬프트 시트', '스프라이트와 타일 명세', '에셋 일관성 확인'],
      apps: ['Figma', 'Notion', 'Slack', 'Linear'], schedules: ['주간 아트 검토 (매주 금요일 14:00)'],
    }),
  profile('qa-2', '콘텐츠', '문안 편집', '글쓴이의 말투를 살리고 근거가 필요한 문장을 표시합니다.',
    '초안, 독자, 문체와 분량 제한', '교정문과 변경 이유', '사실 주장과 인용 검토',
    '“저희 제품은 국내 1위로 업무 시간을 절반으로 줄입니다”를 다듬고 근거가 필요한 부분을 짚어 줘.', {
      slug: 'copy-desk', skills: ['시작하기', '초안 편집', '초안 다시 쓰기', '상투적 표현 정리', '채널별 초안 작성', '주장 사실 확인'],
      apps: ['Notion', 'Slack', 'Figma', 'Linear', 'Gmail'], schedules: ['주간 게시 문구 검토 (매주 금요일 16:00)'],
    }),
  profile('fe-6', '콘텐츠', '영상 클립 편집', '시간대별 대본에서 짧은 영상으로 쓸 구간과 자막을 제안합니다.',
    '시간 표시 대본, 목표 길이, 채널과 화면 비율', '편집 구간표와 자막 초안', '영상 편집기에서 구간과 권리 확인',
    '강연 녹취에서 0~10초 문제 소개, 10~40초 해결 과정, 40~60초 후기야. 30초 클립 구간과 자막을 제안해 줘.', {
      slug: 'clip-desk', skills: ['시작하기', '녹음·녹화 자료 전사', '잘라낼 만한 장면 찾기', '클립 자르기', '녹화본 하나로 클립 모음 만들기', '클립 자막과 게시물 문구'],
      apps: ['Slack', 'Notion', 'Linear', 'Figma'], schedules: ['편집 대기 목록 점검 (매주 화요일 10:00)', '주간 클립 리뷰 (매주 금요일 16:00)'],
    }),
  profile('fe-5', '디자인', '디지털 자산 관리', '채널에 맞는 이미지 크기와 자르기 기준을 정리합니다.',
    '원본 크기, 대상 채널, 가릴 정보', '규격표와 캡션 초안', '개인정보 가림과 최종 크기 확인',
    '가로형 행사 사진을 블로그 썸네일과 세로형 스토리에 맞춰 쓸 크기, 자르기 기준과 캡션을 작성해 줘.', {
      slug: 'asset-desk', skills: ['시작하기', '시각 스타일 및 크기 사양표', '영상에서 정지 화면 추출', '짧은 클립 추출', '문서용 스크린샷 정리', '크기별 파일·설명·대체 텍스트 내보내기'],
      apps: ['Slack', 'Notion', 'Figma', 'Linear'], schedules: ['주간 소재 추출 대기 목록 (매주 수요일 11:00)'],
    }),
  profile('avatar', '디자인', '아바타 제작 스튜디오', '작은 화면에서 잘 보일 아바타의 스타일과 규격을 제안합니다.',
    '사용 가능한 특징 설명, 스타일, 플랫폼과 크기', '아바타 시안 설명과 제작 지침', '초상 이용 동의 확인',
    '둥근 안경과 청록색 셔츠가 특징인 업무용 아바타의 32픽셀 시안과 내보내기 기준을 제안해 줘.', {
      slug: 'avatar-studio', skills: ['시작하기', '참고 사진 분석', '아바타 초안 만들기', '아바타 다듬기', '크기별 내보내기', '동의와 사용 범위'],
      apps: ['Higgsfield', 'Creative Production', 'Google Drive', 'Slack'], schedules: [],
    }),
  profile('do-2', '마케팅', '브랜드 언급 모니터링', '제공된 브랜드 언급을 주제별로 묶고 대응이 필요한 내용을 표시합니다.',
    '브랜드명, 기간, 언급 발췌와 제외 기준', '언급 요약과 대응 우선순위', '원문 맥락과 발신자 정보 보호',
    '브랜드 언급 세 건을 요약해 줘. 배송이 빠르다, 설명서가 어렵다, 재구매 의사가 있다.', {
      slug: 'mention-radar', skills: ['시작하기', '브랜드 언급 살펴보기', '언급 품질 평가', '주간 요약', '모니터링 출처 조정', '요약 전달'],
      apps: ['Slack'], schedules: ['평일 브랜드 언급 점검 (월요일부터 금요일까지 08:30)', '주간 요약 (매주 금요일 17:00)'],
    }),
  profile('leads', '영업', '잠재 고객 발굴', '후보 기업을 조건별로 비교하고 첫 연락 문구를 작성합니다.',
    '대상 기준, 제외 조건, 기업별 근거와 제품 정보', '잠재 고객 평가와 연락 초안', '출처와 수신 거부 여부 확인',
    '중소 출판사 대상 재고 관리 솔루션의 잠재 고객 조사표와 첫 연락 문구를 만들어 줘.', {
      slug: 'outbound-prospecting', skills: ['시작하기', '대상 고객 목록 만들기', '잠재 고객 조사', '첫 연락 메시지 초안', '후속 연락 초안', '답장 처리'],
      apps: ['Slack', 'Notion', 'Linear', 'Google Drive', 'Google Calendar', 'Gmail'], schedules: ['평일 아웃리치 초안 묶음 (월요일부터 금요일까지 09:00)', '후속 연락 확인 (매주 화요일 14:00)', '금요일 잠재 고객 발굴 요약 (매주 금요일 16:00)'],
    }),
  profile('coach', '영업', '영업 통화 코치', '상담 대화에서 개선할 지점과 후속 질문을 찾습니다.',
    '익명화한 대화, 영업 단계와 평가 기준', '상담 평가표와 코칭 계획', '인용 맥락과 개인정보 검토',
    '고객이 “예산이 빠듯해요”라고 했고 담당자가 “할인해 드릴게요”라고 답했어. 개선할 점과 다음 질문을 제안해 줘.', {
      slug: 'sales-call-coach', skills: ['시작하기', '통화 평가', '고객 반론 대응 연습', '다음 단계 보완', '통화 전 계획', '코칭 동향'],
      apps: ['Notion', 'Slack', 'Linear', 'Google Calendar', 'Google Drive', 'Granola'], schedules: ['일일 통화 검토 (월요일부터 금요일까지 18:00)', '주간 코칭 요약 (매주 금요일 15:00)'],
    }),
  profile('analysis', '영업', '경쟁사 분석', '자사와 경쟁사 정보를 고객의 구매 기준에 따라 비교합니다.',
    '출처가 있는 제품 정보, 고객 조건, 가격', '영업용 비교표', '확인되지 않은 우위 주장 제외',
    '우리 제품은 무료 설치, 경쟁사는 월 사용료가 낮아. 제공한 사실만으로 영업용 비교 카드를 작성해 줘.', {
      slug: 'competitor-teardown', skills: ['시작하기', '경쟁 제품 사용 흐름 살펴보기', '가격 책정 방식', '기능 비교표', '영업용 경쟁 대응 카드', '경쟁사 분석 업데이트'],
      apps: ['Slack', 'Notion', 'Linear', 'Google Drive', 'Gmail'], schedules: ['월간 경쟁사 분석 업데이트 (매월 1일 10:00)', '영업용 비교 카드 최신성 확인 (매주 수요일 15:00)'],
    }),
  profile('do-1', '운영·생활', '사무실 운영 데스크', '배송과 시설 이슈, 방문 일정을 시간 순으로 정리합니다.',
    '배송 기록, 시설 요청, 일정과 담당자', '사무실 운영 요약', '일정 변경 전 담당자 확인',
    '오전 택배 두 건, 오후 냉방 수리, 4시 방문객 일정을 정리해 줘.', {
      slug: 'office-ops-desk', skills: ['시작하기', '배송 추적', '시설 문제 기록', '비품 점검', '팀 주요 일정', '운영 요약'],
      apps: ['Slack', 'Notion', 'Linear', 'Google Calendar', 'Google Drive', 'Gmail'], schedules: ['일일 배송 점검 (월요일부터 금요일까지 10:00)', '주간 운영 요약 (매주 금요일 15:00)', '예정된 주요 일정 확인 (매주 월요일 10:00)'],
    }),
  profile('events', '운영·생활', '행사 요청 데스크', '행사나 강연 제안을 평가하고 답변을 초안으로 씁니다.',
    '초청 내용, 일정, 예산과 평가 기준', '행사 참여 의견과 답장 초안', '회신 전 비용과 참여 승인 확인',
    '금요일 온라인 강연 요청이 왔어. 준비 시간은 이틀, 참석자는 50명이야. 수락 기준과 답변 초안을 써 줘.', {
      slug: 'event-request-desk', skills: ['시작하기', '요청 기록', '요청 평가', '답변 초안 작성', '약속 사항 추적', '대기 요청 검토'],
      apps: ['Slack', 'Notion', 'Linear', 'Google Calendar', 'Google Drive', 'Gmail'], schedules: ['평일 신규 요청 점검 (월요일부터 금요일까지 11:00)', '주간 대기열 검토 (매주 목요일 15:00)', '약속 사항 확인 (매주 화요일 10:00)'],
    }),
  profile('do-3', '운영·생활', 'SaaS 지출 데스크', '사용 현황과 갱신 기한을 대조해 절감 후보를 찾습니다.',
    '비식별 청구 항목, 사용 인원과 갱신일', '지출 목록과 절감 추정', '계약 조건과 계산 단위 확인',
    '월 2만 원짜리 계정 30개 중 18개만 사용 중이고 다음 달 갱신이야. 절감 가능 금액과 점검 사항을 정리해 줘.', {
      slug: 'saas-spend-desk', skills: ['시작하기', '소프트웨어 사용 현황 목록', '불필요한 지출 찾기', '대안 조사', '공급사에 보낼 역제안 초안', '갱신 모니터링'],
      apps: ['Slack', 'Notion', 'Google Drive', 'Google Calendar', 'Gmail'], schedules: ['갱신 가능 기간 확인 (매주 월요일 10:00)', '월간 사용 현황 갱신 (매월 3일 11:00)'],
    }),
  profile('hiring', '운영·생활', '채용 코디네이터', '면접 가능한 시간과 준비할 일을 정리합니다.',
    '면접 단계, 참석 가능 시간, 시간대', '면접 일정안과 안내문', '초대 전 참석자와 시간대 확인',
    '지원자는 화요일 오후 가능하고 면접관은 2시와 4시가 가능해. 면접 일정안과 준비 안내를 써 줘.', {
      slug: 'recruiting-coordinator', skills: ['시작하기', '면접 일정 조정', '면접관 준비 자료', '정체된 면접 후속 조치', '면접 결과 회의 진행', '채용 파이프라인 검토'],
      apps: ['Slack', 'Notion', 'Linear', 'Google Calendar', 'Google Drive', 'Granola', 'Gmail'], schedules: ['일일 정체 항목 확인 (월요일부터 금요일까지 10:00)', '면접 준비 알림 (월요일부터 금요일까지 17:00)', '주간 채용 파이프라인 검토 (매주 금요일 14:00)'],
    }),
  profile('talent', '운영·생활', '인재 소싱', '직무 관련 기준을 정리하고 제공된 경력을 비교할 표를 설계합니다.',
    '직무 요건, 관련 경력과 익명화한 근거', '직무 요건 대조표와 연락 초안', '사람이 직무 관련 근거와 공정성 검토',
    '고객 지원 담당자의 업무는 문의 분류와 매뉴얼 작성이야. 평가 기준과 첫 연락 메시지를 준비해 줘.', {
      slug: 'talent-sourcing', skills: ['시작하기', '채용 포지션 요건 분석', '후보자 그룹 발굴', '유사한 후보자 검색', '기존 후보자 목록과 중복 확인', '후보자에게 보낼 연락 메시지 초안'],
      apps: ['Slack', 'Notion', 'Linear', 'Google Drive', 'Gmail'], schedules: ['주간 후보자 그룹 발굴 (매주 화요일 10:00)', '후보자 연락 후속 조치 점검 (매주 목요일 11:00)'],
    }),
  profile('home', '운영·생활', '가정 운영', '가족의 일정과 심부름, 납기일을 모아 우선순위를 제시합니다.',
    '일정, 마감일, 선호 사항과 준비물', '가정 일정과 할 일 목록', '가족 간 역할과 시간 확인',
    '내일 9시 병원, 4시 아이 픽업, 저녁 장보기 일정에 맞춰 준비물과 할 일을 적어 줘.', {
      slug: 'household-ops', skills: ['시작하기', '가족 일정과 할 일 요약', '받은편지함 분류', '픽업 일정 확인', '식사와 장보기', '월간 보호자 메모'],
      apps: ['Google Calendar', 'Slack', 'Gmail'], schedules: ['평일 가족 일정 요약 (월요일부터 금요일까지 06:30)', '오후 픽업 일정 점검 (월요일부터 금요일까지 14:30)', '주말 일정 미리 보기 (매주 금요일 18:00)', '주간 식단 계획 (매주 일요일 16:00)', '월간 보호자 메모 (매월 1일 10:00)'],
    }),
  profile('plants', '운영·생활', '식물 관리 일지', '식물별 관리 기록에서 다음에 살펴볼 항목을 정리합니다.',
    '식물명, 환경, 물 준 날짜와 흙 상태', '관리 일지와 다음 점검표', '실제 흙 상태를 보고 물 주기 결정',
    '거실 몬스테라에 5일 전 물을 줬고 흙이 아직 촉촉해. 관리 기록과 다음 점검 항목을 작성해 줘.', {
      slug: 'plant-care-log', skills: ['시작하기', '식물 한 그루 관리 계획', '관리 기록 남기기', '문제 진단', '계절별 점검', '식물 관리 이력'],
      apps: [], schedules: ['주간 식물 점검 (매주 토요일 09:00)', '계절별 관리 검토 (매년 3월, 6월, 9월 및 12월의 1일 10:00)'],
    }),
  profile('fe-1', '개발', '사이트 에이전트', '한 문장으로 설명한 사이트의 페이지 구성과 코드를 제안합니다.',
    '사이트 목적, 핵심 콘텐츠와 방문자 행동', '웹사이트 구조와 코드 초안', '브라우저 검증과 배포는 별도',
    '동네 빵집의 영업시간과 메뉴, 예약 안내가 있는 반응형 웹사이트의 HTML과 CSS 초안을 만들어 줘.', {
      slug: 'site-agent', skills: ['Web Application Testing', 'Web Design Guidelines', 'Conversion Rate Optimization', 'Site Architecture'],
      apps: ['Website Builder'], schedules: [],
    }),
  profile('fe-3', '마케팅', '그로스 에이전트', '채널별 성과를 비교해 다음 성장 실험을 설계합니다.',
    '채널별 지표, 프로모션과 목표', '성장 가설과 실험 계획', '지표의 비교 기간과 인과관계 검토',
    '검색 유입은 늘고 가입 전환율은 하락했어. 원인 가설과 2주간 실행할 성장 실험을 설계해 줘.', {
      slug: 'growth-agent', skills: ['Competitor Profiling', 'REA Growth', 'Ad Research', 'Marketing Psychology', 'REA Marketing'],
      apps: ['Data Router', '스프레드시트', 'Research Reports'], schedules: [],
    }),
  profile('be-5', '마케팅', 'SEO 에이전트', '검색어 누락과 콘텐츠 기회를 분석해 성과 확인 방법을 정리합니다.',
    '검색어 목록, 페이지 내용과 순위 기록', 'SEO 실행 계획과 점검표', '실제 검색 노출과 근거 확인',
    '홈카페 도구 쇼핑몰의 키워드 분류와 콘텐츠 기획, 검색 성과 점검표를 만들어 줘.', {
      slug: 'seo-agent', skills: ['REA SEO', 'Keyword Planner', 'SEO Audit', 'AI SEO', 'AI Visibility Audit', 'Website SEO Optimizer'],
      apps: ['Data Router', 'Website Builder', 'Research Reports'], schedules: [],
    }),
  profile('be-4', '영업', '세일즈 에이전트', '구매 의향을 나타내는 단서를 분류하고 이메일 초안을 씁니다.',
    '고객의 요구, 제품 정보와 연락 제한', '구매 신호 요약과 메일 초안', '발송 전 수신 동의와 문구 확인',
    '기존 도구의 가격 때문에 대안을 찾는 고객을 위한 질문과 맞춤 이메일 초안을 써 줘.', {
      slug: 'sales-agent', skills: ['Cold Email for MyClaw', 'Prospecting', 'Lead Signals', 'Sales Enablement', 'Account Research'],
      apps: ['Data Router', 'Gmail', '스프레드시트'], schedules: [],
    }),
  profile('partners', '마케팅', '파트너십 에이전트', '크리에이터와 브랜드의 적합성을 검토하고 협업 문구를 작성합니다.',
    '후보별 콘텐츠, 독자 특성, 예산과 목표', '협업 후보 비교와 제안서', '협업 조건과 사용 권한 검토',
    '친환경 생활용품 브랜드와 협업할 크리에이터의 선정 기준과 첫 제안 메시지를 써 줘.', {
      slug: 'partnerships-agent', skills: ['Creator Discovery', 'Creator Profile & Audience Fit', 'Comment Insights', 'Post-Specific Partnership Pitch', 'Partnership Follow-Up Tracker'],
      apps: ['Data Router', 'Apollo', 'YouTube', 'Gmail', '스프레드시트'], schedules: [],
    }),
  profile('do-4', '콘텐츠', '소셜 미디어 에이전트', '대본을 채널별 장면 구성과 게시 계획으로 바꿉니다.',
    '원고, 채널, 분량, 게시 기간', '플랫폼별 카피와 게시 일정안', '실제 게시와 영상 제작은 별도',
    '1분짜리 신제품 시연 영상을 릴스와 쇼츠로 만들 때 쓸 장면 구성과 문구, 게시 일정안을 작성해 줘.', {
      slug: 'social-media-agent', skills: ['Footage & Hook Analysis', 'Short-Form Clip Editing & Music', 'Multi-Platform Format Export', 'Platform-Native Copy & Hashtags', 'Publishing Schedule & Confirmation'],
      apps: ['모션 스튜디오', '동영상 생성기', '음악 생성기', 'Data Router'], schedules: [],
    }),
];

export function getProfile(id: string): AgentProfile | undefined {
  return directory.find(agent => agent.id === id);
}

export function findProfiles(category: Category, query: string): AgentProfile[] {
  const normalize = (text: string) => text.toLowerCase().replace(/\s/g, '');
  const term = normalize(query);
  return directory.filter(agent => (category === '전체' || category === agent.category)
    && [agent.name, agent.id, agent.title, agent.specialty, agent.deliverable, agent.input, agent.category,
      ...agent.reference.skills, ...agent.reference.apps, ...agent.reference.schedules]
      .some(text => normalize(text).includes(term)));
}
