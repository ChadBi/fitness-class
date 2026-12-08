"use client";

/**
 * 智能体回复 Markdown 渲染组件：
 *  - 全 React JSX 映射渲染（零 dangerouslySetInnerHTML），自动适配深浅色主题
 *  - 支持流式未闭合代码块、表格横向滚动、知识库角标 [n] 点击溯源
 */
import { Fragment, useMemo } from "react";
import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  type InlineToken,
  type TableAlign,
} from "@/lib/agent/markdown";
import type { AgentCitation } from "@/lib/agent/types";

function renderInline(
  tokens: InlineToken[],
  citationSet: Set<number>,
  onCitationClick?: (index: number) => void,
  keyPrefix = "in"
) {
  return tokens.map((tok, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (tok.type) {
      case "text":
        return <Fragment key={key}>{tok.text}</Fragment>;
      case "code":
        return (
          <code
            key={key}
            className="mx-0.5 rounded bg-well px-1.5 py-0.5 font-mono text-[11.5px] text-ink"
          >
            {tok.text}
          </code>
        );
      case "boldItalic":
        return (
          <strong key={key} className="font-semibold italic text-ink">
            {renderInline(tok.children, citationSet, onCitationClick, key)}
          </strong>
        );
      case "bold":
        return (
          <strong key={key} className="font-semibold text-ink">
            {renderInline(tok.children, citationSet, onCitationClick, key)}
          </strong>
        );
      case "italic":
        return (
          <em key={key} className="italic">
            {renderInline(tok.children, citationSet, onCitationClick, key)}
          </em>
        );
      case "strike":
        return (
          <del key={key} className="text-sub line-through">
            {renderInline(tok.children, citationSet, onCitationClick, key)}
          </del>
        );
      case "link": {
        const external = /^https?:\/\//i.test(tok.href);
        return (
          <a
            key={key}
            href={tok.href}
            target={external ? "_blank" : undefined}
            rel={external ? "noopener noreferrer" : undefined}
            className="text-brand underline underline-offset-2 hover:opacity-80"
          >
            {tok.label}
          </a>
        );
      }
      case "citation": {
        if (citationSet.has(tok.index) && onCitationClick) {
          return (
            <button
              key={key}
              type="button"
              onClick={() => onCitationClick(tok.index)}
              className="mx-0.5 inline-flex items-center rounded border border-brand-line bg-brand-soft/50 px-1 py-0 text-[10.5px] font-medium leading-tight text-brand hover:bg-brand-soft"
              title={`查看参考来源 [${tok.index}]`}
            >
              [{tok.index}]
            </button>
          );
        }
        return <Fragment key={key}>[{tok.index}]</Fragment>;
      }
    }
  });
}

function alignClass(align: TableAlign | undefined): string {
  if (align === "center") return "text-center";
  if (align === "right") return "text-right";
  return "text-left";
}

