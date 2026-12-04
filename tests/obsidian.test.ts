// The port of tests/test_obsidian.py: the vault, wikilinks, Bases, callouts, properties and Tasks. Links are written
// between the notes' files, which the site resolves to URLs; HTML the adapter writes links to the notes' URLs.
import { describe, expect, it } from 'vitest';

import { evaluate, renderQuery as renderBase, UnsupportedBase } from '../scripts/obsidian/bases.ts';
import { convertCallouts } from '../scripts/obsidian/callouts.ts';
import { formatValue, type Report, rewriteWikilinks, wikilinkToMarkdown } from '../scripts/obsidian/links.ts';
import { mapped } from '../scripts/obsidian/mapped.ts';
import { insertProperties, propertiesBlock } from '../scripts/obsidian/properties.ts';
import * as tasks from '../scripts/obsidian/tasks.ts';
import { LinkError, Note, Vault } from '../scripts/obsidian/vault.ts';

const note = (path: string, frontmatter: Record<string, unknown> = {}) => new Note(path, frontmatter);
/** A note's URL as the site has it, for the HTML the adapter writes. */
const url = (target: Note) => `/t/${target.source.replace(/\.md$/, '/')}`;

const PROJECT_ALPHA = note('Projects/alpha.md', {
  type: 'project',
  status: 'active',
  priority: 'High',
  lead: 'Ada',
  members: ['Grace'],
  domains: ['[[area]]'],
});
const PROJECT_BETA = note('Projects/beta.md', {
  type: 'project',
  status: 'backlog',
  priority: 'Medium',
  lead: 'Grace',
  members: [],
  domains: ['[[area]]'],
});
const PROJECT_GAMMA = note('Projects/gamma.md', {
  type: 'project',
  status: 'active',
  priority: 'Low',
  lead: 'Grace',
  members: ['Ada'],
  domains: ['[[other]]'],
});
const INBOX_ALPHA = note('Inbox/alpha.md', { type: 'inbox', status: 'promoted' });
const AREA = note('Projects/_domains/area.md', { type: 'domain' });
// A note whose own front matter names the domain, as a link.
const FOCUS = note('Focus.md', { type: 'note', focus: '[[area]]', lead: 'Grace' });
const HOME = note('Home.md', { type: 'note' });
const GUIDE = note('Guides/writing.md', { type: 'note' });

const NOTES = [PROJECT_ALPHA, PROJECT_BETA, PROJECT_GAMMA, INBOX_ALPHA, AREA, HOME, GUIDE];
const vault = () => new Vault(NOTES, { preferFolders: ['Projects'], url });

/** A Report that keeps what it is told, as `<line>: <message>`, `-` for the note as a whole. */
function recorder() {
  const problems: string[] = [];
  const warnings: string[] = [];
  const report: Report = {
    problem: (line, message) => problems.push(`${line ?? '-'}: ${message}`),
    warning: (line, message) => warnings.push(`${line ?? '-'}: ${message}`),
  };
  return { problems, warnings, report };
}

const paths = (notes: Iterable<Note>) => [...notes].map((each) => each.path).sort();

describe('resolving a name', () => {
  it('resolves a unique name, ignoring case and .md', () => {
    expect(vault().resolve('beta')).toBe(PROJECT_BETA);
    expect(vault().resolve('Beta.md')).toBe(PROJECT_BETA);
  });

  it('prefers the configured folder for a name in two', () => {
    // alpha is in Inbox/ and Projects/; a link from anywhere, even Inbox/, means the project.
    expect(vault().resolve('alpha', INBOX_ALPHA)).toBe(PROJECT_ALPHA);
    expect(vault().resolve('Inbox/alpha')).toBe(INBOX_ALPHA);
  });

  it("falls back to the linking note's folder", () => {
    expect(new Vault(NOTES).resolve('alpha', INBOX_ALPHA)).toBe(INBOX_ALPHA);
  });

  it('reports an ambiguous name, and one that matches no note', () => {
    expect(() => new Vault(NOTES).resolve('alpha', GUIDE)).toThrow(/ambiguous/);
    expect(() => vault().resolve('missing')).toThrow(LinkError);
    expect(() => vault().resolve('missing')).toThrow('does not match any note');
  });

  it("links between the notes' files, percent-encoded", () => {
    expect(Vault.relativeUrl(PROJECT_ALPHA, vault().resolve('Home'))).toBe('../Home.md');
    expect(Vault.relativeUrl(HOME, note('Projects/Alpha Beta (draft).md'))).toBe('Projects/Alpha%20Beta%20%28draft%29.md');
  });
});

