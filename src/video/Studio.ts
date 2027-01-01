import { promoShots, promoReady, promoCount, type Notice } from './Promo';
import { bookends, captionAt, captionReview, cut, defaultShots, duration, locate, presentationShots,
  scenes, timecode, timelineLength, type ClipRecord, type Shot, validateShots } from './Storyboard';
import { paint } from './Frames';
import { available, getTime, localRecording, sources, type Recording, type Source } from './Recording';
import { loadProject, newProject, sceneId, snapshot, type Binding, type Project, type Receipt } from './Project';
import { encoderFor, supportsMP4 } from './Encoder';
import { produce, type Log, type Output } from './Production';
import { layout } from './Layout';
import { parseReplay, REPLAY_LIMIT, type TaskReplay } from './TaskReplay';
import './studio.css';

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string) => {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
};
const json = (data: unknown) => new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
const badges = { running: '진행 중', completed: '완료', failed: '실패', cancelled: '취소' };
const nameOf = (i: number) => scenes[i]?.[1] ?? bookends[i-6]?.caption ?? '클립 연결';
const clipName = (i: number) => (i < 6 ? 'clip-0' + (i+1) : bookends[i-6].id) + '.mp4';
type Run = { log: Log; actions: Receipt[]; revision: number };

function createStudio() {
  let promo: Notice | undefined;
  let fresh = true;
  const dialog = document.createElement('dialog');
  dialog.id = 'video-studio';
  dialog.setAttribute('aria-labelledby', 'vs-title');
  dialog.innerHTML = layout;
  document.body.append(dialog);
  const el = <T extends HTMLElement = HTMLElement>(name: string) => dialog.querySelector<T>('#vs-' + name)!;
  const btn = (name: string) => el<HTMLButtonElement>(name);
  const canvas = el<HTMLCanvasElement>('canvas');
  const c = canvas.getContext('2d', { alpha: false })!;
  const seek = el<HTMLInputElement>('seek');
  const caption = el<HTMLTextAreaElement>('caption');
  const seconds = el<HTMLInputElement>('seconds');
  const file = el<HTMLInputElement>('import');
  const recordings = new Map<number, Recording>();
  const pending = new Map<number, Binding>();
  const sourceFile = el<HTMLInputElement>('source-file');
  const replayFile = el<HTMLInputElement>('replay-file');
  let replay: TaskReplay | undefined;
  const category = el<HTMLSelectElement>('category');
  const cuts = el<HTMLSelectElement>('cuts');
  const startAt = el<HTMLInputElement>('start');
  let loading = false;
  let invalidEdit = false;
  let project = newProject(defaultShots());
  let shots = project.shots;
  let position = 0, selected = -1, part = -1;
  let playing = false, liveFrame = 0;
  let ready: boolean | undefined, hd = false;
  let job: AbortController | undefined;
  let records: ClipRecord[] = [];
  let success: { run: Run; output: Output } | undefined;
  const history: Run[] = [];
  const urls: string[] = [];
  let origin = performance.now();
  let actions: Receipt[] = [];
  let sealed = false;
  const unavailable = 'H.264 출력에는 WebCodecs를 지원하는 최신 Chromium과 localhost 또는 HTTPS가 필요합니다.';
  const status = (text: string) => { el('status').textContent = text; };
  const total = () => timelineLength(shots, project.wide);
  const rate = () => project.wide ? 30 : 24;
  const at = (i: number) => i === 6 ? 0 : i === 7 ? total()-6 : duration(shots.slice(0,i)) + (project.wide ? 4 : 0);
  const shotAt = (i: number) => shots[i] ?? bookends[i-6];
  const roles = { pm: 'PD · 기획', research: '자료 조사', writer: '작가', designer: '모션 디자인', editor: '편집', qa: 'QA · 검수' };
  const phases = { edit: '편집', attach: '소재 설정', approve: '출력 승인', confirm: '출력 설정', start: '시작',
    finish: '완료', cancel: '취소', fail: '오류' };
  const modes = { actual: '실제', manual: '수동', mock: '모의' };
  const roleCards = Object.entries(roles).map(([id,label], i) => {
    const item = node('div','');
    item.append(node('span',String(i+1).padStart(2,'0')),node('strong',label),node('small','기록 없음'));
    el('roles').append(item);
    return { id, item };
  });
  function presentActivity(entries: Receipt[]) {
    for (const {id,item} of roleCards) {
      const last = entries.slice().reverse().find(e=>e.role === id);
      item.querySelector('small')!.textContent = last ? modes[last.mode]+' · '+phases[last.phase] : '기록 없음';
      item.classList.toggle('vs-active',entries.at(-1)?.role === id);
    }
    el('events').replaceChildren(...entries.slice(-12).reverse().map(e => {
      const line = node('li',roles[e.role] + ' · ' + phases[e.phase] + ' · ' + modes[e.mode]);
      line.append(node('small',e.sceneId.toUpperCase() + '  /  +' + (e.relativeMs/1000).toFixed(1)+'초 · v' + e.version));
      return line;
    }));
  }
  function view(log: boolean) {
    el('edit').hidden = log;
    el('log').hidden = !log;
    btn('edit-tab').setAttribute('aria-pressed', String(!log));
    btn('log-tab').setAttribute('aria-pressed', String(log));
  }
  btn('edit-tab').onclick = () => view(false);
  btn('log-tab').onclick = () => view(true);

  function record(role: Receipt['role'], phase: Receipt['phase'], mode: Receipt['mode'], id: string) {
    // No task text, file metadata, user names, or absolute times in role receipts.
    // Automated UI runs are actual software operations, never human sign-off.
    if (mode === 'manual' && navigator.webdriver) mode = 'actual';
    const previous = actions.at(-1);
    if (phase === 'edit' && previous?.phase === phase && previous.role === role &&
        previous.sceneId === id && previous.version === project.revision) return;
    actions.push({ role, sceneId: id, phase, relativeMs: Math.round(performance.now()-origin),
      mode, version: project.revision });
    presentActivity(actions);
  }
  function changed(role: Receipt['role'], phase: Receipt['phase'] = 'edit') {
    if (sealed) { project.revision++; sealed = false; }
    project.shots = shots;
    records = [];
    record(role, phase, 'manual', sceneId(selected));
    timing();
  }
  const strip = [...scenes.map(([, title,,,color]) => ({ title, color })),
    ...bookends.map(s => ({ title: s.caption, color: '#a6c7fc' }))].map(({title, color}, index) => {
    const pick = node('button', '');
    pick.dataset.scene = String(index);
    pick.style.setProperty('--scene', color);
    const thumbnail = document.createElement('canvas');
    thumbnail.width = 224;
    thumbnail.height = 126;
    pick.append(thumbnail, node('span', (index < 6 ? '0' + (index+1) + '  ' + scenes[index][3] : title)), node('small', ''));
    pick.onclick = () => {
      if (!applyEdits()) return;
      pause();
      position = at(index);
      render();
      view(false);
    };
    pick.title = title;
    return pick;
  });
  el('strip').append(strip[6], ...strip.slice(0,6), strip[7]);
  const pendingThumbnails = new Set<number>();
  function thumbnails(only?: number) {
    const source = document.createElement('canvas');
    source.width = 1280;
    source.height = 720;
    const ctx = source.getContext('2d')!;
    strip.forEach((button, i) => {
      if ((only !== undefined && only !== i) || (i >= 6 && !project.wide)) return;
      const input = recordings.get(i);
      const target = button.querySelector('canvas')!.getContext('2d')!;
      if (pending.has(i) || (input && 'duration' in input.media && (input.media.seeking ||
          input.media.currentTime < input.start || input.media.currentTime >= input.start + shots[i].seconds))) {
        pendingThumbnails.add(i);
        target.clearRect(0,0,224,126);
        return;
      }
      pendingThumbnails.delete(i);
      paint(ctx, i, .49, shotAt(i), [], input, project.wide, replay);
      target.drawImage(source, 0, 0, 1280, 720, 0, 0, 224, 126);
    });
  }
  function outputState() {
    const blocked = !!promo && !promoReady(recordings);
    btn('test').disabled = blocked || !ready || !!pending.size;
    btn('full').disabled = blocked || !ready || !!pending.size || (project.wide && !hd);
  }
  function timing() {
    seek.max = String(total());
    seek.step = String(1 / rate());
    el('length').textContent = timecode(total());
    el('spec').textContent = (project.wide ? '1080p · 30 fps' : '720p · 24 fps') + ' · 무음 · AI 호출 없음';
    el('project').textContent = (promo ? '전체 채팅 · 홍보영상' : project.wide ? '포트폴리오 쇼릴' : '프로젝트') + '  /  ' + project.id.slice(0,6);
    el('meta').textContent = promo ? '승인된 MP4 연결 · ' + promoCount(recordings) + '/5' : (project.wide ? '1080p 쇼릴' : '720p 기본형') + ' · v' + project.revision;
    el('project-short').textContent = '버전 ' + project.revision;
    el('timeline-info').textContent = project.wide ? '오프닝 + 6개 장면 + 엔딩' : '6개 장면 · 순서 고정';
    btn('full').textContent = project.wide && ready && !hd ? '1080p 인코더 미지원' : total() + '초 MP4 만들기';
    btn('preset').textContent = project.wide ? '기본 720p 시작' : '1080p 쇼릴 시작';
    el('relink').textContent = pending.size ?
      [...pending.keys()].map(i=>i+1).join(', ') + '번에 기존 파일을 다시 연결하세요. 연결 전에는 출력할 수 없습니다.' : '';
    strip.forEach((button, i) => {
      button.hidden = i >= 6 && !project.wide;
      const length = shotAt(i).seconds;
      button.style.flexGrow = String(length);
      button.dataset.missing = String(pending.has(i));
      button.querySelector('small')!.textContent = pending.has(i) ? '연결 필요' : length + '초';
      button.setAttribute('aria-label', nameOf(i) + ' · ' + timecode(at(i)) + '부터 ' + length + '초' +
        (pending.has(i) ? ' · 파일 연결 필요' : ''));
    });
    const review = captionReview(shots);
    el('review').textContent = review.length ? review.join(', ') + '번 자막의 한자 표기를 검토하세요.' : '';
    if (!job && !loading) outputState();
  }
  function showSource() {
    const source = recordings.get(selected);
    const missing = pending.get(selected);
    const isImage = source && !('duration' in source.media);
    el('kind').textContent = selected === 5 ? (replay ? '업무 기록 재현' : '직원 동작 연출') :
      missing ? '재연결 필요' : sources[source?.kind ?? 'mock'];
    el('footage').hidden = selected === 5;
    el('replay').hidden = selected !== 5;
    btn('replay-save').hidden = btn('replay-remove').hidden = !replay;
    el('replay-info').textContent = replay
      ? '기록 ' + replay.tasks.length + '건 · 익명화 · 시간 압축 · 현재 기록상 모드 분류 · 실제 촬영 및 독립 검증 아님. 콘티 저장 후 다시 연결하세요.'
      : '업무 기록 4 MiB, 최대 50건/2,000 이벤트. 원본 영상이 아니며 익명 기록은 콘티에 저장되지 않습니다.';
    el('trim').hidden = !source || !!isImage;
    btn('remove').hidden = !source && !missing;
    btn('remove').textContent = missing ? '모의로 전환' : '연결 해제';
    btn('add').textContent = source ? '소재 교체' : missing ? '파일 재연결' : 'MP4 · 이미지 연결';
    category.value = source?.kind ?? 'recording';
    startAt.value = String(source?.start ?? 0);
    startAt.max = source && !isImage ? String(Math.max(0,available(source)-shots[selected].seconds)) : '0';
    el('source-info').textContent = (source && !isImage ? available(source).toFixed(1) + '초 · ' : '') +
      'MP4(256 MiB), PNG·JPEG(16 MiB) 지원. 음성 제외. 콘티에 구간·출처·파일 체크섬만 저장합니다.';
  }
  function updateReplay() {
    changed('research','attach');
    showSource();
    thumbnails(5);
    render();
  }
  btn('replay-add').onclick = () => { pause(); replayFile.click(); };
  replayFile.onchange = async () => {
    const input = replayFile.files?.[0];
    replayFile.value = '';
    if (!input || selected !== 5 || job || loading || !applyEdits()) return;
    pause();
    loading = true;
    busy(true);
    el('running').hidden = true;
    try {
      if (input.size > REPLAY_LIMIT) throw new Error();
      const candidate = parseReplay(await input.text());
      // Keep only the anonymized validated projection, never the original text.
      replay = candidate;
      updateReplay();
      status('익명 업무 기록을 연결했습니다. 실제 촬영 및 독립 검증 결과는 아닙니다.');
    } catch { status('업무 기록 형식·시간·순서 또는 용량을 확인하세요. 기존 연결은 유지됩니다.'); }
    finally { loading = false; busy(false); }
  };
  btn('replay-remove').onclick = () => {
    if (!job && !loading && replay && applyEdits()) {
      replay = undefined;
      updateReplay();
      status('업무 기록 연결을 해제했습니다.');
    }
  };
  btn('replay-save').onclick = () => {
    if (!job && !loading && replay) {
      const a = link('task-replay.json',json(replay),'익명 업무 기록');
      a.click();
    }
  };

  function detach(index: number) {
    const source = recordings.get(index);
    if (source) {
      if ('duration' in source.media) source.media.onseeked = null;
      source.release();
      recordings.delete(index);
    }
  }
  function updateSource() {
    changed('research', 'attach');
    showSource();
    thumbnails(selected);
    render();
    status(ready === false ? unavailable : '');
  }
  btn('add').onclick = () => { pause(); sourceFile.click(); };
  sourceFile.onchange = async () => {
    const input = sourceFile.files?.[0];
    sourceFile.value = '';
    if (job || loading || !input || selected >= 5 || !applyEdits()) return;
    if (!window.confirm('공개 사용 권한이 있고 개인정보·회사 자료·인증 정보가 없는 화면인가요? 음성은 제외합니다.')) return;
    const index = selected;
    pause();
    loading = true;
    busy(true);
    el('running').hidden = true;
    status('소재와 기존 파일의 일치 여부를 확인하고 있습니다.');
    try {
      const candidate = await localRecording(input);
      const expected = pending.get(index);
      if (expected && (expected.digest !== candidate.digest ||
          (expected.kind === 'still') !== (candidate.kind === 'still'))) {
        candidate.release();
        status('콘티에 기록된 파일과 다릅니다. 원본 파일을 선택하세요.');
        return;
      }
      if (expected) { candidate.kind = expected.kind; candidate.start = expected.start; }
      if (candidate.start + shots[index].seconds > available(candidate) + .001) {
        candidate.release();
        status('선택한 영상이 장면보다 짧습니다. 기존 소재는 유지됩니다. 장면 길이를 먼저 줄이세요.');
        return;
      }
      // Only release the previous recording after the candidate passes every check.
      detach(index);
      pending.delete(index);
      recordings.set(index, candidate);
      if ('duration' in candidate.media) candidate.media.onseeked = () => {
        if (job || !dialog.open) return;
        if (pendingThumbnails.has(index)) thumbnails(index);
        if (selected === index) render();
      };
      if (expected) {
        record('research', 'attach', 'manual', sceneId(index));
        timing(); showSource(); thumbnails(index); render(); status('');
      } else updateSource();
    } catch { status('5초 이상 재생 가능한 MP4 또는 PNG·JPEG 파일을 선택하세요.'); }
    finally { loading = false; busy(false); }
  };
  btn('remove').onclick = () => {
    if (job || loading) return;
    if (pending.has(selected) && !window.confirm('기존 연결 정보와 구간을 지우고 모의 소재로 바꿀까요?')) return;
    pause();
    pending.delete(selected);
    detach(selected);
    updateSource();
    applyEdits();
  };
  category.onchange = () => {
    const source = recordings.get(selected);
    if (job || loading || !source || source.kind === 'still' || category.value === 'still' || !Object.hasOwn(sources, category.value)) return;
    if (!applyEdits()) { category.value = source.kind; return; }
    source.kind = category.value as Source;
    updateSource();
  };
  startAt.oninput = () => { pause(); applyEdits(); };
  function render() {
    const {index, t} = locate(shots, position, project.wide);
    const shot = shotAt(index);
    if (selected !== index) {
      selected = index;
      part = -1;
      el('properties').hidden = index >= 6;
      el('title-info').hidden = index < 6;
      if (index < 6) {
        el('number').textContent = 'SCENE   0' + (index+1) + '  /  06';
        showSource();
        el('scene').textContent = nameOf(index);
        seconds.value = String(shot.seconds);
      }
      strip.forEach((button, i) => button.setAttribute('aria-current', String(i === index)));
      const holder = el('strip');
      const active = strip[index];
      if (active.offsetLeft < holder.scrollLeft || active.offsetLeft + active.offsetWidth > holder.scrollLeft + holder.clientWidth)
        holder.scrollLeft = active.offsetLeft - 10;
    }
    if (index < 6) {
      const count = 1 + (shot.parts?.length ?? 0);
      const nextPart = Math.min(count-1, Math.floor(t*count));
      if (part !== nextPart) {
        part = nextPart;
        caption.value = captionAt(shot, t);
        cuts.replaceChildren(...Array.from({length:count}, (_, i) =>
          new Option('컷 ' + (i+1) + ' / ' + count, String(i))));
        cuts.value = String(part);
      }
    }
    seek.value = String(position);
    seek.setAttribute('aria-valuetext', timecode(position) + ' · ' + nameOf(index));
    el('elapsed').textContent = timecode(position);
    canvas.setAttribute('aria-label', nameOf(index) + ' · ' + (index === 5 && replay ? '익명 업무 기록 재현 · 실제 촬영 아님' : captionAt(shot,t)));
    if (pending.has(index)) {
      c.fillStyle = '#101b29'; c.fillRect(0, 0, canvas.width, canvas.height);
      c.fillStyle = '#91efd3'; c.font = 'bold 38px sans-serif';
      c.fillText(nameOf(index) + ' · 원본 파일을 다시 연결하세요', 60,360,1150);
      return;
    }
    const recording = recordings.get(index);
    if (recording && 'duration' in recording.media && !job) {
      const time = getTime(recording, shot.seconds, t, rate());
      if (recording.media.seeking || Math.abs(recording.media.currentTime - time) > .0001) {
        if (!recording.media.seeking) recording.media.currentTime = time;
        return;
      }
    }
    paint(c, index, t, shot, records, recording, project.wide, replay);
  }
  function pause() {
    cancelAnimationFrame(liveFrame);
    playing = false;
    btn('play').setAttribute('aria-label', '재생');
    btn('play').querySelector('path')!.setAttribute('d', 'M4 2l14 8-14 8z');
  }
  function toggle() {
    if (playing) return pause();
    if (!applyEdits()) return;
    if (position >= total()) position = 0;
    playing = true;
    btn('play').setAttribute('aria-label', '일시정지');
    btn('play').querySelector('path')!.setAttribute('d', 'M4 3h4v14H4zM12 3h4v14h-4z');
    const start = performance.now() - position * 1000;
    let prev = -1;
    function advance(now: number) {
      position = Math.max(0, Math.min(total(), (now-start)/1000));
      const frame = Math.floor(position * rate());
      if (frame !== prev) render();
      prev = frame;
      if (position >= total()) pause();
      else liveFrame = requestAnimationFrame(advance);
    }
    liveFrame = requestAnimationFrame(advance);
  }
  btn('play').onclick = toggle;
  seek.oninput = () => {
    pause();
    const next = seek.valueAsNumber;
    if (applyEdits()) { position = next; render(); }
    else seek.value = String(position);
  };
  const words = (shot: Shot) => [shot.caption, ...shot.parts ?? []];
  function setParts(parts: string[], index: number, length: number) {
    const draft = shots.slice();
    draft[selected] = { id: shots[selected].id, seconds: length, caption: parts[0],
      ...(parts.length > 1 ? { parts: parts.slice(1) } : {}) };
    const next = validateShots(draft);
    const source = recordings.get(selected);
    if (source && 'duration' in source.media) {
      const max = available(source) - length;
      startAt.max = String(Math.max(0, max));
      if (!startAt.checkValidity() || !Number.isFinite(startAt.valueAsNumber) || max < -.001)
        throw new Error('녹화의 시작 시각과 길이를 확인하세요. 사용할 구간이 부족합니다.');
    }
    const trimmed = source && (source.start !== startAt.valueAsNumber || shots[selected].seconds !== length);
    const moved = part !== index || parts.length !== words(shots[selected]).length;
    if (invalidEdit) { invalidEdit = false; status(ready === false ? unavailable : ''); }
    if (JSON.stringify(next[selected]) === JSON.stringify(shots[selected]) && !trimmed && !moved) return;
    if (source) source.start = startAt.valueAsNumber;
    const resized = shots[selected].seconds !== length;
    shots = next;
    changed(trimmed || resized ? 'editor' : moved ? 'designer' : 'writer');
    status(ready === false ? unavailable : '');
    if (moved || resized) {
      part = -1;
      position = at(selected) + Math.ceil(length * rate() * index / parts.length) / rate();
    }
    render();
    if (trimmed) thumbnails(selected);
  }
  function applyEdits() {
    if (selected < 0 || job || loading) return false;
    if (selected >= 6) return true;
    try {
      const parts = words(shots[selected]);
      parts[part] = caption.value;
      setParts(parts, part, seconds.valueAsNumber);
      return true;
    } catch (error) {
      invalidEdit = true;
      status((error as Error).message);
      return false;
    }
  }
  cuts.onchange = () => {
    pause();
    if (!applyEdits()) { cuts.value = String(part); return; }
    const target = Number(cuts.value), shot = shots[selected];
    position = at(selected) + Math.ceil(shot.seconds * rate() * target / words(shot).length) / rate();
    render();
  };
  for (const action of ['insert','delete','up','down']) {
    btn(action).onclick = () => {
      pause();
      if (!applyEdits() || selected >= 6) return;
      const parts = words(shots[selected]);
      let next = part;
      if (action === 'insert') {
        if (parts.length >= 5) return status('장면마다 컷을 5개까지 만들 수 있습니다.');
        parts.splice(++next,0,'새 자막을 입력하세요.');
      } else if (action === 'delete') {
        if (parts.length === 1) return status('장면마다 컷이 하나 이상 필요합니다.');
        parts.splice(part,1);
        next = Math.min(part,parts.length-1);
      } else {
        next += action === 'up' ? -1 : 1;
        if (next < 0 || next >= parts.length) return;
        [parts[next], parts[part]] = [parts[part], parts[next]];
      }
      setParts(parts, next, shots[selected].seconds);
      if (action === 'insert') { caption.focus(); caption.select(); }
    };
  }
  for (const field of [caption, seconds]) {
    field.onfocus = pause;
    field.oninput = () => { pause(); applyEdits(); };
  }
  for (const [name, delta] of [['minus', -1], ['plus', 1]] as const) {
    btn(name).onclick = () => {
      pause();
      seconds.value = String(Math.max(5, Math.min(30, (seconds.valueAsNumber || shots[selected].seconds) + delta)));
      applyEdits();
    };
  }

  function replace(next: Project, restored = false, incoming?: Notice) {
    if (job || loading) return false;
    if (!(incoming && fresh) &&
        !window.confirm('프로젝트를 교체하면 저장하지 않은 편집과 출력 링크가 사라집니다. 계속할까요?')) return false;
    promo?.('closed', '콘티를 교체해 연결을 종료했습니다.');
    promo = incoming;
    pause();
    for (const i of recordings.keys()) detach(i);
    pending.clear();
    replay = undefined;
    for (const b of next.bindings) pending.set(b.index,b);
    project = next;
    shots = project.shots;
    actions = [];
    origin = performance.now();
    sealed = restored;
    record('pm', 'edit', 'manual', 'master');
    invalidEdit = false;
    history.length = 0;
    success = undefined;
    showRuns();
    records = [];
    position = 0;
    selected = -1;
    status(ready === false ? unavailable : '');
    timing();
    thumbnails();
    render();
    view(false);
    return true;
  }
  btn('preset').onclick = () => replace(project.wide ? newProject(defaultShots()) : newProject(presentationShots(),true));
  btn('new').onclick = btn('reset').onclick = () => replace(newProject(defaultShots()));
  btn('load').onclick = () => { pause(); file.click(); };
  file.onchange = async () => {
    const input = file.files?.[0];
    file.value = '';
    if (!input || job || loading) return;
    pause();
    loading = true;
    busy(true);
    el('running').hidden = true;
    try {
      if (input.size > 8192) throw new Error();
      const document = loadProject(await input.text());
      loading = false;
      replace(document, true);
    } catch { status('콘티 형식, 장면 순서, 자막과 용량(8 KB 이내)을 확인하세요.'); }
    finally { loading = false; busy(false); }
  };
  btn('save').onclick = () => {
    if (!applyEdits()) return;
    const anchor = node('a', '콘티 저장');
    const data = json(snapshot(project,recordings,pending));
    if (data.size > 8192) return status('콘티 파일이 8 KB를 넘습니다. 자막을 줄여 주세요.');
    sealed = true;
    anchor.href = URL.createObjectURL(data);
    anchor.download = 'storyboard.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 5000);
  };

  function link(name: string, file: Blob, label: string) {
    const a = node('a', label);
    a.download = name;
    a.href = URL.createObjectURL(file);
    urls.push(a.href);
    return a;
  }
  function showRuns() {
    for (const url of urls.splice(0)) URL.revokeObjectURL(url);
    const list = el('runs');
    list.replaceChildren();
    if (!history.length) list.append(node('p', '아직 출력한 영상이 없습니다.'));
    for (const [i, run] of history.entries()) {
      const log = run.log;
      const output = success?.run === run ? success.output : undefined;
      const container = node('details','');
      container.open = i === 0 || !!output;
      const length = log.seconds.reduce((n,s) => n+s,0);
      container.append(node('summary', 'v' + run.revision + ' · ' + (log.test ? '시험' : '본편') + ' · ' + length +
        '초 · ' + badges[log.status] + '  ' + new Date(log.started).toLocaleTimeString('ko-KR',{hour12:false})));
      if (output) container.append(link('portfolio.mp4',output.video,'완성본 MP4 저장  ↓'));
      const steps = node('ol','');
      for (const stage of log.stages) {
        const final = stage.index === log.seconds.length;
        const title = final ? '클립 연결' : nameOf(stage.index);
        const kind = log.sources[stage.index];
        const line = node('li','');
        if (stage.frames !== undefined) {
          const clip = output?.clips[stage.index];
          const label = final ? '합본' : kind === 'replay' ? '기록 재생' : kind === 'title' ? '타이틀' : sources[kind];
          line.append(clip ? link(clipName(stage.index),clip,title + '  ↓') : node('span',title),
            node('small',label + ' · ' + stage.frames + '프레임 · ' + (stage.elapsedMs/1000).toFixed(1)+'초 경과'));
        } else if (stage === log.stages.at(-1)) line.append(node('span',title + ' · ' + badges[log.status]));
        else continue;
        steps.append(line);
      }
      container.append(steps);
      if (log.status !== 'running') {
        container.append(link('record.json',json(log),'작업 기록 JSON 저장'),
          link('activity.json',json(run.actions),'역할·단계 기록 저장'));
      }
      list.append(container);
    }
  }
  function busy(running: boolean) {
    for (const control of [caption, seconds, category, cuts, startAt, seek, ...strip,
      ...['insert','delete','up','down','preset','new','add','remove','play','minus','plus','load','save','reset','test','full','replay-add','replay-save','replay-remove'].map(btn)])
      control.disabled = running;
    if (!running) outputState();
    el('controls').hidden = running;
    el('running').hidden = !running;
    btn('close').disabled = running;
  }
  async function start(test: boolean) {
    if (job || loading || (promo && !promoReady(recordings)) || !ready || !applyEdits() || pending.size || (project.wide && !test && !hd)) return;
    pause();
    for (const [index, source] of recordings) {
      if (source.start + shots[index].seconds > available(source) + .001) {
        status((index+1) + '번 녹화의 시작 시각과 길이를 확인하세요.');
        return;
      }
    }
    if (shots.some(shot => words(shot).includes('새 자막을 입력하세요.'))) {
      status('새 컷의 기본 문구를 실제 자막으로 바꿔 주세요.');
      return;
    }
    if ((!test || success) && !window.confirm('공개 가능한 소재와 자막을 검토하고 이번 버전의 출력을 승인할까요? 성공 시 이전 영상 링크가 교체됩니다.')) return;
    const controller = new AbortController();
    job = controller;
    sealed = true;
    const wide = project.wide && !test;
    const totalFrames = (duration(cut(shots,test)) + (wide ? 10 : 0)) * (wide ? 30 : 24);
    const oldRecords = records;
    records = [];
    busy(true);
    view(true);
    btn('stop').focus({preventScroll:true});
    el('log').scrollTop = 0;
    if (!test || success) record('qa',navigator.webdriver ? 'confirm' : 'approve','manual','master');
    promo?.('running', (test ? 15 : total()) + '초 영상 출력 중');
    const receipt = actions.slice();
    let events = 0;
    let active: Run | undefined;
    try {
      const encode = encoderFor(recordings, shots.map(s => s.seconds), wide, project.wide, replay);
      const output = await produce(shots, test, encode, controller.signal, (log, frames) => {
        if (!active) {
          active = {log, actions:receipt,revision:project.revision};
          history.unshift(active);
          if (history.length > 6) history.splice(history.at(-1) === success?.run ? history.length-2 : history.length-1,1);
        }
        if (events !== log.stages.length) {
          const stage = log.stages.at(-1)!;
          const last = stage.index === log.seconds.length;
          const id = last ? 'master' : sceneId(stage.index);
          const phase = log.status === 'cancelled' ? 'cancel' : log.status === 'failed' ? 'fail' :
            stage.frames === undefined ? 'start' : 'finish';
          const role = last || stage.index < 5 ? 'editor' : 'designer';
          const relativeMs = Math.round(performance.now() - origin);
          if (!last && phase === 'start' && (log.sources[stage.index] === 'mock' ||
            (project.wide && stage.index === 2 && log.sources[2] === 'module')))
            receipt.push({role:'designer', sceneId:id, phase:'start', relativeMs, mode:'mock', version:project.revision});
          receipt.push({role,sceneId:id,phase,relativeMs,mode:'actual',version:project.revision});
          presentActivity(receipt);
          events = log.stages.length;
          showRuns();
        }
        const percent = Math.floor(frames * 100 / totalFrames);
        el<HTMLProgressElement>('progress').value = percent;
        const index = log.stages.at(-1)!.index;
        status((index === log.seconds.length ? '클립 연결' : nameOf(index)) + ' · ' + percent + '%');
      }, shots.map((_,i) => recordings.get(i)?.kind ?? 'mock'), wide);
      if (!active) throw new Error('출력 기록 없음');
      success = {run: active, output};
      records = output.records;
      position = at(5) + shots[5].seconds / 2;
      view(true);
      promo?.('completed', (test ? '시험판 ' : '본편 ') + (test ? 15 : total()) + '초 · ' + totalFrames + '프레임 · MP4 완성', output.video);
      status((test ? 15 : total()) + '초 MP4 완성 · 새로고침 전에 저장하세요.');
    } catch {
      promo?.(controller.signal.aborted ? 'cancelled' : 'failed', controller.signal.aborted ? '출력 취소' : '출력 실패 · 소재를 확인한 뒤 다시 시도하세요.');
      records = oldRecords;
      status((controller.signal.aborted ? '출력을 취소했습니다.' : '출력 실패 · 인코더와 파일을 확인한 후 다시 시도하세요.') +
        (success ? ' 직전 성공본을 유지했습니다.' : ''));
    } finally {
      job = undefined;
      busy(false);
      render();
      showRuns();
      el('log').scrollTop = 0;
    }
  }
  btn('test').onclick = () => void start(true);
  btn('full').onclick = () => void start(false);
  btn('stop').onclick = () => job?.abort();
  btn('close').onclick = () => dialog.close();
  dialog.addEventListener('keydown', e => e.stopPropagation());
  dialog.oncancel = event => { if (job || loading) event.preventDefault(); };
  dialog.onclose = pause;
  timing();
  thumbnails();
  showRuns();
  presentActivity(actions);
  Promise.all([supportsMP4(), supportsMP4(true)]).then(([supported,full]) => {
    ready = supported;
    hd = full;
    dialog.dataset.encoder = supported ? 'ready' : 'unsupported';
    if (!ready) status(unavailable);
    timing();
  });
  return (incoming?: Notice) => {
    if (incoming) {
      if (dialog.open || !replace(newProject(promoShots(),true), false, incoming)) return false;
      incoming('waiting','90초 홍보 콘티 접수 · MP4 5개 연결 및 출력 승인 대기');
      status('전체 채팅 요청 · MP4 5개를 연결하고 출처와 자막을 확인하세요.');
    }
    fresh = false;
    dialog.showModal();
    render();
    return true;
  };
}

let open: ReturnType<typeof createStudio> | undefined;
export function openStudio(incoming?: Notice) {
  open ??= createStudio();
  return open(incoming);
}
