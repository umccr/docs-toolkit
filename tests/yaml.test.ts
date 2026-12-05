// YAML 1.1 as PyYAML read it, for front matter and Bases blocks: what v0.3 read as text stays text.
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

import { PYYAML_OPTIONS } from '../scripts/lib/yaml.ts';
import { splitFrontMatter } from '../scripts/stage/front-matter.ts';

const read = (value: string) => (parse(`value: ${value}`, PYYAML_OPTIONS) as { value: unknown }).value;

describe('YAML as PyYAML read it', () => {
  it.each([
    // A short commit, a code, a month and a day of one digit, a lone letter: text, as PyYAML left them.
    ['647e123', '647e123'],
    ['1e3', '1e3'],
    ['09', '09'],
    ['2026-1-5', '2026-1-5'],
    ['y', 'y'],
    ['N', 'N'],
    ['0:30', '0:30'],
  ])('reads %s as text', (value, expected) => {
    expect(read(value)).toBe(expected);
  });

  it.each([
    ['yes', true],
    ['Off', false],
    ['0123', 83],
    ['0x1F', 31],
    ['1_000', 1000],
    ['10:30', 630],
    ['1.5e+3', 1500],
    ['.5', 0.5],
    ['3.0', 3],
    ['.inf', Number.POSITIVE_INFINITY],
  ])('reads %s as PyYAML did', (value, expected) => {
    expect(read(value)).toBe(expected);
  });

  it('reads dates, with their time when they have one', () => {
    expect(read('2026-01-05')).toEqual(new Date('2026-01-05T00:00:00Z'));
    expect(read('2026-01-05 10:00:00')).toEqual(new Date('2026-01-05T10:00:00Z'));
  });

  it('is what pages’ front matter is read with', () => {
    expect(splitFrontMatter('---\ncommit: 647e123\nupdated: 2026-11-06\ndraft: yes\n---\n# Page\n').meta).toEqual({
      commit: '647e123',
      updated: new Date('2026-11-06T00:00:00Z'),
      draft: true,
    });
  });
});
