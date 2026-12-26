import { securityScanner, Vulnerability } from './SecurityScanner';

const MAX_LINE_LENGTH = 2000;

/** unified diff에서 추가된 줄만 검사한다. 줄 번호는 변경 후 파일 기준이다. */
export function scanDiff(diff: string): { files: number; addedLines: number; findings: Vulnerability[] } {
  const files = new Set<string>();
  const findings: Vulnerability[] = [];
  let addedLines = 0;
  let file = '';
  let line = 0;
  let inHunk = false;

  for (const text of diff.split('\n')) {
    if (text.startsWith('diff --git ')) {
      inHunk = false;
    } else if (!inHunk && text.startsWith('+++ ')) {
      file = text.slice(4).replace(/^b\//, '');
    } else if (text.startsWith('@@')) {
      line = Number(/\+(\d+)/.exec(text)?.[1] ?? 1);
      inHunk = true;
    } else if (inHunk && text.startsWith('+')) {
      files.add(file);
      addedLines++;
      for (const finding of securityScanner.scan(text.slice(1, MAX_LINE_LENGTH + 1), file)) {
        findings.push({ ...finding, line });
      }
      line++;
    } else if (inHunk && text.startsWith(' ')) {
      line++;
    }
  }
  return { files: files.size, addedLines, findings };
}
