export default {
  ignoreFiles: [
    'test',
    'test/**',
    'tools',
    'tools/**',
    '*.md',
    'package.json',
    'package-lock.json',
    'node_modules',
    'node_modules/**',
    '.git',
    '.git/**',
    '.DS_Store',
    '**/.DS_Store',
    'designImages',
    'designImages/**',
    'docs',
    'docs/**',
    'web-ext-artifacts',
    'web-ext-artifacts/**',
    '.web-ext-config.mjs',
    '.gitignore'
  ],
  build: {
    overwriteDest: true
  }
};
