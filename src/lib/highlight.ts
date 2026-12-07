export type TokenKind =
  'plain' | 'key' | 'string' | 'number' | 'keyword' | 'bool' | 'comment' | 'tag';

export type CodeToken = { kind: TokenKind; text: string };

const MAX_HIGHLIGHT_CHARS = 120_000;

const LANG_BY_EXT: Record<string, string> = {
  json: 'json',
  js: 'js',
  mjs: 'js',
  cjs: 'js',
  jsx: 'js',
  ts: 'js',
  tsx: 'js',
  py: 'py',
  sql: 'sql',
  sh: 'sh',
  bash: 'sh',
  zsh: 'sh',
  ps1: 'sh',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'yaml',
  ini: 'yaml',
  conf: 'yaml',
  env: 'yaml',
  properties: 'yaml',
  html: 'xml',
  htm: 'xml',
  xml: 'xml',
  svg: 'xml',
  css: 'css',
  scss: 'css',
  log: 'log',
};

const PATTERNS: Record<string, RegExp> = {
  json: /("(?:\\.|[^"\\])*"(?=\s*:))|("(?:\\.|[^"\\])*")|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
  js: /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(import|export|from|default|const|let|var|function|return|if|else|for|while|switch|case|break|continue|try|catch|finally|throw|async|await|class|extends|new|typeof|instanceof|type|interface|enum|implements|private|public|protected|readonly)\b|\b(true|false|null|undefined)\b|\b(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/g,
  py: /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(def|class|return|if|elif|else|for|while|in|not|and|or|import|from|as|try|except|finally|raise|with|async|await|pass|break|continue|lambda|yield)\b|\b(True|False|None)\b|\b(\d+(?:\.\d+)?)\b/g,
  sql: /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:''|[^'])*')|\b(SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|LIMIT|OFFSET|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|ALTER|DROP|TABLE|INDEX|VIEW|AS|AND|OR|NOT|IN|IS|EXISTS|HAVING|UNION|DISTINCT|CASE|WHEN|THEN|ELSE|END)\b|\b(NULL|TRUE|FALSE)\b|\b(\d+(?:\.\d+)?)\b/gi,
  sh: /(#[^\n]*)|("(?:\\.|[^"\\])*"|'[^']*')|\b(if|then|else|elif|fi|for|do|done|while|case|esac|function|export|local|return|exit|echo|set|unset)\b|\b(\d+)\b/g,
  yaml: /(#[^\n]*)|(^[\t ]*[A-Za-z0-9_.-]+(?=\s*[:=]))|("(?:\\.|[^"\\])*"|'[^']*')|\b(true|false|null|yes|no)\b|\b(-?\d+(?:\.\d+)?)\b/gm,
  xml: /(<!--[\s\S]*?-->)|(<\/?[A-Za-z][\w:-]*|\/>|>)|("(?:\\.|[^"\\])*"|'[^']*')/g,
  css: /(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'[^']*')|([.#]?[A-Za-z_-][\w-]*(?=\s*:))|(-?\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|ms|s|deg)?|#[0-9a-fA-F]{3,8})\b/g,
  log: /(\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b)|\b(ERROR|FATAL|CRITICAL|FAIL|FAILED)\b|\b(WARN|WARNING)\b|\b(INFO|DEBUG|TRACE|OK)\b/g,
};

export function detectLanguage(filename: string): string | null {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  return LANG_BY_EXT[ext] || null;
}

export function tokenizeCode(text: string, filename: string): CodeToken[] | null {
  if (!text || text.length > MAX_HIGHLIGHT_CHARS) return null;
  const lang = detectLanguage(filename);
  if (!lang) return null;
  const regex = PATTERNS[lang];
  if (!regex) return null;
  regex.lastIndex = 0;

  const tokens: CodeToken[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > cursor) {
      tokens.push({ kind: 'plain', text: text.slice(cursor, match.index) });
    }
    const raw = match[0];
    let kind: TokenKind = 'plain';
    if (lang === 'json') {
      kind = match[1] ? 'key' : match[2] ? 'string' : match[3] ? 'bool' : 'number';
    } else if (lang === 'js' || lang === 'py' || lang === 'sql') {
      kind = match[1]
        ? 'comment'
        : match[2]
          ? 'string'
          : match[3]
            ? 'keyword'
            : match[4]
              ? 'bool'
              : 'number';
    } else if (lang === 'sh') {
      kind = match[1] ? 'comment' : match[2] ? 'string' : match[3] ? 'keyword' : 'number';
    } else if (lang === 'yaml') {
      kind = match[1]
        ? 'comment'
        : match[2]
          ? 'key'
          : match[3]
            ? 'string'
            : match[4]
              ? 'bool'
              : 'number';
    } else if (lang === 'xml') {
      kind = match[1] ? 'comment' : match[2] ? 'tag' : 'string';
    } else if (lang === 'css') {
      kind = match[1] ? 'comment' : match[2] ? 'string' : match[3] ? 'key' : 'number';
    } else if (lang === 'log') {
      kind = match[1] ? 'number' : match[2] ? 'tag' : match[3] ? 'keyword' : 'bool';
    }
    tokens.push({ kind, text: raw });
    cursor = match.index + raw.length;
    if (!raw.length) regex.lastIndex++;
  }
  if (cursor < text.length) {
    tokens.push({ kind: 'plain', text: text.slice(cursor) });
  }
  return tokens;
}
