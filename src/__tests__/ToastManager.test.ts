import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastManager } from '../core/ToastManager';

/** Only the DOM calls that ToastManager makes. */
function fakeElement() {
  const element = {
    id: '', className: '', textContent: '', children: [] as unknown[],
    classList: { add: vi.fn(), remove: vi.fn() },
    addEventListener: vi.fn(),
    appendChild(child: unknown) { element.children.push(child); return child; },
  };
  return element;
}

describe('ToastManager', () => {
  let body: ReturnType<typeof fakeElement>;

  beforeEach(() => {
    vi.useFakeTimers();
    body = fakeElement();
    vi.stubGlobal('document', {
      body,
      createElement: () => fakeElement(),
      getElementById: (id: string) => (body.children as Array<{ id: string }>).find(child => child.id === id) ?? null,
    });
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => callback());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows notifications without a separate init call', () => {
    const toasts = new ToastManager();
    toasts.success('완료', '결과 확인');
    toasts.error('업무 실패', '연결 오류');

    expect(body.children).toHaveLength(1);
    const container = body.children[0] as ReturnType<typeof fakeElement>;
    expect(container.className).toBe('toast-container');
    expect(container.children.map(child => (child as { className: string }).className))
      .toEqual(['toast toast-success', 'toast toast-error']);
  });
});
