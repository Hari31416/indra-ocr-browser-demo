import ReactMarkdown from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import 'katex/dist/katex.min.css'

// Indra writes tables as HTML (colspan/rowspan for merged cells) and math as $…$ / $$…$$. The HTML comes from OCR'd
// text, so it is sanitized; the schema only adds what tables and the math markers need.
const schema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    td: [...(defaultSchema.attributes?.td ?? []), 'colSpan', 'rowSpan'],
    th: [...(defaultSchema.attributes?.th ?? []), 'colSpan', 'rowSpan'],
    code: [['className', /^language-./, 'math-inline', 'math-display']],
  },
}

export function MarkdownView({ children }: { children: string }) {
  if (!children.trim()) return <p className="text-sm text-muted-foreground">No text found on this page.</p>
  return (
    <div className="prose prose-sm max-w-none dark:prose-invert prose-table:text-sm prose-th:border prose-td:border prose-th:px-2 prose-td:px-2 prose-th:py-1 prose-td:py-1 prose-img:hidden">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, schema], [rehypeKatex, { strict: false }]]}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}
