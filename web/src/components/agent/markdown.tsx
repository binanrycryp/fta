import type { ReactNode } from 'react';

/** Minimal, safe markdown: fenced code, paragraphs, **bold**, `code`, soft breaks. */
export function InlineMarkdown({ text }: { text: string }) {
  const chunks = text.split('```');
  return (
    <>
      {chunks.map((chunk, index) => {
        if (index % 2 === 1) {
          const [firstLine, ...rest] = chunk.replace(/^\n/, '').split('\n');
          const hasLang = /^[a-zA-Z0-9+#-]{1,16}$/.test((firstLine || '').trim());
          const code = (hasLang ? rest.join('\n') : chunk).replace(/\n$/, '');
          return (
            <div className="resp-code" key={`code-${index}`}>
              {hasLang && <span className="resp-code-lang">{firstLine.trim()}</span>}
              <pre>{code}</pre>
            </div>
          );
        }
        return <Prose key={`prose-${index}`} text={chunk} />;
      })}
    </>
  );
}

function Prose({ text }: { text: string }) {
  const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  return (
    <>
      {paragraphs.map((paragraph, pIndex) => {
        const lines = paragraph.split('\n');
        return (
          <p key={pIndex}>
            {lines.map((line, lIndex) => (
              <span key={lIndex}>
                {renderInline(line)}
                {lIndex < lines.length - 1 && <br />}
              </span>
            ))}
          </p>
        );
      })}
    </>
  );
}

function renderInline(line: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > last) out.push(line.slice(last, match.index));
    const token = match[1];
    if (token.startsWith('**')) out.push(<strong key={`b${key}`}>{token.slice(2, -2)}</strong>);
    else out.push(<code key={`c${key}`}>{token.slice(1, -1)}</code>);
    key += 1;
    last = match.index + token.length;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
}

/** Split terminal/diff output into coloured rows when it looks like a patch. */
export function isDiff(text: string): boolean {
  return /^diff --git |^@@ |^\+\+\+ |^--- /m.test(text) || /\n\+[^+].*\n-[^-]/m.test(text);
}

export function DiffBlock({ text }: { text: string }) {
  return (
    <pre className="trace-out">
      {text.split('\n').map((line, i) => {
        const cls = line.startsWith('+') && !line.startsWith('+++')
          ? 'add'
          : line.startsWith('-') && !line.startsWith('---')
            ? 'del'
            : line.startsWith('@@') || line.startsWith('diff --git') || line.startsWith('index ')
              ? 'meta'
              : undefined;
        return (
          <div key={i} className={cls ? `diff-line ${cls}` : 'diff-line'}>
            {line || ' '}
          </div>
        );
      })}
    </pre>
  );
}
