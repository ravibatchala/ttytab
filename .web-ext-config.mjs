export default {
  ignoreFiles: [
    'test/**',
    'README.md',
    'package.json',
    'package-lock.json',
    'node_modules/**',
    '.git/**',
    '.DS_Store',
    '**/.DS_Store',
    'designImages/**',
    'web-ext-artifacts/**',
    '.web-ext-config.mjs'
  ],
  build: {
    overwriteDest: true
  }
};