describe('wikilinks', () => {
  const rewrite = (text: string, from = PROJECT_ALPHA, inVault = vault()) => {
    const { problems, warnings, report } = recorder();
    return { text: rewriteWikilinks(mapped(text), from, inVault, report).text, problems, warnings };
  };

  it.each([
    ['[[beta]]', '[beta](beta.md)'],
    ['[[beta|the beta project]]', '[the beta project](beta.md)'],
    ['[[Guides/writing#Outside the vault]]', '[Guides/writing > Outside the vault](../Guides/writing.md#outside-the-vault)'],
    ['[[area]]', '[area](_domains/area.md)'],
    ['[[#Actions]]', '[Actions](#actions)'],
  ])('writes %s as %s', (source, expected) => {
    expect(rewrite(source)).toEqual({ text: expected, problems: [], warnings: [] });
  });

  it('leaves code alone', () => {
    const text = 'Use `[[beta]]` like this:\n\n```\n[[beta]]\n```\n';
    expect(rewrite(text)).toEqual({ text, problems: [], warnings: [] });
  });

  it('reports embeds and block references', () => {
    const { problems } = rewrite('![[diagram.png]] and [[beta#^block-1]]');
    expect(problems).toEqual([
      '1: embeds (![[diagram.png]]) are not supported',
      '1: [[beta#^block-1]]: block references are not supported',
    ]);
  });

  it('keeps a link to a missing note as text, and warns with its line', () => {
    const text = '# Title\n\nSee [[missing]] and [[missing#Heading|the label]].\n';
    expect(rewrite(text)).toEqual({
      text,
      problems: [],
      warnings: ['3: [[missing]] does not match any note', '3: [[missing]] does not match any note'],
    });
  });

  it('reports an ambiguous link', () => {
    expect(rewrite('[[alpha]]', GUIDE, new Vault(NOTES))).toMatchObject({
      problems: ['1: [[alpha]] is ambiguous: it matches Projects/alpha.md, Inbox/alpha.md'],
      warnings: [],
    });
  });

  it('resolves a link shown on another page from the note it is in', () => {
    // As a Tasks list shows it on the home page: from there, "alpha" would be ambiguous.
    const plain = new Vault(NOTES);
    expect(wikilinkToMarkdown('alpha', INBOX_ALPHA, plain, HOME)).toBe('[alpha](Inbox/alpha.md)');
    expect(wikilinkToMarkdown('#Next steps', INBOX_ALPHA, plain, HOME)).toBe('[Next steps](Inbox/alpha.md#next-steps)');
  });
});

describe('Bases filters', () => {
  const matching = (expression: unknown, self?: Note) => paths(NOTES.filter((candidate) => evaluate(expression, candidate, self)));

  it.each([
    ['type == "project"', [PROJECT_ALPHA, PROJECT_BETA, PROJECT_GAMMA]],
    ['status != "active"', [PROJECT_BETA, INBOX_ALPHA, AREA, HOME, GUIDE]],
    ['members.contains("Ada")', [PROJECT_GAMMA]],
    ['domains.contains(link("area"))', [PROJECT_ALPHA, PROJECT_BETA]],
    ['file.inFolder("Projects")', [PROJECT_ALPHA, PROJECT_BETA, PROJECT_GAMMA, AREA]],
    ['file.name == "alpha"', [PROJECT_ALPHA, INBOX_ALPHA]],
  ])('%s', (expression, expected) => {
    expect(matching(expression)).toEqual(paths(expected));
  });

  it('nests and, or and not', () => {
    const node = {
      and: ['type == "project"', { or: ['lead == "Ada"', 'members.contains("Ada")'] }, { not: ['priority == "Low"'] }],
    };
    expect(matching(node)).toEqual(['Projects/alpha.md']);
  });

  it.each(['file.hasTag("x")', 'priority > 2', 'file.ctime == "x"', 'this.file.hasTag("x")'])(
    'refuses %s',
    (expression) => {
      expect(() => evaluate(expression, PROJECT_ALPHA, AREA)).toThrow(UnsupportedBase);
    },
  );

  it.each([
    // The block's own note, as the knowledgebase's domain notes list their projects.
    ['domains.contains(link(this.file.name))', AREA, [PROJECT_ALPHA, PROJECT_BETA]],
    ['type == this.type', AREA, [AREA]],
    ['lead == this.lead', FOCUS, [PROJECT_BETA, PROJECT_GAMMA]],
    ['lead != this.lead', FOCUS, NOTES.filter((each) => each !== PROJECT_BETA && each !== PROJECT_GAMMA)],
    // A front matter link on the block's note: link() takes the note it points at.
    ['domains.contains(link(this.focus))', FOCUS, [PROJECT_ALPHA, PROJECT_BETA]],
    // A condition on the block's own note holds for every note or for none.
    ['this.file.name == "area"', AREA, NOTES],
    ['this.file.folder == "Inbox"', AREA, []],
    // Text that merely mentions "this." is a literal like any other.
    ['status == "this.one"', AREA, []],
  ])('reads `this` in %s as the note the block is in', (expression, self, expected) => {
    expect(matching(expression, self)).toEqual(paths(expected));
  });

  it.each([
    ['domains.contains(link(this.file.name))', undefined, 'needs the note the block is in'],
    ['type == this.missing', AREA, 'has no single value in Projects/_domains/area.md'],
    ['status == this.domains', PROJECT_ALPHA, 'has no single value'],
    ['domains.contains(link(this.priority))', FOCUS, 'has no single value'],
  ])('refuses %s when `this` gives no value it can use', (expression, self, message) => {
    expect(() => evaluate(expression, PROJECT_ALPHA, self)).toThrow(message);
  });
});

