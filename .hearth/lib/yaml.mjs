/* A deliberately small YAML reader, for one file: docs/HEARTH_ROADMAP.yaml.

   Hearth has no YAML dependency and this bootstrap is not the place to add one, so the
   roadmap is read by hand. The safety property that matters is not breadth — it is that
   this refuses what it does not understand instead of guessing. A parser that silently
   mis-reads an anchor or a flow mapping would hand the orchestrator a phase list that is
   not the one a human wrote, and the orchestrator would then act on it. So every
   construct outside the documented subset raises.

   Supported: nested mappings, sequences of scalars, sequences of mappings, folded (`>`)
   and literal (`|`) block scalars with optional `-` chomping, quoted and plain scalars,
   empty flow collections (`[]`, `{}`), `#` comments, and the booleans/null/number forms
   below.

   Refused, by name: tabs in indentation, anchors, aliases, tags, merge keys, multiple
   documents, and non-empty flow collections. */

class YamlError extends Error {
  constructor(message, lineNo) {
    super(lineNo ? `${message} (line ${lineNo})` : message);
    this.name = 'YamlError';
    this.lineNo = lineNo ?? null;
  }
}

/* `#` only starts a comment at the start of a value or after whitespace, and never inside
   quotes. Getting this wrong would truncate a phase objective at its first hash. */
function stripComment(text) {
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\' && quote === '"') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i);
  }
  return text;
}

function scanLines(source) {
  const lines = [];
  source.split(/\r?\n/).forEach((raw, index) => {
    const lineNo = index + 1;
    if (raw.includes('\t') && /^\s*\t/.test(raw)) {
      throw new YamlError('tabs may not be used for indentation', lineNo);
    }
    if (/^(---|\.\.\.)\s*$/.test(raw)) {
      throw new YamlError('multi-document YAML is not supported', lineNo);
    }
    const indent = raw.length - raw.trimStart().length;
    const content = stripComment(raw.trimStart()).trimEnd();
    if (content === '') return;
    lines.push({ indent, content, lineNo, raw });
  });
  return lines;
}

