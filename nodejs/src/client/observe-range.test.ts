import { observeBotsPath } from './observe.js';

describe('observeBotsPath', () => {
  it('omits the query for the last-15-minute default', () => {
    expect(observeBotsPath()).toBe('/observe/bots');
    expect(observeBotsPath(undefined)).toBe('/observe/bots');
    expect(observeBotsPath('')).toBe('/observe/bots');
  });

  it('adds a catalog range token', () => {
    expect(observeBotsPath('hour')).toBe('/observe/bots?range=hour');
    expect(observeBotsPath('minute_15')).toBe('/observe/bots?range=minute_15');
  });

  it('rejects a 5-minute token', () => {
    expect(() => observeBotsPath('minute_5')).toThrow(/minute_15/);
  });
});