describe('Bases tables', () => {
  const render = (query: Record<string, unknown>, from = HOME, sortOrders: Record<string, string[]> = {}) => {
    const { problems, warnings, report } = recorder();
    return { table: renderBase(query, from, vault(), sortOrders, report), problems, warnings };
  };
  const rows = (table: string, start = '| ') => table.split('\n').filter((line) => line.startsWith(start));

  it('renders sorted rows with links', () => {
    const { table, problems } = render(
      {
        filters: { and: ['type == "project"', 'domains.contains(link("area"))'] },
        views: [{ type: 'table', order: ['file.name', 'priority', 'domains'], sort: [{ property: 'priority', direction: 'DESC' }] }],
      },
      HOME,
      { priority: ['Low', 'Medium', 'High'] },
    );
    expect(problems).toEqual([]);
    expect(rows(table)).toEqual([
      '| Name | priority | domains |',
      '| --- | --- | --- |',
      '| [alpha](Projects/alpha.md) | High | [area](Projects/_domains/area.md) |',
      '| [beta](Projects/beta.md) | Medium | [area](Projects/_domains/area.md) |',
    ]);
    expect(table.trimEnd().endsWith('<p class="umccr-base-note">Generated from note properties when the site was built.</p>')).toBe(
      true,
    );
  });

  it('lists a domain note’s own projects, through `this`', () => {
    const query = {
      filters: { and: ['type == "project"', 'domains.contains(link(this.file.name))', 'status != "done"'] },
      views: [{ type: 'table', name: 'Projects', order: ['file.name', 'status'] }],
    };
    expect(rows(render(query, AREA).table, '| [')).toEqual(['| [alpha](../alpha.md) | active |', '| [beta](../beta.md) | backlog |']);
    // From another note the same block lists that note's projects: here, none.
    expect(render(query, GUIDE).table).toContain('*No matching notes.*');
  });

  it("narrows the block's filters by each view's", () => {
    const query = {
      filters: { and: ['type == "project"', 'domains.contains(link(this.file.name))'] },
      views: [
        { type: 'table', name: 'Active', order: ['file.name', 'status'], filters: 'status == "active"' },
        { type: 'table', name: 'Not active', order: ['file.name', 'status'], filters: { not: ['status == "active"'] } },
        { type: 'table', name: 'All', order: ['file.name', 'status'], filters: 'type != this.type' },
      ],
    };
    const { table, problems } = render(query, AREA);
    expect(problems).toEqual([]);
    expect(table.split('\n').filter((line) => line.startsWith('**') || line.startsWith('| ['))).toEqual([
      '**Active**',
      '| [alpha](../alpha.md) | active |',
      '**Not active**',
      '| [beta](../beta.md) | backlog |',
      '**All**',
      '| [alpha](../alpha.md) | active |',
      '| [beta](../beta.md) | backlog |',
    ]);
  });

  it('shows a link to a missing note as text, and warns', () => {
    const { table, problems, warnings } = render({ filters: 'file.name == "gamma"', views: [{ type: 'table', order: ['domains'] }] });
    expect(table.split('\n')).toContain('| \\[\\[other\\]\\] |');
    expect(problems).toEqual([]);
    expect(warnings).toEqual(['-: frontmatter [[other]] does not match any note']);
  });

  it('sorts text alphabetically without a sort order', () => {
    const { table } = render({
      filters: 'type == "project"',
      views: [{ type: 'table', order: ['file.name'], sort: [{ property: 'priority', direction: 'ASC' }] }],
    });
    // High, Low, Medium.
    expect(rows(table, '| [').map((line) => line.split(']')[0])).toEqual(['| [alpha', '| [gamma', '| [beta']);
  });

  it('limits rows, says when nothing matches, and heads columns with display names', () => {
    expect(rows(render({ filters: 'type == "project"', views: [{ type: 'table', limit: 1 }] }).table, '| [')).toHaveLength(1);
    expect(render({ filters: 'type == "decision"', views: [{ type: 'table' }] }).table).toContain('*No matching notes.*');
    const { table } = render({
      filters: 'type == "project"',
      properties: { lead: { displayName: 'Lead' } },
      views: [{ type: 'table', order: ['file.name', 'lead'] }],
    });
    expect(table.split('\n')[0]).toBe('| Name | Lead |');
  });

  it.each([
    [{ views: [{ type: 'cards' }] }],
    [{ views: [{ type: 'table', groupBy: 'status' }] }],
    [{ views: [{ type: 'table', filters: 'priority > 2' }] }],
    [{ formulas: { x: '1' }, views: [{ type: 'table' }] }],
  ])('refuses %j', (query) => {
    expect(() => render(query)).toThrow(UnsupportedBase);
  });
});

