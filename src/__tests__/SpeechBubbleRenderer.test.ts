import { describe, expect, it, vi } from 'vitest';
import * as PIXI from 'pixi.js';
import { SpeechBubbleRenderer } from '../rendering/SpeechBubbleRenderer';

vi.mock('pixi.js', () => {
  class Container {
    children: Container[] = [];
    parent: Container | null = null;
    x = 0;
    y = 0;
    alpha = 1;
    destroyed = false;
    addChild(child: Container) { child.parent?.removeChild(child); child.parent = this; this.children.push(child); return child; }
    removeChild(child: Container) { this.children = this.children.filter(item => item !== child); child.parent = null; return child; }
    destroy(options?: { children?: boolean }) { this.destroyed = true; if (options?.children) this.children.forEach(child => child.destroy()); this.children = []; }
  }
  class Graphics extends Container {
    beginFill() {} lineStyle() {} drawRoundedRect() {} moveTo() {} lineTo() {} endFill() {}
  }
  class Text extends Container {
    width = 80;
    height = 14;
    constructor(public text: string) { super(); }
  }
  return { Container, Graphics, Text };
});

describe('SpeechBubbleRenderer', () => {
  it('replaces a reused ID without leaving old graphics', () => {
    const parent = new PIXI.Container();
    const renderer = new SpeechBubbleRenderer(parent);
    const position = { x: 100, y: 100 };
    renderer.addBubble('same', 'a', 'old', position);
    renderer.addBubble('other', 'b', 'keep', position);
    const layer = parent.children[0] as PIXI.Container;
    const oldGraphic = layer.children[0] as PIXI.Container;
    const oldText = oldGraphic.children[0];
    const otherGraphic = layer.children[1];
    renderer.addBubble('same', 'a', 'new', position);
    expect(renderer.getBubbleCount()).toBe(2);
    expect(layer.children).toHaveLength(2);
    expect(layer.children).not.toContain(oldGraphic);
    expect(oldGraphic.destroyed).toBe(true);
    expect(oldText.destroyed).toBe(true);
    expect(layer.children[0]).toBe(otherGraphic);
    expect((layer.children[1] as PIXI.Container).children[0]).toHaveProperty('text', 'new');
    renderer.removeBubble('same');
    expect(renderer.getBubbleCount()).toBe(1);
    expect(layer.children).toEqual([otherGraphic]);
  });
});
