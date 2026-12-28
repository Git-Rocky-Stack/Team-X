import { type InlineToken, parseBlocks, parseInline } from '@/lib/markdown.js';
import { cn } from '@/lib/utils.js';

function InlineContent({ token }: { token: InlineToken }) {
  switch (token.kind) {
    case 'strong':
      return <strong>{token.text}</strong>;
    case 'emphasis':
      return <em>{token.text}</em>;
    case 'code':
      return <code className="rounded-inset bg-foreground/10 px-1 text-code-sm">{token.text}</code>;
    case 'link':
      // The renderer never navigates on its own, so the address is shown rather than hidden.
      return (
        <span>
          {token.text} (<span className="break-all text-code-sm">{token.href}</span>)
        </span>
      );
    default:
      return <>{token.text}</>;
  }
}

function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((token, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: tokens are derived from one immutable string
        <InlineContent key={index} token={token} />
      ))}
    </>
  );
}

interface RichTextProps {
  /** Markdown as a model or a person wrote it. */
  children: string;
  className?: string;
}

/**
 * Written content from employees and the Copilot. List items hang on indent
 * alone: the console has no bullets.
 */
export function RichText({ children, className }: RichTextProps) {
  return (
    <div className={cn('space-y-2 break-words', className)}>
      {parseBlocks(children).map((block, index) => {
        // Blocks only ever append while a reply streams, so the position is the identity.
        const key = index;
        switch (block.kind) {
          case 'heading':
            return (
              <p key={key}>
                <strong>
                  <Inline text={block.text} />
                </strong>
              </p>
            );
          case 'code':
            return (
              <pre
                key={key}
                className="tray overflow-x-auto whitespace-pre-wrap px-3 py-2 text-code-sm"
              >
                {block.text}
              </pre>
            );
          case 'rule':
            return <hr key={key} className="border-hairline" />;
          case 'list':
            return (
              <ul key={key} className="space-y-1">
                {block.items.map((item, itemIndex) => (
                  <li
                    // biome-ignore lint/suspicious/noArrayIndexKey: same as the blocks above
                    key={itemIndex}
                    className={cn('flex gap-2 pl-3', item.depth > 0 && 'pl-8')}
                  >
                    {item.marker ? <span className="tabular-nums">{item.marker}</span> : null}
                    <span className="min-w-0">
                      <Inline text={item.text} />
                    </span>
                  </li>
                ))}
              </ul>
            );
          default:
            return (
              <p key={key} className="whitespace-pre-wrap">
                <Inline text={block.text} />
              </p>
            );
        }
      })}
    </div>
  );
}
