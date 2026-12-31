import { useMemo } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { oneDark } from '@codemirror/theme-one-dark';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { php } from '@codemirror/lang-php';
import { python } from '@codemirror/lang-python';
import { sql } from '@codemirror/lang-sql';
import { yaml } from '@codemirror/lang-yaml';
import { StreamLanguage } from '@codemirror/language';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { nginx } from '@codemirror/legacy-modes/mode/nginx';
import type { Extension } from '@codemirror/state';

export type CodeLangId =
  | 'plain'
  | 'php'
  | 'javascript'
  | 'typescript'
  | 'html'
  | 'css'
  | 'json'
  | 'sql'
  | 'python'
  | 'yaml'
  | 'markdown'
  | 'shell'
  | 'nginx'
  | 'ini';

export const CODE_LANG_OPTIONS: Array<{ id: CodeLangId; label: string }> = [
  { id: 'plain', label: 'Plain Text' },
  { id: 'php', label: 'PHP' },
  { id: 'javascript', label: 'JavaScript / JSX' },
  { id: 'typescript', label: 'TypeScript / TSX' },
  { id: 'html', label: 'HTML' },
  { id: 'css', label: 'CSS' },
  { id: 'json', label: 'JSON' },
  { id: 'sql', label: 'SQL' },
  { id: 'python', label: 'Python' },
  { id: 'yaml', label: 'YAML' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'shell', label: 'Bash / Shell' },
  { id: 'nginx', label: 'Nginx Config' },
  { id: 'ini', label: 'ENV / INI / Conf' },
];

export function detectCodeLanguage(filePath: string): CodeLangId {
  const name = (filePath.split('/').pop() || '').toLowerCase();
  if (name === '.env' || name.startsWith('.env.') || name.endsWith('.env')) return 'ini';
  if (name.includes('nginx') || filePath.includes('/etc/nginx/')) return 'nginx';
  if (name === 'dockerfile' || name === '.bashrc' || name === '.profile') return 'shell';

  const ext = name.includes('.') ? name.split('.').pop() || '' : '';
  switch (ext) {
    case 'php':
    case 'phtml':
    case 'blade':
      return 'php';
    case 'js':
    case 'mjs':
    case 'cjs':
    case 'jsx':
      return 'javascript';
    case 'ts':
    case 'mts':
    case 'cts':
    case 'tsx':
      return 'typescript';
    case 'html':
    case 'htm':
    case 'xml':
    case 'svg':
      return 'html';
    case 'css':
    case 'scss':
      return 'css';
    case 'json':
      return 'json';
    case 'sql':
      return 'sql';
    case 'py':
      return 'python';
    case 'yml':
    case 'yaml':
      return 'yaml';
    case 'md':
    case 'markdown':
      return 'markdown';
    case 'sh':
    case 'bash':
    case 'zsh':
      return 'shell';
    case 'conf':
      return filePath.includes('nginx') ? 'nginx' : 'ini';
    case 'ini':
    case 'cfg':
    case 'properties':
    case 'service':
    case 'timer':
    case 'socket':
      return 'ini';
    default:
      return 'plain';
  }
}

interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language: CodeLangId;
  onSaveShortcut?: () => void;
}

export function CodeEditor({ value, onChange, language, onSaveShortcut }: CodeEditorProps) {
  const extensions = useMemo<Extension[]>(() => {
    switch (language) {
      case 'php':
        return [php()];
      case 'javascript':
        return [javascript({ jsx: true })];
      case 'typescript':
        return [javascript({ jsx: true, typescript: true })];
      case 'html':
        return [html()];
      case 'css':
        return [css()];
      case 'json':
        return [json()];
      case 'sql':
        return [sql()];
      case 'python':
        return [python()];
      case 'yaml':
        return [yaml()];
      case 'markdown':
        return [markdown()];
      case 'shell':
        return [StreamLanguage.define(shell)];
      case 'nginx':
        return [StreamLanguage.define(nginx)];
      case 'ini':
        return [StreamLanguage.define(properties)];
      default:
        return [];
    }
  }, [language]);

  return (
    <div
      className="min-h-[420px] flex-1 overflow-hidden bg-[#0b101b]"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          onSaveShortcut?.();
        }
      }}
    >
      <CodeMirror
        value={value}
        height="62vh"
        theme={oneDark}
        extensions={extensions}
        onChange={onChange}
        basicSetup={{
          lineNumbers: true,
          highlightActiveLineGutter: true,
          highlightActiveLine: true,
          foldGutter: true,
          bracketMatching: true,
          closeBrackets: true,
          autocompletion: true,
          indentOnInput: true,
          tabSize: 2,
          searchKeymap: true,
        }}
        className="text-xs"
      />
    </div>
  );
}
