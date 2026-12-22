export default {
  ignoreFiles: [
    'test',
    'test/**',
    'README.md',
    'Build prompt newtab Firefox extension.md',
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
    '.web-ext-config.mjs'
  ],
  build: {
    overwriteDest: true
  }
};
