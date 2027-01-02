import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { STRINGS } from "../i18n/strings.js";
import {
  createCopyMarkdownController,
  getCopyMarkdownAriaLabel,
  getCopyMarkdownLabel,
  parseMarkdownDocument,
  parseUserInlineNodes,
  parseUserMessageSegments,
  type CopyMarkdownController,
  type MarkdownBlockNode,
  type MarkdownCopyState,
  type MarkdownInlineNode,
} from "../state/markdown.js";
import { QA_PREVIEW_MAX_WEIGHT, summarizeCollapsedQuestion } from "../state/qa-summary.js";
import { stripControlCodes } from "../state/terminal-text.js";

function renderInlineNodes(
  nodes: readonly MarkdownInlineNode[],
  streaming: boolean,
  inLink: boolean,
): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.kind) {
      case "text":
        return <Fragment key={index}>{node.text}</Fragment>;
      case "strong":
        return <strong key={index}>{renderInlineNodes(node.children, streaming, inLink)}</strong>;
      case "em":
        return <em key={index}>{renderInlineNodes(node.children, streaming, inLink)}</em>;
      case "del":
        return <del key={index}>{renderInlineNodes(node.children, streaming, inLink)}</del>;
      case "codespan":
        return (
          <code key={index} className="md-codespan">
            {node.text}
          </code>
        );
      case "br":
        return <br key={index} />;
      case "checkbox":
        return (
          <input
            key={index}
            type="checkbox"
            className="md-task-checkbox"
            checked={node.checked}
            disabled
            readOnly
          />
        );
      case "image":
        return (
          <span key={index} className="md-image-inert">
            {node.alt.trim() ? `[Image: ${node.alt}]` : "[Image]"}
          </span>
        );
      case "link": {
        const content = renderInlineNodes(node.children, streaming, true);
        if (!streaming && !inLink && node.safeLink) {
          return (
            <a
              key={index}
              href={node.safeLink.href}
              target="_blank"
              rel="noopener noreferrer"
              title={node.safeLink.host}
              className="md-link"
            >
              {content}
            </a>
          );
        }
        return (
          <span key={index} className="md-link-inert">
            {content}
          </span>
        );
      }
    }
  });
}

function renderHeading(
  depth: 1 | 2 | 3 | 4 | 5 | 6,
  children: ReactNode[],
  key: number,
): ReactNode {
  const className = `md-heading md-h${depth}`;
  switch (depth) {
    case 1:
      return (
        <h1 key={key} className={className}>
          {children}
        </h1>
      );
    case 2:
      return (
        <h2 key={key} className={className}>
          {children}
        </h2>
      );
    case 3:
      return (
        <h3 key={key} className={className}>
          {children}
        </h3>
      );
    case 4:
      return (
        <h4 key={key} className={className}>
          {children}
        </h4>
      );
    case 5:
      return (
        <h5 key={key} className={className}>
          {children}
        </h5>
      );
    case 6:
      return (
        <h6 key={key} className={className}>
          {children}
        </h6>
      );
  }
}

