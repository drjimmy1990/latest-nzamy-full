import { excerptBlocks, type InlineRun } from "@/lib/library/excerptBlocks";

/**
 * A law's public excerpt drawn as text (batch seo1): headings, lists, tables
 * and bold runs instead of its raw Markdown / HTML marks. Every word is drawn
 * as React text — never as HTML — and is exactly what lawPublicExcerpt.ts
 * returned (excerptBlocks.ts only reads the marks).
 */
function Runs({ runs }: { runs: InlineRun[] }) {
  return (
    <>
      {runs.map((r, i) =>
        r.bold ? (
          <strong key={i} className="font-bold text-zinc-900 dark:text-white">
            {r.text}
          </strong>
        ) : (
          <span key={i}>{r.text}</span>
        ),
      )}
    </>
  );
}

export default function LibraryExcerpt({ excerpt }: { excerpt: string }) {
  const blocks = excerptBlocks(excerpt);
  if (blocks.length === 0) return null;
  return (
    <div className="space-y-2 border-r-2 border-[#C8A762] pr-3">
      {blocks.map((b, i) => {
        if (b.type === "heading") {
          return (
            <p key={i} className="font-bold text-zinc-900 dark:text-white">
              <Runs runs={b.runs} />
            </p>
          );
        }
        if (b.type === "list") {
          const List = b.ordered ? "ol" : "ul";
          return (
            <List key={i} className={b.ordered ? "list-none space-y-1" : "list-disc space-y-1 pr-5"}>
              {b.items.map((item, j) => (
                <li key={j}>
                  <Runs runs={item} />
                </li>
              ))}
            </List>
          );
        }
        if (b.type === "table") {
          return (
            <div key={i} className="overflow-x-auto">
              <table className="w-full border-collapse text-right text-[13px]">
                <tbody>
                  {b.rows.map((row, j) => (
                    <tr key={j} className="border-b border-zinc-300/60 dark:border-white/10">
                      {row.map((cell, k) => (
                        <td key={k} className="px-2 py-1 align-top">
                          <Runs runs={cell} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={i}>
            <Runs runs={b.runs} />
          </p>
        );
      })}
    </div>
  );
}