describe('front matter values in a table cell', () => {
  const cell = (value: unknown) => {
    const { problems, warnings, report } = recorder();
    return { cell: formatValue(value, HOME, vault(), report), problems, warnings };
  };

  it('keeps backslashes and pipes as text, and a wikilink as written', () => {
    expect(cell('C:\\data | [[alpha|a\\b]]')).toEqual({
      cell: 'C:\\\\data \\| [a\\\\b](Projects/alpha.md)',
      problems: [],
      warnings: [],
    });
  });

  it('escapes a link to a missing note once', () => {
    expect(cell('[[nope|a\\b]]')).toEqual({
      cell: '\\[\\[nope\\|a\\\\b\\]\\]',
      problems: [],
      warnings: ['-: frontmatter [[nope]] does not match any note'],
    });
  });
});

describe('callouts', () => {
  const convert = (text: string) => convertCallouts(mapped(text)).text;

  it('converts a titled callout, keeping each line at its line', () => {
    const converted = convertCallouts(mapped('> [!tip] Useful\n> Body line\n'));
    expect(converted.text).toBe('!!! tip "Useful"\n\n    Body line\n\n');
    // The blank lines it adds take the line where they are added: after the marker, and before line 3.
    expect(converted.lines).toEqual([1, 1, 2, 3, 3]);
  });

  it('maps other names and folding', () => {
    expect(convert('> [!caution]-\n> Hidden\n').startsWith('??? warning\n')).toBe(true);
    expect(convert('> [!faq]+ Open\n> Text\n').startsWith('???+ question "Open"')).toBe(true);
    expect(convert('> [!unknown] Odd\n> Text\n').startsWith('!!! note "Odd"')).toBe(true);
    // Staging reads the title up to the last quote, so quotes inside it are written as they are.
    expect(convert('> [!note] Say "hi"\n> Text\n').startsWith('!!! note "Say "hi""\n')).toBe(true);
  });

  it('writes a callout with no text as one blank line', () => {
    expect(convert('> [!note] Empty\n>\n\nAfter.\n')).toBe('!!! note "Empty"\n\n\n\n\nAfter.\n');
    expect(convert('> [!note] Bare\n')).toBe('!!! note "Bare"\n\n\n\n');
  });

  it('leaves plain quotes and code alone', () => {
    const text = '> A quote\n\n```\n> [!note] not a callout\n```\n';
    expect(convert(text)).toBe(text);
  });
});