function renderBlockNodes(
  blocks: readonly MarkdownBlockNode[],
  streaming: boolean,
): ReactNode[] {
  return blocks.map((block, index) => {
    switch (block.kind) {
      case "paragraph":
        return (
          <p key={index} className="md-p">
            {renderInlineNodes(block.children, streaming, false)}
          </p>
        );
      case "inline_group":
        return (
          <Fragment key={index}>
            {renderInlineNodes(block.children, streaming, false)}
          </Fragment>
        );
      case "heading":
        return renderHeading(
          block.depth,
          renderInlineNodes(block.children, streaming, false),
          index,
        );
      case "code":
        return (
          <div key={index} className="md-code-block" data-lang={block.lang ?? undefined}>
            {block.lang && <div className="md-code-lang">{block.lang}</div>}
            <pre className="md-pre">
              <code>{block.text}</code>
            </pre>
          </div>
        );
      case "blockquote":
        return (
          <blockquote key={index} className="md-blockquote">
            {renderBlockNodes(block.children, streaming)}
          </blockquote>
        );
      case "list": {
        const listClass = `md-list${block.allTask ? " md-task-list" : ""}`;
        const items = block.items.map((item, itemIndex) => (
          <li key={itemIndex} className={item.task ? "md-task-item" : undefined}>
            {renderBlockNodes(item.children, streaming)}
          </li>
        ));
        if (block.ordered) {
          return (
            <ol
              key={index}
              className={listClass}
              start={block.start !== 1 ? block.start : undefined}
            >
              {items}
            </ol>
          );
        }
        return (
          <ul key={index} className={listClass}>
            {items}
          </ul>
        );
      }
      case "table":
        return (
          <div key={index} className="md-table-wrap">
            <table className="md-table">
              <thead>
                <tr>
                  {block.header.map((cell, cellIndex) => (
                    <th
                      key={cellIndex}
                      style={cell.align ? { textAlign: cell.align } : undefined}
                    >
                      {renderInlineNodes(cell.children, streaming, false)}
                    </th>
                  ))}
                </tr>
              </thead>
              {block.rows.length > 0 && (
                <tbody>
                  {block.rows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) => (
                        <td
                          key={cellIndex}
                          style={cell.align ? { textAlign: cell.align } : undefined}
                        >
                          {renderInlineNodes(cell.children, streaming, false)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        );
      case "hr":
        return <hr key={index} className="md-hr" />;
      case "html_text":
        return (
          <p key={index} className="md-p md-raw-html">
            {block.text}
          </p>
        );
    }
  });
}

export type CopyMarkdownButtonViewProps = {
  copyState: MarkdownCopyState;
  onClick: () => void;
};

export function CopyMarkdownButtonView({ copyState, onClick }: CopyMarkdownButtonViewProps) {
  const strings = STRINGS.markdown;
  const label = getCopyMarkdownLabel(copyState, strings);
  const ariaLabel = getCopyMarkdownAriaLabel(copyState, strings);
  const statusText =
    copyState === "copied"
      ? strings.copiedLabel
      : copyState === "failed"
        ? strings.copyFailedLabel
        : "";

  return (
    <>
      <button
        type="button"
        className="md-copy-btn"
        aria-label={ariaLabel}
        title={strings.copyAriaLabel}
        data-copy-state={copyState}
        onClick={onClick}
      >
        {label}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {statusText}
      </span>
    </>
  );
}

export function CopyMarkdownButton({ text: rawText }: { text: string }) {
  const text = stripControlCodes(rawText);
  const [copyState, setCopyState] = useState<MarkdownCopyState>("idle");
  const textRef = useRef(text);
  textRef.current = text;
  const controllerRef = useRef<CopyMarkdownController | null>(null);

  useEffect(() => {
    const controller = createCopyMarkdownController({
      getText: () => textRef.current,
      onStateChange: setCopyState,
    });
    controllerRef.current = controller;
    return () => {
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, []);

  const prevTextRef = useRef(text);
  useEffect(() => {
    if (prevTextRef.current !== text) {
      prevTextRef.current = text;
      controllerRef.current?.reset();
    }
  }, [text]);

  const handleClick = useCallback(() => {
    void controllerRef.current?.copy();
  }, []);

  return <CopyMarkdownButtonView copyState={copyState} onClick={handleClick} />;
}

export type MarkdownTextProps = {
  text: string;
  streaming?: boolean;
  className?: string;
  showCopy?: boolean;
};

export const MarkdownText = memo(function MarkdownText({
  text: rawText,
  streaming = false,
  className,
  showCopy = true,
}: MarkdownTextProps) {
  const text = useMemo(() => stripControlCodes(rawText), [rawText]);
  const doc = useMemo(() => parseMarkdownDocument(text), [text]);
  const renderCopy = !streaming && showCopy;
  const rootClass = [
    "md-root",
    renderCopy ? "has-copy" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  if (doc.kind === "plain") {
    return (
      <div className={`${rootClass} md-plain`}>
        <div className="md-body">{doc.text}</div>
        {renderCopy && <CopyMarkdownButton text={text} />}
      </div>
    );
  }

  if (doc.blocks.length === 0) {
    return null;
  }

  return (
    <div className={rootClass}>
      <div className="md-body">{renderBlockNodes(doc.blocks, streaming)}</div>
      {renderCopy && <CopyMarkdownButton text={text} />}
    </div>
  );
});

function renderInlineFlattenedBlocks(
  blocks: readonly MarkdownBlockNode[],
  inertLinks = false,
): ReactNode[] {
  const parts: ReactNode[] = [];
  blocks.forEach((block, index) => {
    if (index > 0) {
      parts.push(<Fragment key={`sep-${index}`}> </Fragment>);
    }
    switch (block.kind) {
      case "paragraph":
      case "inline_group":
      case "heading":
        parts.push(
          <Fragment key={index}>{renderInlineNodes(block.children, false, inertLinks)}</Fragment>,
        );
        break;
      case "code":
        parts.push(
          <code key={index} className="md-codespan">
            {block.text}
          </code>,
        );
        break;
      case "blockquote":
        parts.push(
          <Fragment key={index}>{renderInlineFlattenedBlocks(block.children, inertLinks)}</Fragment>,
        );
        break;
      case "list":
        parts.push(
          <Fragment key={index}>
            {block.items.map((item, itemIndex) => (
              <Fragment key={itemIndex}>
                {itemIndex > 0 ? "; " : ""}
                {renderInlineFlattenedBlocks(item.children, inertLinks)}
              </Fragment>
            ))}
          </Fragment>,
        );
        break;
      case "table": {
        const allRows = [block.header, ...block.rows];
        parts.push(
          <Fragment key={index}>
            {allRows.map((row, rowIndex) => (
              <Fragment key={rowIndex}>
                {rowIndex > 0 ? " | " : ""}
                {row.map((cell, cellIndex) => (
                  <Fragment key={cellIndex}>
                    {cellIndex > 0 ? " · " : ""}
                    {renderInlineNodes(cell.children, false, inertLinks)}
                  </Fragment>
                ))}
              </Fragment>
            ))}
          </Fragment>,
        );
        break;
      }
      case "hr":
        parts.push(<Fragment key={index}>—</Fragment>);
        break;
      case "html_text":
        parts.push(<Fragment key={index}>{block.text}</Fragment>);
        break;
    }
  });
  return parts;
}

/**
 * Renders safe Markdown inline (for compact one-line summaries such as collapsed Q&A lines).
 * Uses the same safe parser as `MarkdownText`: never interprets raw HTML.
 */
export const InlineMarkdownText = memo(function InlineMarkdownText({
  text: rawText,
  inertLinks = false,
}: {
  text: string;
  inertLinks?: boolean;
}) {
  const text = useMemo(() => stripControlCodes(rawText), [rawText]);
  const doc = useMemo(() => parseMarkdownDocument(text), [text]);
  if (doc.kind === "plain") {
    return <>{doc.text}</>;
  }
  if (doc.blocks.length === 0) {
    return null;
  }
  return <>{renderInlineFlattenedBlocks(doc.blocks, inertLinks)}</>;
});

/**
 * Renders the first line of a resolved/cancelled question for the collapsed Q/A summary,
 * cut cleanly with "…" when long and keeping links inert so it is safe inside a button.
 */
export const CollapsedQuestionPreview = memo(function CollapsedQuestionPreview({
  text: rawText,
  maxWeight = QA_PREVIEW_MAX_WEIGHT,
}: {
  text: string;
  maxWeight?: number;
}) {
  const summary = useMemo(
    () => summarizeCollapsedQuestion(rawText, maxWeight),
    [rawText, maxWeight],
  );
  if (summary.nodes.length === 0) {
    return null;
  }
  return <>{renderInlineNodes(summary.nodes, false, true)}</>;
});

function renderUserPlainText(text: string): ReactNode {
  const inlineNodes = parseUserInlineNodes(text);
  if (!inlineNodes) {
    return text;
  }
  return renderInlineNodes(inlineNodes, false, false);
}

/**
 * Renders literal text with inline `code` spans styled as code (and raw HTML safely escaped).
 */
export const InlineCodeText = memo(function InlineCodeText({ text: rawText }: { text: string }) {
  const text = useMemo(() => stripControlCodes(rawText), [rawText]);
  const inlineNodes = useMemo(() => parseUserInlineNodes(text), [text]);
  if (!inlineNodes) {
    return <>{text}</>;
  }
  return <>{renderInlineNodes(inlineNodes, false, false)}</>;
});

/**
 * Renders person-authored messages safely: ordinary prose stays literal (preserving
 * Shift+Enter newlines and escaping HTML), while inline `code` spans and triple-backtick
 * fenced blocks render with the same code styling as agent messages.
 */
export const UserMessageText = memo(function UserMessageText({ text: rawText }: { text: string }) {
  const text = useMemo(() => stripControlCodes(rawText), [rawText]);
  const segments = useMemo(() => parseUserMessageSegments(text), [text]);
  const inlineNodes = useMemo(
    () => (segments ? null : parseUserInlineNodes(text)),
    [segments, text],
  );
  if (!segments) {
    if (!inlineNodes) {
      return <>{text}</>;
    }
    return <>{renderInlineNodes(inlineNodes, false, false)}</>;
  }
  return (
    <div className="md-root md-user-fenced">
      <div className="md-body">
        {segments.map((segment, index) => {
          if (segment.kind === "code") {
            return (
              <div key={index} className="md-code-block" data-lang={segment.lang ?? undefined}>
                {segment.lang && <div className="md-code-lang">{segment.lang}</div>}
                <pre className="md-pre">
                  <code>{segment.text}</code>
                </pre>
              </div>
            );
          }
          return (
            <div key={index} className="md-user-plain">
              {renderUserPlainText(segment.text)}
            </div>
          );
        })}
      </div>
    </div>
  );
});