function refuseUnsupported(text, lineNo) {
  if (/^[&*]\S/.test(text)) throw new YamlError('anchors and aliases are not supported', lineNo);
  if (/^!/.test(text)) throw new YamlError('tags are not supported', lineNo);
  if (/^\[/.test(text) && text.replace(/\s/g, '') !== '[]') {
    throw new YamlError('inline sequences are not supported; use a block sequence', lineNo);
  }
  if (/^\{/.test(text) && text.replace(/\s/g, '') !== '{}') {
    throw new YamlError('inline mappings are not supported; use a block mapping', lineNo);
  }
}

function parseScalar(text, lineNo) {
  refuseUnsupported(text, lineNo);
  if (text === '' || text === '~' || text === 'null') return null;
  if (text === '[]') return [];
  if (text === '{}') return {};
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (/^-?\d+$/.test(text)) return Number.parseInt(text, 10);
  if (/^-?\d+\.\d+$/.test(text)) return Number.parseFloat(text);
  if (text.startsWith('"') && text.endsWith('"') && text.length >= 2) {
    return text.slice(1, -1).replace(/\\(["\\nt])/g, (_, c) => ({ '"': '"', '\\': '\\', n: '\n', t: '\t' }[c]));
  }
  if (text.startsWith("'") && text.endsWith("'") && text.length >= 2) {
    return text.slice(1, -1).replace(/''/g, "'");
  }
  return text;
}

/* A block scalar owns every following line indented past the key that introduced it.
   Folded joins with spaces and keeps blank lines as paragraph breaks; literal keeps them. */
function readBlockScalar(lines, start, parentIndent, header) {
  const folded = header[0] === '>';
  const chomp = header.slice(1);
  if (chomp !== '' && chomp !== '-' && chomp !== '+') {
    throw new YamlError(`unsupported block scalar header "${header}"`, lines[start - 1]?.lineNo);
  }
  const body = [];
  let i = start;
  let blockIndent = null;
  while (i < lines.length && lines[i].indent > parentIndent) {
    if (blockIndent === null) blockIndent = lines[i].indent;
    body.push(lines[i].raw.slice(Math.min(blockIndent, lines[i].indent)).trimEnd());
    i += 1;
  }
  let text;
  if (folded) {
    const paragraphs = [];
    let current = [];
    for (const line of body) {
      if (line.trim() === '') { paragraphs.push(current.join(' ')); current = []; }
      else current.push(line.trim());
    }
    paragraphs.push(current.join(' '));
    text = paragraphs.join('\n\n');
  } else {
    text = body.join('\n');
  }
  if (chomp === '-') text = text.replace(/\n+$/, '');
  else if (text !== '') text = `${text.replace(/\n+$/, '')}\n`;
  return [text, i];
}

function parseNode(lines, start, indent) {
  if (start >= lines.length || lines[start].indent < indent) return [null, start];
  return lines[start].content === '-' || lines[start].content.startsWith('- ')
    ? parseSequence(lines, start, indent)
    : parseMapping(lines, start, indent);
}

function parseSequence(lines, start, indent) {
  const out = [];
  let i = start;
  while (i < lines.length && lines[i].indent === indent) {
    const line = lines[i];
    if (line.content !== '-' && !line.content.startsWith('- ')) break;
    const inline = line.content === '-' ? '' : line.content.slice(2).trim();
    if (inline === '') {
      i += 1;
      const [value, next] = parseNode(lines, i, i < lines.length ? lines[i].indent : indent + 1);
      out.push(value);
      i = next;
      continue;
    }
    /* "- key: value" opens a mapping whose remaining keys sit under the dash. A quoted
       entry is always a scalar here, so "- 'a: b'" does not become a mapping. */
    if (!/^["']/.test(inline) && /^[^\s:][^:]*:(\s|$)/.test(inline)) {
      const virtual = [{ indent: indent + 2, content: inline, lineNo: line.lineNo, raw: ' '.repeat(indent + 2) + inline }];
      let j = i + 1;
      while (j < lines.length && lines[j].indent > indent) { virtual.push(lines[j]); j += 1; }
      const [value] = parseMapping(virtual, 0, indent + 2);
      out.push(value);
      i = j;
      continue;
    }
    out.push(parseScalar(inline, line.lineNo));
    i += 1;
  }
  if (i === start) throw new YamlError('expected a sequence entry', lines[start].lineNo);
  return [out, i];
}

function parseMapping(lines, start, indent) {
  const out = {};
  let i = start;
  while (i < lines.length && lines[i].indent === indent) {
    const line = lines[i];
    if (line.content.startsWith('- ') || line.content === '-') break;
    const split = line.content.match(/^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^:]+):(?:\s+(.*))?$/);
    if (!split) throw new YamlError(`expected "key: value"`, line.lineNo);
    const key = String(parseScalar(split[1].trim(), line.lineNo));
    if (key === '<<') throw new YamlError('merge keys are not supported', line.lineNo);
    if (Object.hasOwn(out, key)) throw new YamlError(`duplicate key "${key}"`, line.lineNo);
    const rest = (split[2] ?? '').trim();

    if (rest === '>' || rest === '|' || /^[>|][-+]$/.test(rest)) {
      const [text, next] = readBlockScalar(lines, i + 1, indent, rest);
      out[key] = text;
      i = next;
      continue;
    }
    if (rest === '') {
      const childIndent = i + 1 < lines.length ? lines[i + 1].indent : -1;
      /* A sequence may be written at the parent's own indentation. */
      const isChild = childIndent > indent
        || (childIndent === indent && (lines[i + 1].content === '-' || lines[i + 1].content.startsWith('- ')));
      if (isChild) {
        const [value, next] = parseNode(lines, i + 1, childIndent);
        out[key] = value;
        i = next;
        continue;
      }
      out[key] = null;
      i += 1;
      continue;
    }
    out[key] = parseScalar(rest, line.lineNo);
    i += 1;
  }
  if (i === start) throw new YamlError('expected a mapping entry', lines[start].lineNo);
  return [out, i];
}

export function parseYaml(source) {
  const lines = scanLines(source);
  if (lines.length === 0) return null;
  const [value, next] = parseNode(lines, 0, lines[0].indent);
  if (next !== lines.length) {
    throw new YamlError('unexpected indentation; the document did not parse to its end', lines[next].lineNo);
  }
  return value;
}

export { YamlError };