describe('properties', () => {
  const FIELDS = ['status', 'lead'];
  const insert = (body: string) => {
    const delta = note('Projects/delta.md', { status: 'active', lead: 'Ada' });
    return insertProperties(mapped(body), delta, FIELDS, vault(), recorder().report).text;
  };

  it('go after the first heading', () => {
    expect(insert('# Delta\n\nIntro.\n').startsWith('# Delta\n\n<dl class="umccr-properties">\n')).toBe(true);
  });

  it('skip a comment in code before the first heading', () => {
    const body = 'Setup:\n\n```bash\n# install the tools\nmake install\n```\n\n# Delta\n\nIntro.\n';
    const inserted = insert(body);
    expect(inserted).toContain('```bash\n# install the tools\nmake install\n```');
    expect(inserted.indexOf('umccr-properties')).toBeGreaterThan(inserted.indexOf('# Delta'));
  });

  it('go on top when only code has a heading line', () => {
    const body = '    # an indented comment\n\n~~~\n# a fenced one\n~~~\n';
    const inserted = insert(body);
    expect(inserted.startsWith('<dl class="umccr-properties">')).toBe(true);
    expect(inserted.endsWith(body)).toBe(true);
  });

  it('name each property and text value for the theme, as HTML', () => {
    const delta = note('Projects/delta.md', {
      status: 'On hold',
      updated: new Date('2026-09-08T00:00:00Z'),
      members: ['Ada', 'Grace'],
      domains: ['[[area]]', '[[nowhere]]'],
      note: '<b>bold</b> & more',
    });
    const { warnings, report } = recorder();
    const block = propertiesBlock(delta, ['status', 'updated', 'members', 'domains', 'note', 'empty'], vault(), report);
    expect(block.trim().split('\n')).toEqual([
      '<dl class="umccr-properties">',
      '<div data-property="status" data-value="on-hold"><dt>Status</dt><dd>On hold</dd></div>',
      '<div data-property="updated"><dt>Updated</dt><dd><time datetime="2026-09-08">8 Sep 2026</time></dd></div>',
      '<div data-property="members"><dt>Members</dt><dd>Ada, Grace</dd></div>',
      '<div data-property="domains"><dt>Domains</dt><dd><a href="/t/Projects/_domains/area/">area</a>, [[nowhere]]</dd></div>',
      '<div data-property="note" data-value="b-bold-b-more"><dt>Note</dt><dd>&lt;b&gt;bold&lt;/b&gt; &amp; more</dd></div>',
      '</dl>',
    ]);
    expect(warnings).toEqual(['-: frontmatter [[nowhere]] does not match any note']);
  });
});

const TODAY = '2026-10-28';
const taskNote = (path: string, text: string) => new Note(path, {}, text);

const TASKS_ALPHA = taskNote(
  'Projects/alpha.md',
  '---\ntype: project\n---\n# Alpha\n\n## Objective\n\n- [ ] Ada: requirement, not an action\n\n' +
    '## Actions & Follow-up\n\n' +
    '- [ ] Ada: ship [[beta]], see [the guide](../Guides/writing.md#steps) ➕ 2026-09-01\n' +
    '- [x] Grace: draft the design ➕ 2026-09-01 ✅ 2026-09-20\n' +
    '- [ ] Ada/Grace: pick a date ➕ 2026-10-20 📅 2026-10-30\n' +
    '    - [ ] book the room\n' +
    '- [-] Grace: drop the old plan ➕ 2026-09-01 ❌ 2026-09-10\n',
);
const TASKS_IDEA = taskNote(
  'Inbox/idea.md',
  '# Idea\n\n- [ ] Grace: decide whether to start ➕ 2026-10-25\n- [/] Ada: compare the options\n\n' +
    '## Context\n\n- [x] Ada: read [[missing]] and [[#Context]] ✅ 2026-10-26\n',
);
const TASKS_HOME = taskNote('Home.md', '# Home\n');
const TASKS_STATUS = taskNote('Status/ada.md', '# Ada\n');
const TASK_VAULT = new Vault([TASKS_ALPHA, TASKS_IDEA, TASKS_HOME, TASKS_STATUS, PROJECT_BETA, GUIDE], { url });
const VAULT_TASKS = tasks.findTasks(TASK_VAULT);

/** The first two words of each task the instructions find, in the vault's order. */
function found(instructions: string): string[] {
  const query = tasks.parseQuery(instructions, TODAY);
  return VAULT_TASKS.filter((task) => query.filters.every((each) => each(task))).map((task) =>
    task.description.split(/\s+/).slice(0, 2).join(' '),
  );
}

const listed = (instructions: string, page: Note = TASKS_HOME) =>
  tasks.renderQuery(tasks.parseQuery(instructions, TODAY), page, TASK_VAULT, VAULT_TASKS, TODAY);

