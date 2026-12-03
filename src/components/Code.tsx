import type React from 'react'

import { Code } from './Code.client.js'

export type CodeBlockProps = {
  code: string
  language?: string
}

export const CodeBlock: React.FC<CodeBlockProps> = ({ code, language }) => <Code code={code} language={language} />
