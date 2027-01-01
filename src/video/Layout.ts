// Static markup only. All imported or edited values are assigned with textContent/value.
export const layout = `
<header class="vs-header">
  <div class="vs-brand">
    <svg viewBox="0 0 32 32" width="31" height="31" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#77e8c4"/>
      <path d="M8 10h4v15H8zm6-4h4v19h-4zm6 8h4v11h-4z" fill="#112436"/>
    </svg>
    <h1 id="vs-title" lang="en">Video Studio</h1><span id="vs-project">포트폴리오</span>
  </div>
  <div class="vs-file">
    <input type="file" accept=".json,application/json" id="vs-import" hidden>
    <button id="vs-new">새 프로젝트</button>
    <button id="vs-load">콘티 열기</button>
    <button id="vs-save">콘티 저장</button>
    <button id="vs-close" aria-label="영상 제작 닫기">×</button>
  </div>
</header>
<div class="vs-work">
  <aside class="vs-team" aria-label="프로젝트와 제작 역할">
    <strong>내 프로젝트</strong>
    <div id="vs-meta"></div>
    <h2>제작 역할</h2>
    <div id="vs-roles"></div>
    <p>역할은 작업 분류입니다. 직원의 움직임은 연출입니다.</p>
  </aside>
  <div class="vs-left">
    <section class="vs-preview" aria-label="영상 미리보기">
      <canvas id="vs-canvas" width="1280" height="720" role="img"></canvas>
    </section>
    <div class="vs-transport">
      <button id="vs-play" aria-label="재생"><svg width="17" height="17" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M4 2l14 8-14 8z"/></svg></button>
      <span id="vs-elapsed">00:00</span>
      <input type="range" id="vs-seek" min="0" max="90" value="0" step="0.0416666667" aria-label="재생 위치">
      <span id="vs-length">01:30</span>
    </div>
    <section class="vs-timeline" aria-label="타임라인">
      <div class="vs-line"><h2>타임라인</h2><span id="vs-timeline-info">6개 장면 · 순서 고정</span></div>
      <nav id="vs-strip" aria-label="장면 선택"></nav>
    </section>
  </div>
  <aside class="vs-side">
    <div class="vs-tabs">
      <button id="vs-edit-tab" aria-controls="vs-edit" aria-pressed="true">콘티 편집</button>
      <button id="vs-log-tab" aria-controls="vs-log" aria-pressed="false">작업 기록</button>
    </div>
    <section id="vs-edit">
      <div class="vs-line vs-presets"><button id="vs-preset">1080p 쇼릴 시작</button>
      <span id="vs-project-short"></span></div>
      <p id="vs-relink" role="status"></p>
      <div id="vs-properties">
      <div class="vs-line"><strong id="vs-number"></strong><span id="vs-kind"></span></div>
      <h2 id="vs-scene"></h2>
      <div class="vs-line">
        <label for="vs-caption">장면 자막</label>
        <select id="vs-cuts" aria-label="자막 컷 선택"></select>
      </div>
      <textarea id="vs-caption" rows="3" maxlength="44" spellcheck="false" aria-describedby="vs-privacy"></textarea>
      <div id="vs-parts">
        <button id="vs-insert">컷 추가</button><button id="vs-up" aria-label="컷 앞으로">↑</button>
        <button id="vs-down" aria-label="컷 뒤로">↓</button><button id="vs-delete">삭제</button>
      </div>
      <p id="vs-privacy">공개 가능한 자막만 입력하세요. 장면 안에서 컷별로 시간을 균등 배분합니다.</p>
      <div class="vs-line vs-duration"><label for="vs-seconds">장면 길이</label>
        <div><button id="vs-minus" aria-label="1초 줄이기">−</button>
        <input type="number" min="5" max="30" id="vs-seconds" required><span>초</span>
        <button id="vs-plus" aria-label="1초 늘리기">+</button></div>
      </div>
      <div id="vs-replay" hidden>
        <input type="file" accept=".json,application/json" id="vs-replay-file" hidden>
        <button id="vs-replay-add">업무 기록 JSON 열기</button>
        <button id="vs-replay-save" hidden>익명 기록 JSON 저장</button>
        <button id="vs-replay-remove" hidden>기록 해제</button>
        <p id="vs-replay-info">업무 기록은 원본 영상이 아닙니다. 익명 기록은 콘티에 저장되지 않으며 새 프로젝트에서 다시 연결해야 합니다.</p>
      </div>
      <div id="vs-footage">
        <input id="vs-source-file" type="file" hidden accept=".mp4,video/mp4,image/jpeg,image/png">
        <div class="vs-line"><button id="vs-add">녹화 MP4 연결</button>
          <button id="vs-remove" hidden>연결 해제</button></div>
        <div id="vs-trim" hidden>
          <label for="vs-category">출처 표시</label>
          <select id="vs-category">
            <option value="recording">로컬 녹화</option>
            <option value="module">모듈 실행 · 모의 입력</option>
            <option value="demo">공개 데모 실행</option>
            <option value="mock">모의 소재</option>
          </select>
          <div class="vs-line"><label for="vs-start">시작 시각 (초)</label>
            <input id="vs-start" type="number" step="0.1" min="0" value="0"></div>
        </div>
        <p id="vs-source-info">녹화 파일은 자막·길이 콘티에 저장되지 않습니다. 음성은 제외합니다.</p>
      </div>
      </div>
      <p id="vs-title-info" hidden>타이틀 길이는 고정입니다. 타임라인에서 프로젝트 장면을 선택해 편집하세요.</p>
      <button id="vs-reset">기본 콘티로 복원</button>
    </section>
    <section id="vs-log" hidden>
      <h2>로컬 출력 이력</h2>
      <p>역할은 작업 분류이며 직원 동작은 연출입니다. 마지막 성공본은 다음 성공 전까지 유지됩니다. 새로고침 전 저장하세요.</p>
      <div id="vs-runs"></div>
      <h2>최근 역할별 작업</h2>
      <ol id="vs-events"></ol>
    </section>
    <footer class="vs-export">
      <p id="vs-review" role="status"></p>
      <div id="vs-status" role="status"></div>
      <div id="vs-running" hidden>
        <progress id="vs-progress" value="0" max="100" aria-label="출력 진행률"></progress>
        <button id="vs-stop">출력 취소</button>
      </div>
      <div id="vs-controls">
        <div class="vs-line"><strong>MP4</strong><span id="vs-spec">720p · 24 fps · 무음 · AI 호출 없음</span></div>
        <button id="vs-test" disabled>15초 시험 출력 · 720p</button>
        <button id="vs-full" disabled>90초 MP4 만들기</button>
      </div>
    </footer>
  </aside>
</div>`;