describe('task lines', () => {
  it('reads each checkbox with the heading it is under', () => {
    expect(tasks.noteTasks(TASKS_ALPHA).map((task) => [task.status, task.description, task.heading])).toEqual([
      [' ', 'Ada: requirement, not an action', 'Objective'],
      [' ', 'Ada: ship [[beta]], see [the guide](../Guides/writing.md#steps)', 'Actions & Follow-up'],
      ['x', 'Grace: draft the design', 'Actions & Follow-up'],
      [' ', 'Ada/Grace: pick a date', 'Actions & Follow-up'],
      [' ', 'book the room', 'Actions & Follow-up'],
      ['-', 'Grace: drop the old plan', 'Actions & Follow-up'],
    ]);
  });

  it('reads fields from the end, past tags, as the plugin does', () => {
    const text = '- [ ] Ship it #ops ⏫ 🔁 every week ➕ 2026-10-01 📅 2026-02-30 #later ^abc-1\n';
    const [task] = tasks.noteTasks(taskNote('x.md', text));
    expect(task!.description).toBe('Ship it #ops #later');
    expect(task!.fields).toEqual({
      priority: '⏫',
      'recurrence rule': 'every week',
      'created date': '2026-10-01',
      'due date': '2026-02-30',
    });
    expect(task!.date('created date')).toBe('2026-10-01');
    expect(task!.date('due date')).toBeUndefined();
  });

  it('reads an emoji with a variation selector', () => {
    // Some keyboards type the due date's emoji as U+1F4C5 U+FE0F.
    const [task] = tasks.noteTasks(taskNote('x.md', '- [ ] Ship it \u{1F4C5}️ 2026-10-30\n'));
    expect([task!.description, task!.fields]).toEqual(['Ship it', { 'due date': '2026-10-30' }]);
  });

  it('skips code, comments and what only looks like a checkbox', () => {
    const text =
      '```md\n- [ ] in a code sample\n```\n\n%% - [ ] in a comment %%\n\n' +
      '- [link](x.md) is a link\n- [x]glued is not a task\n\n> - [ ] in a callout\n';
    expect(tasks.noteTasks(taskNote('x.md', text)).map((task) => task.description)).toEqual(['in a callout']);
  });

  it('reads an underlined line as a heading, and a rule as none', () => {
    const text = 'Setup\n-----\n\n- [ ] one\n\nPara\n\n---\n\n- [ ] two\n';
    expect(tasks.noteTasks(taskNote('x.md', text)).map((task) => task.heading)).toEqual(['Setup', 'Setup']);
  });

  it('counts done and cancelled as done', () => {
    const text = '- [ ] a\n- [/] b\n- [?] c\n- [x] d\n- [X] e\n- [-] f\n';
    expect(tasks.noteTasks(taskNote('x.md', text)).map((task) => task.done)).toEqual([false, false, false, true, true, true]);
  });
});

