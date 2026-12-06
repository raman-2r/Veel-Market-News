import { spawn } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';

while (true) {
  const started=Date.now();
  const child = spawn(process.execPath, ['--env-file-if-exists=.env', 'collect.js'], { stdio: 'inherit' });
  const code = await new Promise(resolve => child.on('exit', resolve));
  if (code !== 0) console.error('Collection finished with errors');
  await setTimeout(Math.max(0, 60000 - (Date.now()-started)));
}
