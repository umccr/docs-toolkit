/**
 * YAML 1.1 as PyYAML reads it: how MkDocs, and the toolkit until v1.0.0, read pages' front matter and Obsidian's Bases
 * blocks. The yaml package's YAML 1.1 reads more plain values as numbers, booleans and dates than PyYAML did: a short
 * commit such as `647e123` as a number, `y` as true, `09` as 9, `2026-1-5` as a date. Its rules are narrowed to PyYAML's
 * (yaml/resolver.py), so every value reads as it did and a page shows what it showed.
 */
import type { DocumentOptions, ParseOptions, SchemaOptions } from 'yaml';

/** The yaml package's rule for each kind of value, by its pattern, and PyYAML's in its place. */
const PYYAML = new Map<string, RegExp>([
  // Booleans: not y, Y, n or N.
  [String.raw`^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$`, /^(?:yes|Yes|YES|true|True|TRUE|on|On|ON)$/],
  [String.raw`^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$`, /^(?:no|No|NO|false|False|FALSE|off|Off|OFF)$/],
  // Integers: no leading zero but octal's.
  [String.raw`^[-+]?[0-9][0-9_]*$`, /^[-+]?(?:0|[1-9][0-9_]*)$/],
  [String.raw`^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$`, /^[-+]?[1-9][0-9_]*(?::[0-5]?[0-9])+$/],
  // Floats: a dot, and an exponent only after it, with its sign.
  [
    String.raw`^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$`,
    /^(?:[-+]?[0-9][0-9_]*\.[0-9_]*|\.[0-9][0-9_]*)[eE][-+][0-9]+$/,
  ],
  [String.raw`^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$`, /^(?:[-+]?[0-9][0-9_]*\.[0-9_]*|\.[0-9][0-9_]*)$/],
  // Dates: a month and a day of two digits when there is no time.
  [
    String.raw`^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\.[0-9]+)?)(?:[ \t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$`,
    /^(?:[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:[Tt]|[ \t]+)[0-9]{1,2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]*)?(?:[ \t]*(?:Z|[-+][0-9]{1,2}(?::[0-9]{2})?))?)$/,
  ],
]);

type Tags = Exclude<SchemaOptions['customTags'], undefined | null | readonly unknown[]> extends (tags: infer T) => unknown
  ? T
  : never;

/** The yaml package's YAML 1.1 tags, each narrowed to PyYAML's rule. */
function pyyamlTags(tags: Tags): Tags {
  return tags.map((tag) => {
    if (typeof tag !== 'object' || !('test' in tag) || !(tag.test instanceof RegExp)) return tag;
    const narrowed = PYYAML.get(tag.test.source);
    return narrowed ? ({ ...tag, test: narrowed } as typeof tag) : tag;
  });
}

/** Options for the yaml package that read YAML as PyYAML did; keys may repeat, and the last one counts. */
export const PYYAML_OPTIONS = {
  version: '1.1',
  uniqueKeys: false,
  customTags: pyyamlTags,
} as const satisfies ParseOptions & DocumentOptions & SchemaOptions;
