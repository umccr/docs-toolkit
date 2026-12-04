import { describe, expect, it } from 'vitest';

import { convertAdmonitions } from '../scripts/stage/admonitions.ts';

const convert = (text: string) => convertAdmonitions(text).text;

describe("MkDocs' callouts, as directives", () => {
  it('writes a callout and its text as a directive, line for line', () => {
    const page = '# Page\n\n!!! note\n    A note.\n\nAfter.\n';
    expect(convert(page)).toBe('# Page\n\n:::note\nA note.\n:::\nAfter.\n');
    expect(convert(page).split('\n')).toHaveLength(page.split('\n').length);
  });

  it.each([
    ['!!! warning "Before you push"', ':::warning[Before you push]'],
    ['!!! note ""', ':::note{notitle}'],
    ['??? info "Folded detail"', ':::info[Folded detail]{collapsible}'],
    ['???+ success', ':::success{collapsible open}'],
    ['!!! danger inline end "Side [note]"', ':::danger[Side \\[note\\]]'],
    ['!!! note "Say "hi""', ':::note[Say "hi"]'],
    ['!!!tip', ':::tip'],
  ])('%s is %s', (marker, directive) => {
    expect(convert(`${marker}\n    Text.\n`)).toBe(`${directive}\nText.\n:::`);
  });

  it('keeps a callout with several paragraphs together, and ends it at the first unindented line', () => {
    const page = '!!! tip\n    One.\n\n    Two.\n\nOutside.\n';
    expect(convert(page)).toBe(':::tip\nOne.\n\nTwo.\n:::\nOutside.\n');
  });

  it('gives a callout inside another a fence of its own, and the outer one more colons', () => {
    const page = '!!! note "Outer"\n    The outer one.\n\n    !!! warning\n        The inner one.\n\nAfter.\n';
    expect(convert(page)).toBe('::::note[Outer]\nThe outer one.\n\n:::warning\nThe inner one.\n:::\n::::\nAfter.\n');
  });

  it('writes a callout in a list item at the item’s indent', () => {
    const page = '- Item:\n\n    !!! tip\n        Inside.\n\nAfter.\n';
    expect(convert(page)).toBe('- Item:\n\n    :::tip\n    Inside.\n    :::\nAfter.\n');
  });

  it('counts the lines it adds where no blank line follows a callout', () => {
    expect(convertAdmonitions('!!! note\n    Last.')).toEqual({ text: ':::note\nLast.\n:::', added: 1 });
    expect(convertAdmonitions('!!! note\n    Text.\n\nMore.').added).toBe(0);
  });

  it('reads a tab as indentation, as Python-Markdown does', () => {
    expect(convert('!!! note\n\tTabbed.\n\nAfter.')).toBe(':::note\nTabbed.\n:::\nAfter.');
  });

  it('leaves fenced code alone', () => {
    const page = '```markdown\n!!! note\n    Not a callout.\n```\n';
    expect(convert(page)).toBe(page);
  });
});
