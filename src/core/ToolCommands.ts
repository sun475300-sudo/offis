import { EventType, IEventBus, TaskInfo } from '../types';
import type { CLIContext } from './CLICommandRegistry';
import { logger, LogLevel } from './Logger';
import { AuditAction, auditTrail } from '../services/AuditTrail';
import { profiler } from '../services/PerformanceProfiler';
import { scanDiff } from '../services/DiffScan';

const LIST_LIMIT = 20;

const ACTION_LABELS: Partial<Record<AuditAction, string>> = {
  task_create: '업무 생성',
  task_complete: '업무 완료',
  task_fail: '업무 실패',
  code_review: '보안 점검',
  config_change: '실행 모드 변경',
};

/** 업무 이벤트를 작업 이력에 남긴다. */
export function recordTaskHistory(eventBus: IEventBus, getTask: (id: string) => TaskInfo | undefined): void {
  eventBus.on<{ tasks: TaskInfo[] }>(EventType.TasksParsed, ({ payload }) => {
    for (const task of payload.tasks) auditTrail.log('task_create', 'task', task.id, { text: task.description });
  });
  eventBus.on<{ taskId: string }>(EventType.TaskCompleted, ({ payload }) => {
    auditTrail.logSuccess('task_complete', 'task', payload.taskId, { text: getTask(payload.taskId)?.description ?? payload.taskId });
  });
  eventBus.on<{ taskId: string; reason?: string }>(EventType.TaskFailed, ({ payload }) => {
    auditTrail.logFailure('task_fail', 'task', payload.taskId, { text: payload.reason ?? '원인 미확인' });
  });
}

function formatTime(timestamp: number | Date): string {
  return new Date(timestamp).toLocaleTimeString('ko-KR', { hour12: false });
}

function saveText(text: string, filename: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function registerToolCommands(
  { cliEngine, gitHubService }: Pick<CLIContext, 'cliEngine' | 'gitHubService'>,
  overlays: { togglePerformance: () => void; toggleCharts: () => void },
): void {
  cliEngine.registerCommand({
    name: 'perf',
    aliases: ['성능'],
    description: '성능 표시(FPS·메모리) 켜기/끄기',
    usage: '/perf',
    handler: async () => {
      overlays.togglePerformance();
      return '성능 표시를 전환했습니다.';
    },
  });

  cliEngine.registerCommand({
    name: 'chart',
    aliases: ['차트', '통계'],
    description: '직원 상태·역할별 통계 차트 켜기/끄기',
    usage: '/chart',
    handler: async () => {
      overlays.toggleCharts();
      return '통계 차트를 전환했습니다.';
    },
  });

  cliEngine.registerCommand({
    name: 'audit',
    aliases: ['이력'],
    description: '이 창에서 처리한 최근 작업 이력',
    usage: '/audit',
    handler: async () => {
      const entries = auditTrail.get();
      if (!entries.length) return '이 창을 연 뒤 기록된 작업이 없습니다.';
      return [
        `작업 이력 ${entries.length}건 (최근 ${Math.min(entries.length, LIST_LIMIT)}건 표시)`,
        ...entries.slice(0, LIST_LIMIT).map(entry =>
          `  ${formatTime(entry.timestamp)} ${ACTION_LABELS[entry.action] ?? entry.action} — ${String(entry.details?.text ?? '').slice(0, 60)}`),
      ].join('\n');
    },
  });

  cliEngine.registerCommand({
    name: 'logs',
    aliases: ['로그'],
    description: '실행 로그 요약, 최근 오류 보기, 파일 저장',
    usage: '/logs [error|save]',
    handler: async (args) => {
      if (args[0] === 'save') {
        saveText(logger.exportLogs(), 'offis-logs.txt');
        return `실행 로그 ${logger.getLogs().length}줄을 파일로 저장했습니다.`;
      }
      const errors = [...logger.getLogs(LogLevel.ERROR), ...logger.getLogs(LogLevel.FATAL)];
      if (args[0] === 'error') {
        if (!errors.length) return '기록된 오류가 없습니다.';
        return errors.slice(-LIST_LIMIT).map(entry => `  ${formatTime(entry.timestamp)} ${entry.message}`).join('\n');
      }
      return `실행 로그 ${logger.getLogs().length}줄, 오류 ${errors.length}건. /logs error 로 오류를 보고 /logs save 로 저장합니다.`;
    },
  });

  cliEngine.registerCommand({
    name: 'profile',
    aliases: ['측정'],
    description: 'AI 호출과 GitHub 요청의 소요시간',
    usage: '/profile',
    handler: async () => {
      const stats = profiler.getStats();
      if (!stats.length) return '아직 측정된 호출이 없습니다.';
      return stats.map(s =>
        `  ${s.name}: ${s.count}회, 평균 ${(s.avgDuration / 1000).toFixed(1)}초, 최대 ${(s.maxDuration / 1000).toFixed(1)}초`).join('\n');
    },
  });

  cliEngine.registerCommand({
    name: 'scan',
    aliases: ['보안점검'],
    description: 'GitHub PR에서 추가된 줄의 보안 위험 후보 찾기',
    usage: '/scan <owner/repo> <pr_number>',
    handler: async (args) => {
      const [owner, repo, extra] = (args[0] ?? '').split('/');
      const prNumber = Number(args[1]);
      if (!owner || !repo || extra !== undefined || !Number.isInteger(prNumber) || prNumber < 1) {
        throw new Error('사용법: /scan <owner/repo> <pr_number>');
      }
      const target = `${owner}/${repo} PR #${prNumber}`;
      // 저장소나 번호가 틀리면 여기서 원인을 알 수 있다. getPRDiff는 오류를 빈 문자열로 바꾼다.
      await gitHubService.getPullRequest(owner, repo, prNumber);
      const diff = await gitHubService.getPRDiff(owner, repo, prNumber);
      if (!diff.trim()) throw new Error(`${target}의 변경 내용을 가져오지 못했습니다.`);

      const { files, addedLines, findings } = scanDiff(diff);
      auditTrail.log('code_review', 'pull_request', target, { text: `${target}, 후보 ${findings.length}건` });
      return [
        `${target}: 파일 ${files}개, 추가된 ${addedLines}줄에서 위험 후보 ${findings.length}건`,
        // 비밀값이 화면과 로그에 남지 않도록 찾은 코드는 출력하지 않는다.
        ...findings.slice(0, LIST_LIMIT).map(f => `  [${f.severity}] ${f.file}:${f.line} ${f.description} ${f.recommendation}`),
        ...(findings.length > LIST_LIMIT ? [`  외 ${findings.length - LIST_LIMIT}건`] : []),
        '문자열 규칙으로 찾은 후보이므로 직접 확인해야 합니다. 후보가 없어도 안전하다는 뜻은 아닙니다.',
      ].join('\n');
    },
  });
}