export function MarkdownContent({
  content,
  citations,
  onCitationClick,
}: {
  content: string;
  citations?: AgentCitation[];
  onCitationClick?: (index: number) => void;
}) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);
  const citationSet = useMemo(
    () => new Set((citations ?? []).map((c) => c.index)),
    [citations]
  );

  if (blocks.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2 text-[12.5px] leading-relaxed text-body">
      {blocks.map((block, idx) => {
        const key = `b-${idx}`;
        switch (block.type) {
          case "heading": {
            const inner = renderInline(
              parseInlineMarkdown(block.text),
              citationSet,
              onCitationClick,
              key
            );
            if (block.level === 1) {
              return (
                <h1 key={key} className="mt-3 text-[15px] font-bold leading-snug text-ink first:mt-0">
                  {inner}
                </h1>
              );
            }
            if (block.level === 2) {
              return (
                <h2 key={key} className="mt-2.5 text-[14px] font-semibold leading-snug text-ink first:mt-0">
                  {inner}
                </h2>
              );
            }
            if (block.level === 3) {
              return (
                <h3 key={key} className="mt-2 text-[13px] font-semibold leading-snug text-ink first:mt-0">
                  {inner}
                </h3>
              );
            }
            return (
              <h4 key={key} className="mt-1.5 text-[12.5px] font-semibold leading-snug text-ink first:mt-0">
                {inner}
              </h4>
            );
          }

          case "paragraph":
            return (
              <p key={key} className="break-words leading-relaxed text-body">
                {block.lines.map((line, lIdx) => (
                  <Fragment key={`${key}-l-${lIdx}`}>
                    {lIdx > 0 && <br />}
                    {renderInline(
                      parseInlineMarkdown(line),
                      citationSet,
                      onCitationClick,
                      `${key}-l-${lIdx}`
                    )}
                  </Fragment>
                ))}
              </p>
            );

          case "hr":
            return <hr key={key} className="my-2 border-line" />;

          case "blockquote":
            return (
              <blockquote
                key={key}
                className="my-1.5 rounded-r-btn border-l-2 border-brand/60 bg-well/40 py-1.5 pl-3 pr-2.5 text-[12px] text-sub"
              >
                {block.lines.map((line, lIdx) => (
                  <p key={`${key}-q-${lIdx}`} className="leading-relaxed">
                    {line
                      ? renderInline(
                          parseInlineMarkdown(line),
                          citationSet,
                          onCitationClick,
                          `${key}-q-${lIdx}`
                        )
                      : "\u00A0"}
                  </p>
                ))}
              </blockquote>
            );

          case "code":
            return (
              <div
                key={key}
                className="my-1.5 overflow-hidden rounded-btn border border-line bg-well/80"
              >
                {block.lang && (
                  <div className="border-b border-line/70 bg-well px-3 py-1 font-mono text-[10.5px] text-sub">
                    {block.lang}
                  </div>
                )}
                <pre className="overflow-x-auto p-2.5 font-mono text-[11.5px] leading-relaxed text-ink">
                  <code>{block.code}</code>
                </pre>
              </div>
            );

          case "list": {
            const ListTag = block.ordered ? "ol" : "ul";
            const listClass = block.ordered ? "list-decimal" : "list-disc";
            return (
              <ListTag key={key} className={`${listClass} space-y-1 pl-5 text-body marker:text-sub`}>
                {block.items.map((item, itIdx) => (
                  <li key={`${key}-i-${itIdx}`} className="leading-relaxed">
                    <span>
                      {renderInline(
                        parseInlineMarkdown(item.text),
                        citationSet,
                        onCitationClick,
                        `${key}-i-${itIdx}`
                      )}
                    </span>
                    {item.children.length > 0 && (
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[12px] text-body marker:text-sub">
                        {item.children.map((ch, cIdx) => (
                          <li key={`${key}-i-${itIdx}-c-${cIdx}`} className="leading-relaxed">
                            {ch.ordered ? `${cIdx + 1}. ` : ""}
                            {renderInline(
                              parseInlineMarkdown(ch.text),
                              citationSet,
                              onCitationClick,
                              `${key}-i-${itIdx}-c-${cIdx}`
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ListTag>
            );
          }

          case "table":
            return (
              <div key={key} className="my-1.5 overflow-x-auto rounded-btn border border-line bg-well/30">
                <table className="w-full border-collapse text-[11.5px]">
                  <thead>
                    <tr className="border-b border-line bg-well/70">
                      {block.headers.map((h, hIdx) => (
                        <th
                          key={`${key}-h-${hIdx}`}
                          className={`whitespace-nowrap px-2.5 py-1.5 font-semibold text-ink ${alignClass(
                            block.alignments[hIdx]
                          )}`}
                        >
                          {renderInline(
                            parseInlineMarkdown(h),
                            citationSet,
                            onCitationClick,
                            `${key}-h-${hIdx}`
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr key={`${key}-r-${rIdx}`} className="border-b border-line/60 last:border-0">
                        {row.map((cell, cIdx) => (
                          <td
                            key={`${key}-r-${rIdx}-c-${cIdx}`}
                            className={`px-2.5 py-1.5 align-top text-body ${alignClass(
                              block.alignments[cIdx]
                            )}`}
                          >
                            {renderInline(
                              parseInlineMarkdown(cell),
                              citationSet,
                              onCitationClick,
                              `${key}-r-${rIdx}-c-${cIdx}`
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