describe('task filters', () => {
  it.each([
    ['not done', ['Ada: requirement,', 'Ada: ship', 'Ada/Grace: pick', 'book the', 'Grace: decide', 'Ada: compare']],
    ['done', ['Grace: draft', 'Grace: drop', 'Ada: read']],
    ['heading includes actions & FOLLOW-UP', ['Ada: ship', 'Grace: draft', 'Ada/Grace: pick', 'book the', 'Grace: drop']],
    ['path includes Inbox/', ['Grace: decide', 'Ada: compare', 'Ada: read']],
    ['folder does not include Projects/', ['Grace: decide', 'Ada: compare', 'Ada: read']],
    ['filename includes IDEA.md', ['Grace: decide', 'Ada: compare', 'Ada: read']],
    ['description includes grace', ['Grace: draft', 'Ada/Grace: pick', 'Grace: drop', 'Grace: decide']],
    [
      String.raw`description regex matches /^[^:]*\bAda\b[^:]*:/`,
      ['Ada: requirement,', 'Ada: ship', 'Ada/Grace: pick', 'Ada: compare', 'Ada: read'],
    ],
    [String.raw`description regex does not match /^[^:]{1,40}:\s/`, ['book the']],
    ['description regex matches /^ada:/i', ['Ada: requirement,', 'Ada: ship', 'Ada: compare', 'Ada: read']],
    ['created before 14 days ago', ['Ada: ship', 'Grace: draft', 'Grace: drop']],
    ['created on or after 2026-10-20', ['Ada/Grace: pick', 'Grace: decide']],
    ['due before in 1 week', ['Ada/Grace: pick']],
    ['done on or after 3 days ago', ['Ada: read']],
    ['has due date', ['Ada/Grace: pick']],
    ['no created date', ['Ada: requirement,', 'book the', 'Ada: compare', 'Ada: read']],
    // A task without a start date can start any time: every `starts` filter lets it through.
    [
      'starts after tomorrow',
      [
        'Ada: requirement,',
        'Ada: ship',
        'Grace: draft',
        'Ada/Grace: pick',
        'book the',
        'Grace: drop',
        'Grace: decide',
        'Ada: compare',
        'Ada: read',
      ],
    ],
  ])('%s', (instructions, expected) => {
    expect(found(instructions)).toEqual(expected);
  });

  it.each([
    [
      '(heading includes Actions & Follow-up) OR (path includes Inbox/)\nnot done',
      ['Ada: ship', 'Ada/Grace: pick', 'book the', 'Grace: decide', 'Ada: compare'],
    ],
    ['(not done) AND NOT (path includes Inbox/)', ['Ada: requirement,', 'Ada: ship', 'Ada/Grace: pick', 'book the']],
    ['NOT (done)', ['Ada: requirement,', 'Ada: ship', 'Ada/Grace: pick', 'book the', 'Grace: decide', 'Ada: compare']],
    [
      '(path includes Inbox/) XOR (description includes Grace)',
      ['Grace: draft', 'Ada/Grace: pick', 'Grace: drop', 'Ada: compare', 'Ada: read'],
    ],
    [
      '((description includes Ada) OR (description includes Grace)) AND (not done)',
      ['Ada: requirement,', 'Ada: ship', 'Ada/Grace: pick', 'Grace: decide', 'Ada: compare'],
    ],
  ])('combines %s', (instructions, expected) => {
    expect(found(instructions)).toEqual(expected);
  });

  it.each([
    ['explain', "'explain' is not supported"],
    ['show tree', "'show tree' is not supported"],
    ['group by tags', 'group by folder, filename, path, heading'],
    ['sort by random', "'sort by random' is not supported"],
    ['due this week', "date 'this week' is not supported"],
    ['happens before today', "'happens before today' is not supported"],
    ['path includes {{query.file.folder}}', 'placeholders are not supported'],
    ['(done) OR (due today) AND (not done)', 'mixes AND and OR'],
    ['(done) OR due today', 'put each filter in parentheses'],
    ['(done', 'a parenthesis is not closed'],
    ['description regex matches /x/g', 'the g flag is not supported'],
    // The plugin's regular expressions are JavaScript's, as these are: `(?<name>x)` is one, `(x` is not.
    ['description regex matches /(x/', '/(x/: '],
  ])('refuses %s', (instructions, error) => {
    expect(() => tasks.parseQuery(instructions, TODAY)).toThrow(tasks.UnsupportedQuery);
    expect(() => tasks.parseQuery(instructions, TODAY)).toThrow(error);
  });

  it("reads a regular expression as JavaScript's", () => {
    expect(found('description regex matches /^(?<who>Grace):/')).toEqual(['Grace: draft', 'Grace: drop', 'Grace: decide']);
  });
});

