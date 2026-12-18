import { describe, expect, it } from 'vitest';
import { joinBaseUrl, resolveAssetUrl } from './url';

describe('url helpers (Vite base)', () => {
  it('joins base path and relative asset path', () => {
    expect(joinBaseUrl('/', 'data/room-layout.json')).toBe('/data/room-layout.json');
    expect(joinBaseUrl('/luch21-training-registration/', 'data/room-layout.json')).toBe(
      '/luch21-training-registration/data/room-layout.json',
    );
    expect(joinBaseUrl('/luch21-training-registration', '/img/room-plan.svg')).toBe(
      '/luch21-training-registration/img/room-plan.svg',
    );
  });

  it('resolves relative assets against VITE_BASE for GitHub Pages project site', () => {
    expect(resolveAssetUrl('img/room-plan.svg', '/luch21-training-registration/')).toBe(
      '/luch21-training-registration/img/room-plan.svg',
    );
    expect(resolveAssetUrl('data/room-layout.json', '/repo/')).toBe('/repo/data/room-layout.json');
  });

  it('keeps absolute, protocol-relative, data: and blob: URLs unchanged', () => {
    expect(resolveAssetUrl('https://example.com/plan.jpg', '/repo/')).toBe(
      'https://example.com/plan.jpg',
    );
    expect(resolveAssetUrl('//cdn.example.com/plan.jpg', '/repo/')).toBe(
      '//cdn.example.com/plan.jpg',
    );
    expect(resolveAssetUrl('data:image/png;base64,AAAA', '/repo/')).toBe(
      'data:image/png;base64,AAAA',
    );
    expect(resolveAssetUrl('blob:https://example.com/id', '/repo/')).toBe(
      'blob:https://example.com/id',
    );
  });

  it('uses Vite BASE_URL by default', () => {
    const resolved = resolveAssetUrl('img/room-plan.svg');
    expect(resolved.endsWith('/img/room-plan.svg')).toBe(true);
    expect(resolved.startsWith('//')).toBe(false);
  });
});
