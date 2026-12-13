import { CONFIG } from '../config';

describe('CONFIG', () => {
  it('has positive limits and timings', () => {
    Object.values(CONFIG.LIMITS).forEach(v => expect(v).toBeGreaterThan(0));
    Object.values(CONFIG.TIMING).forEach(v => expect(v).toBeGreaterThan(0));
  });

  it('points images at the TMDB CDN', () => {
    expect(CONFIG.API.TMDB_IMAGE_BASE).toMatch(/^https:\/\/image\.tmdb\.org\//);
  });
});
