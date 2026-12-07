// The CommonJS build sits under a package whose type is "module": mark its folder as CommonJS so Node reads it right.
import { writeFileSync } from 'node:fs';

writeFileSync(new URL('../dist/cjs/package.json', import.meta.url), JSON.stringify({ type: 'commonjs' }) + '\n');
