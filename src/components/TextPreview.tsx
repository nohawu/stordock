import { t as i18nText } from '../i18n/index';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Braces, ChevronDown, ChevronUp, Maximize2, Search, WrapText, X } from 'lucide-react';
import { safeLink, csvRows } from '../lib/textViews';
import { tokenizeCode } from '../lib/highlight';
import { storage } from '../lib/storage';
import { Modal } from './Modal';
function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let previous = 0;
  for (const match of text.matchAll(
    /`([^`\n]{1,1000})`|\*\*([^*\n]{1,1000})\*\*|\[([^\]\n]{1,500})\]\(([^)\s]{1,2048})\)/g,
  )) {
    const index = match.index!;
    parts.push(text.slice(previous, index));
    const url = match[4] && safeLink(match[4]);
    parts.push(
      match[1] ? (
        <code key={index}>{match[1]}</code>
      ) : match[2] ? (
        <strong key={index}>{match[2]}</strong>
      ) : url ? (
        <a
          key={index}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(event) => {
            if (window.ossDesk) {
              event.preventDefault();
              void storage
                .feature('links:open', {
                  url,
                })
                .catch(() => {});
            }
          }}
        >
          {match[3]}
        </a>
      ) : (
        match[0]
      ),
    );
    previous = index + match[0].length;
  }
  parts.push(text.slice(previous));
  return parts;
}
export function MarkdownView({ content }: { content: string }) {
  const lines = content.split(/\r?\n/).slice(0, 3000),
    nodes: ReactNode[] = [];
  let code: string[] | undefined;
  lines.forEach((line, index) => {
    if (/^```/.test(line)) {
      if (code) {
        nodes.push(
          <pre key={index}>
            <code>{code.join('\n')}</code>
          </pre>,
        );
        code = undefined;
      } else code = [];
      return;
    }
    if (code) {
      code.push(line);
      return;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const Tag = `h${heading[1].length}` as 'h1';
      nodes.push(<Tag key={index}>{inline(heading[2])}</Tag>);
    } else if (/^>\s?/.test(line))
      nodes.push(<blockquote key={index}>{inline(line.replace(/^>\s?/, ''))}</blockquote>);
    else if (/^\s*[-*+]\s+/.test(line))
      nodes.push(
        <div className="markdown-list-item" key={index}>
          • {inline(line.replace(/^\s*[-*+]\s+/, ''))}
        </div>,
      );
    else if (line) nodes.push(<p key={index}>{inline(line)}</p>);
  });
  if (code)
    nodes.push(
      <pre key="unclosed">
        <code>{code.join('\n')}</code>
      </pre>,
    );
  return (
    <div className="markdown-preview">
      {nodes}
      {content.split('\n').length > 3000 && (
        <p>{i18nText('仅渲染前 3000 行，完整内容可在源码中查看。')}</p>
      )}
    </div>
  );
}
export function TextPreview({
  content,
  name,
  onEdit,
}: {
  content: string;
  name: string;
  onEdit?(): void;
}) {
  const format = /\.md$/i.test(name) ? 'markdown' : /\.csv$/i.test(name) ? 'csv' : undefined;
  const isJson = /\.json$/i.test(name);
  const [mode, setMode] = useState('source');
  const [wrap, setWrap] = useState(true);
  const [formatted, setFormatted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIndex, setFindIndex] = useState(0);
  const findInputRef = useRef<HTMLInputElement>(null);
  const codeContentRef = useRef<HTMLPreElement>(null);

  const displayText = useMemo(() => {
    if (!formatted || !isJson) return content;
    try {
      return JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      return content;
    }
  }, [content, formatted, isJson]);

  const tokens = useMemo(
    () => (mode === 'source' ? tokenizeCode(displayText, name) : null),
    [displayText, name, mode],
  );

  const matchRanges = useMemo(() => {
    const needle = findQuery.trim().toLowerCase();
    if (!expanded || !needle || mode !== 'source') return [];
    const haystack = displayText.toLowerCase();
    const ranges: [number, number][] = [];
    let pos = 0;
    while (ranges.length < 1000) {
      const idx = haystack.indexOf(needle, pos);
      if (idx < 0) break;
      ranges.push([idx, idx + needle.length]);
      pos = idx + needle.length;
    }
    return ranges;
  }, [displayText, expanded, findQuery, mode]);

  useEffect(() => {
    setFindIndex(0);
  }, [findQuery, expanded]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        findInputRef.current?.focus();
        findInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  useEffect(() => {
    if (!expanded || !matchRanges.length) return;
    const active = codeContentRef.current?.querySelector('.code-match-active');
    if (active && 'scrollIntoView' in active) {
      (active as HTMLElement).scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [expanded, findIndex, matchRanges.length]);

  const highlightedNodes = useMemo(() => {
    if (!tokens) return displayText;
    return tokens.map((token, idx) =>
      token.kind === 'plain' ? (
        token.text
      ) : (
        <span key={idx} className={`tok-${token.kind}`}>
          {token.text}
        </span>
      ),
    );
  }, [tokens, displayText]);

  const readerNodes = useMemo(() => {
    if (!matchRanges.length) return highlightedNodes;
    const nodes: ReactNode[] = [];
    let cursor = 0;
    matchRanges.forEach(([start, end], index) => {
      if (start > cursor) nodes.push(displayText.slice(cursor, start));
      nodes.push(
        <mark
          key={start}
          className={index === findIndex ? 'code-match code-match-active' : 'code-match'}
        >
          {displayText.slice(start, end)}
        </mark>,
      );
      cursor = end;
    });
    if (cursor < displayText.length) nodes.push(displayText.slice(cursor));
    return nodes;
  }, [displayText, findIndex, highlightedNodes, matchRanges]);

  const table = useMemo(() => {
    if (mode !== 'csv') return undefined;
    try {
      return {
        rows: csvRows(content),
      };
    } catch (error) {
      return {
        error: (error as Error).message,
      };
    }
  }, [content, mode]);

  const lines = useMemo(
    () => (expanded ? displayText.split(/\r?\n/) : []),
    [displayText, expanded],
  );

  return (
    <>
      <div className="text-preview-toolbar">
        {format ? (
          <div className="segmented-control compact-segmented">
            <button className={mode === 'source' ? 'active' : ''} onClick={() => setMode('source')}>
              {i18nText('源码')}
            </button>
            <button className={mode === format ? 'active' : ''} onClick={() => setMode(format)}>
              {format === 'csv' ? i18nText('表格（前 200 行）') : i18nText('渲染')}
            </button>
          </div>
        ) : (
          <span className="text-preview-meta">{i18nText('文本预览')}</span>
        )}
        <div className="text-preview-tools">
          {isJson && mode === 'source' && (
            <button
              type="button"
              className={`icon-button ${formatted ? 'is-active' : ''}`}
              title={i18nText('格式化 JSON')}
              aria-label={i18nText('格式化 JSON')}
              onClick={() => setFormatted((value) => !value)}
            >
              <Braces size={13} />
            </button>
          )}
          {mode === 'source' && (
            <button
              type="button"
              className={`icon-button ${wrap ? 'is-active' : ''}`}
              title={i18nText('切换自动换行')}
              aria-label={i18nText('切换自动换行')}
              onClick={() => setWrap((value) => !value)}
            >
              <WrapText size={13} />
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            title={i18nText('放大查看')}
            aria-label={i18nText('放大查看')}
            onClick={() => setExpanded(true)}
          >
            <Maximize2 size={13} />
          </button>
          {onEdit && (
            <button type="button" className="button mini" onClick={onEdit}>
              {i18nText('编辑文本')}
            </button>
          )}
        </div>
      </div>
      {mode === 'source' ? (
        <pre className={`text-preview ${wrap ? '' : 'no-wrap'}`}>{highlightedNodes}</pre>
      ) : mode === 'markdown' ? (
        <MarkdownView content={content} />
      ) : table?.error ? (
        <p role="alert" className="inline-error">
          {table.error}
        </p>
      ) : (
        <div className="csv-preview">
          <table>
            <tbody>
              {table?.rows?.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, column) => (
                    <td key={column}>{cell.length > 4096 ? cell.slice(0, 4096) + '…' : cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {expanded && (
        <Modal
          title={name}
          subtitle={`${lines.length} ${i18nText('行')}`}
          wide
          className="text-reader-modal"
          onClose={() => setExpanded(false)}
        >
          {mode === 'markdown' ? (
            <MarkdownView content={content} />
          ) : (
            <>
              <div className="code-find-bar">
                <Search size={13} />
                <input
                  ref={findInputRef}
                  value={findQuery}
                  aria-label={i18nText('在文本中查找')}
                  placeholder={i18nText('查找内容 (Ctrl/⌘ + F)…')}
                  onChange={(event) => setFindQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && matchRanges.length) {
                      event.preventDefault();
                      setFindIndex((i) =>
                        event.shiftKey
                          ? (i - 1 + matchRanges.length) % matchRanges.length
                          : (i + 1) % matchRanges.length,
                      );
                    }
                  }}
                />
                {findQuery.trim() && (
                  <span className="code-find-count">
                    {matchRanges.length
                      ? `${findIndex + 1} / ${matchRanges.length}`
                      : i18nText('无匹配')}
                  </span>
                )}
                <button
                  type="button"
                  className="icon-button mini"
                  disabled={!matchRanges.length}
                  aria-label={i18nText('上一处匹配')}
                  onClick={() =>
                    setFindIndex((i) => (i - 1 + matchRanges.length) % matchRanges.length)
                  }
                >
                  <ChevronUp size={13} />
                </button>
                <button
                  type="button"
                  className="icon-button mini"
                  disabled={!matchRanges.length}
                  aria-label={i18nText('下一处匹配')}
                  onClick={() => setFindIndex((i) => (i + 1) % matchRanges.length)}
                >
                  <ChevronDown size={13} />
                </button>
                {findQuery && (
                  <button
                    type="button"
                    className="icon-button mini"
                    aria-label={i18nText('清空查找')}
                    onClick={() => setFindQuery('')}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              <div className={`code-reader ${wrap ? '' : 'no-wrap'}`}>
                <div className="code-gutter" aria-hidden="true">
                  {lines.map((_, index) => (
                    <span key={index}>{index + 1}</span>
                  ))}
                </div>
                <pre ref={codeContentRef} className="code-content">
                  {readerNodes}
                </pre>
              </div>
            </>
          )}
          <div className="modal-footer right">
            {onEdit && (
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setExpanded(false);
                  onEdit();
                }}
              >
                {i18nText('编辑文本')}
              </button>
            )}
            <button type="button" className="button primary" onClick={() => setExpanded(false)}>
              {i18nText('关闭')}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