describe('task lists', () => {
  it('groups by folder, then note, with links back to each task', () => {
    const markdown = listed(
      'not done\n(heading includes Actions & Follow-up) OR (path includes Inbox/)\ngroup by folder\ngroup by filename\nshort mode',
    );
    const link = (target: string, title: string) => `<span class="umccr-task-link">[🔗](${target} "${title}")</span>`;
    expect(markdown.split('\n\n')).toEqual([
      '<div class="umccr-tasks-group" role="heading" aria-level="4">Inbox/</div>',
      '<div class="umccr-tasks-group" role="heading" aria-level="5"><a href="/t/Inbox/idea/">idea</a></div>',
      // In progress before to do: the plugin's default order.
      `- [ ] Ada: compare the options ${link('Inbox/idea.md#idea', 'idea > Idea')}\n` +
        '- [ ] Grace: decide whether to start ' +
        '<span class="umccr-task-field" title="Created date: 2026-10-25">➕</span> ' +
        link('Inbox/idea.md#idea', 'idea > Idea'),
      '<div class="umccr-tasks-group" role="heading" aria-level="4">Projects/</div>',
      '<div class="umccr-tasks-group" role="heading" aria-level="5"><a href="/t/Projects/alpha/">alpha</a></div>',
      // A due date makes a task more urgent, so it comes first.
      '- [ ] Ada/Grace: pick a date ' +
        '<span class="umccr-task-field" title="Created date: 2026-10-20">➕</span> ' +
        '<span class="umccr-task-field" title="Due date: 2026-10-30">📅</span> ' +
        `${link('Projects/alpha.md#actions--follow-up', 'alpha > Actions & Follow-up')}\n` +
        // Links reach what they reach in the task's own note: its wikilinks and relative links are rewritten.
        '- [ ] Ada: ship [beta](Projects/beta.md), see [the guide](Guides/writing.md#steps) ' +
        '<span class="umccr-task-field" title="Created date: 2026-09-01">➕</span> ' +
        `${link('Projects/alpha.md#actions--follow-up', 'alpha > Actions & Follow-up')}\n` +
        `- [ ] book the room ${link('Projects/alpha.md#actions--follow-up', 'alpha > Actions & Follow-up')}`,
      '<p class="umccr-base-note">5 tasks. Generated from the notes\' tasks when the site was built.</p>',
    ]);
  });

  it('shows values, and where each task is, in full mode', () => {
    const markdown = listed('path includes Projects/\nnot done\nsort by created reverse\nhide task count', TASKS_STATUS);
    const items = markdown.split('\n').filter((line) => line.startsWith('- ['));
    // Reversed, tasks without a created date come first, as in the plugin.
    expect(items.map((item) => item.split(' ')[0])).toEqual([
      '- [ ] Ada: requirement, not an action',
      '- [ ] book the room',
      '- [ ] Ada/Grace: pick a date',
      '- [ ] Ada: ship [beta](../Projects/beta.md), see [the guide](../Guides/writing.md#steps)',
    ]);
    expect(
      items[2]!.endsWith(
        '<span class="umccr-task-field" title="Due date: 2026-10-30">📅 2026-10-30</span> ' +
          '(<span class="umccr-task-link">[alpha > Actions & Follow-up](../Projects/alpha.md#actions--follow-up)</span>)',
      ),
    ).toBe(true);
    expect(markdown.endsWith('<p class="umccr-base-note">Generated from the notes\' tasks when the site was built.</p>')).toBe(
      true,
    );
  });

  it('keeps a link that does not resolve as text', () => {
    // [[missing]] is reported where the task is; here it is text the page's own wikilink step leaves alone.
    expect(`${listed('path includes Inbox/\ndone\nhide backlink\nhide done date')}\n`).toContain(
      '- [x] Ada: read \\[\\[missing\\]\\] and [Context](Inbox/idea.md#context)\n',
    );
  });

  it('limits groups and tasks, and labels groups by heading', () => {
    const markdown = listed('not done\ngroup by heading\nlimit groups 1\nhide backlink');
    expect(markdown.split('\n').filter((line) => line.startsWith('<div') || line.startsWith('- ['))).toEqual([
      '<div class="umccr-tasks-group" role="heading" aria-level="4">Actions &amp; Follow-up</div>',
      '- [ ] Ada/Grace: pick a date ' +
        '<span class="umccr-task-field" title="Created date: 2026-10-20">➕ 2026-10-20</span> ' +
        '<span class="umccr-task-field" title="Due date: 2026-10-30">📅 2026-10-30</span>',
      '<div class="umccr-tasks-group" role="heading" aria-level="4">Idea</div>',
      '- [ ] Ada: compare the options',
      '<div class="umccr-tasks-group" role="heading" aria-level="4">Objective</div>',
      '- [ ] Ada: requirement, not an action',
    ]);
    expect(markdown).toContain('3 tasks.');
    expect(listed('not done\nlimit 2').split('\n- [').length - 1).toBe(1);
  });

  it('says when nothing is found', () => {
    expect(listed('description includes nothing like this').startsWith('*No matching tasks.*\n\n')).toBe(true);
  });

  it('replaces a block, and reports one it cannot run at its line', () => {
    const body = '# Home\n\nIntro.\n```tasks\nnot done\n```\n\n```tasks\nexplain\n```\n';
    const { problems, report } = recorder();
    const rendered = tasks.renderTasks(mapped(body), TASKS_HOME, TASK_VAULT, VAULT_TASKS, report, TODAY);
    // A blank line, as a list cannot interrupt a paragraph.
    expect(rendered.text.startsWith('# Home\n\nIntro.\n\n- [ ] ')).toBe(true);
    // The block it cannot run stays as it is, at its line.
    expect(rendered.text.endsWith('\n```tasks\nexplain\n```\n')).toBe(true);
    const at = rendered.text.split('\n').indexOf('```tasks');
    expect(rendered.lines[at]).toBe(8);
    expect(problems).toEqual(["8: Tasks block: 'explain' is not supported"]);
  });
});
