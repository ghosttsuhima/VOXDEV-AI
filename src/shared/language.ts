export function languageFromPath(filePath: string): string {
  const base = filePath.replace(/^.*[/\\]/, '')
  const dot = base.lastIndexOf('.')
  const ext = dot >= 0 ? base.slice(dot).toLowerCase() : ''
  const map: Record<string, string> = {
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.js': 'javascript',
    '.jsx': 'javascript',
    '.mjs': 'javascript',
    '.cjs': 'javascript',
    '.json': 'json',
    '.css': 'css',
    '.scss': 'scss',
    '.less': 'less',
    '.html': 'html',
    '.htm': 'html',
    '.md': 'markdown',
    '.markdown': 'markdown',
    '.py': 'python',
    '.rs': 'rust',
    '.go': 'go',
    '.java': 'java',
    '.kt': 'kotlin',
    '.c': 'c',
    '.h': 'c',
    '.cpp': 'cpp',
    '.hpp': 'cpp',
    '.cs': 'csharp',
    '.xml': 'xml',
    '.pom': 'xml',
    '.gradle': 'groovy',
    '.yml': 'yaml',
    '.yaml': 'yaml',
    '.toml': 'ini',
    '.ini': 'ini',
    '.sh': 'shell',
    '.bash': 'shell',
    '.ps1': 'powershell',
    '.sql': 'sql',
    '.svg': 'xml',
    '.php': 'php',
    '.rb': 'ruby',
    '.swift': 'swift',
    '.vue': 'vue',
    '.svelte': 'svelte',
    '.txt': 'plaintext'
  }
  return map[ext] ?? 'plaintext'
}

/** Default buffer when Explorer creates a new file by name/extension. */
export function starterContentFor(fileName: string): string {
  const base = fileName.replace(/^.*[/\\]/, '')
  const dot = base.lastIndexOf('.')
  const ext = dot >= 0 ? base.slice(dot).toLowerCase() : ''
  const stem = dot >= 0 ? base.slice(0, dot) : base
  const className = (stem.replace(/[^A-Za-z0-9_]/g, '_') || 'Main').replace(/^(\d)/, '_$1')

  switch (ext) {
    case '.js':
    case '.mjs':
    case '.cjs':
      return `console.log('hello');\n`
    case '.jsx':
      return `export default function ${className}() {\n  return <div>${stem}</div>;\n}\n`
    case '.ts':
      return `export function main(): void {\n  console.log('hello');\n}\n`
    case '.tsx':
      return `export default function ${className}(): JSX.Element {\n  return <div>${stem}</div>;\n}\n`
    case '.py':
      return `def main():\n    print("hello")\n\n\nif __name__ == "__main__":\n    main()\n`
    case '.java':
      return `public class ${className} {\n    public static void main(String[] args) {\n        System.out.println("hello");\n    }\n}\n`
    case '.kt':
      return `fun main() {\n    println("hello")\n}\n`
    case '.cs':
      return `using System;\n\nclass ${className} {\n    static void Main() {\n        Console.WriteLine("hello");\n    }\n}\n`
    case '.go':
      return `package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("hello")\n}\n`
    case '.rs':
      return `fn main() {\n    println!("hello");\n}\n`
    case '.c':
      return `#include <stdio.h>\n\nint main(void) {\n    printf("hello\\n");\n    return 0;\n}\n`
    case '.cpp':
      return `#include <iostream>\n\nint main() {\n    std::cout << "hello\\n";\n    return 0;\n}\n`
    case '.xml':
    case '.pom':
      return `<?xml version="1.0" encoding="UTF-8"?>\n<!-- ${base} -->\n`
    case '.html':
    case '.htm':
      return `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <title>${stem}</title>\n  </head>\n  <body>\n    <h1>${stem}</h1>\n  </body>\n</html>\n`
    case '.css':
      return `/* ${base} */\nbody {\n  margin: 0;\n  font-family: system-ui, sans-serif;\n}\n`
    case '.json':
      return `{\n}\n`
    case '.md':
    case '.markdown':
      return `# ${stem}\n\n`
    case '.yml':
    case '.yaml':
      return `# ${base}\n`
    case '.sql':
      return `-- ${base}\n`
    case '.sh':
    case '.bash':
      return `#!/usr/bin/env bash\nset -euo pipefail\necho "hello"\n`
    case '.ps1':
      return `Write-Host "hello"\n`
    case '.php':
      return `<?php\necho "hello\\n";\n`
    case '.rb':
      return `puts "hello"\n`
    case '.txt':
      return ''
    default:
      return ''
  }
}
