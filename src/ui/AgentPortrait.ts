import type { AgentProfile } from '../agent/Directory';

// Pixel coordinates share a 20 × 20 grid. Each color pair is base and highlight.
const hairColors = [
  ['#272337', '#483f58'], ['#56303b', '#884950'], ['#94442f', '#cf7141'],
  ['#20263e', '#3b4d70'], ['#4f335e', '#834d8e'], ['#55566a', '#9399aa'],
];
const palettes = [
  // Backdrop, jacket, lapels
  ['#ffd070', '#17606b', '#269791'], ['#87cbff', '#393865', '#6460a0'],
  ['#ffabbd', '#952f5c', '#ea5574'], ['#8ce1d5', '#2059a3', '#488be2'],
  ['#b9e686', '#25454f', '#417067'], ['#c1b0ff', '#753e91', '#a666cb'],
  ['#ffa77f', '#8c402e', '#df6242'], ['#a9d1ea', '#32384f', '#4c5d7d'],
];
const fringes = {
  wave: 'M4 5H16V10H15V8H14V7H13V6H12V7H11V8H8V7H7V8H6V10H4Z',
  neat: 'M4 5H16V10H15V8H14V7H13V6H11V7H8V8H5V10H4Z',
  bob: 'M4 5H16V11H15V8H12V7H11V8H8V7H7V8H5V11H4Z',
  crop: 'M4 5H16V9H15V7H13V6H12V7H10V6H8V7H5V9H4Z',
  part: 'M4 5H16V11H15V9H14V8H12V7H11V6H9V7H8V8H6V9H5V11H4Z',
};
type Look = [keyof typeof fringes, number, number, 'glasses' | 'clip' | 'bun' | 'headset' | ''];
const portraits: Record<string, Look> = {
  sunwoo: ['wave', 0, 0, ''],
  'pm-1': ['neat', 1, 1, 'glasses'],
  'ds-1': ['bob', 2, 2, 'clip'],
  'fe-1': ['crop', 3, 3, 'headset'],
  'be-1': ['part', 0, 4, 'glasses'],
  'qa-1': ['part', 4, 5, 'bun'],
  'do-1': ['wave', 1, 6, 'headset'],
  'review-architect': ['neat', 5, 7, 'glasses'],
  'be-4': ['bob', 0, 1, 'glasses'],
};

function lookFor(id: string): Look {
  if (Object.hasOwn(portraits, id)) return portraits[id];
  let seed = 0;
  for (const c of id) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  const styles = Object.keys(fringes) as (keyof typeof fringes)[];
  const accessories = ['', 'clip', 'glasses', 'bun', 'headset'] as const;
  return [styles[seed % styles.length], seed % hairColors.length, seed % palettes.length, accessories[(seed >>> 4) % accessories.length]];
}

export function agentPortrait(profile: AgentProfile): SVGSVGElement {
  const [style, hue, outfit, accessory] = lookFor(profile.id);
  const [hair, shine] = hairColors[hue];
  const [sky, coat, trim] = palettes[outfit];
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('aria-hidden', 'true');
  const draw = (fill: string, d: string) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('fill', fill);
    path.setAttribute('d', d);
    svg.append(path);
  };

  draw(sky, 'M0 0H20V20H0Z');
  draw('#ffffffa0', 'M2 3h1v1h1v1H3v1H2V5H1V4h1z M17 13h1v1h-1z M18 3h1v1h-1z M1 14h1v1H1z');
  if (accessory === 'bun') draw(hair, 'M12 0h4v1h1v4h-5Z');
  if (style === 'bob' || accessory === 'clip') draw(hair, 'M3 7H17V16H3Z');
  draw(hair, 'M7 2H13V3H15V4H16V6H17V10H16V12H4V10H3V6H4V4H5V3H7Z');
  if (style === 'wave' || style === 'crop') draw(hair, 'M6 1h2v1h2v1H6Z M13 2h2v2h-2Z');
  draw('#e99568', 'M3 10H17V12H15V13H14V14H13V15H12V17H8V15H7V14H6V13H5V12H3Z');
  draw('#ffce9f', 'M5 6H15V12H14V13H13V14H12V15H8V14H7V13H6V12H5Z');
  draw(hair, fringes[style]);
  draw(shine, 'M5 5h2V4h3V3H7v1H5Z M12 4h2v1h-2Z');
  draw('#272138', accessory === 'glasses'
    ? 'M6 9h1v2H6Z M13 9h1v2h-1Z'
    : 'M7 9h1v2H7Z M12 9h1v2h-1Z');
  draw('#8f413f', profile.id === 'sunwoo' ? 'M8 12h1v1h2v-1h1v1h-1v1H9v-1H8Z' : 'M9 12h2v1H9Z');
  draw('#f18d78', 'M5 11h2v1H5Z M13 11h2v1h-2Z');
  if (accessory === 'glasses') draw('#303044', 'M4 8H16V12H11V10H9V12H4Z M5 9V11H8V9Z M12 9V11H15V9Z');
  if (accessory === 'clip') draw('#ffe366', 'M14 5h2v1h-2Z M14 7h2v1h-2Z');
  if (accessory === 'headset') {
    draw(coat, 'M2 8H5V12H2Z M15 8H18V12H17V14H12V13H16V12H15Z');
    draw(trim, 'M2 9H4V11H2Z M16 9H18V11H16Z');
  }

  draw(coat, 'M6 15H8V16H12V15H14V16H16V17H17V18H18V20H2V18H3V17H4V16H6Z');
  draw('#fff5da', 'M7 15H8V16H12V15H13V18H12V20H8V18H7Z');
  draw(trim, 'M5 16H7V17H8V19H9V20H6V18H5Z M15 16H13V17H12V19H11V20H14V18H15Z');
  if (style === 'neat') draw('#e25b4d', 'M9 17h2v3H9Z');
  return svg;
}
