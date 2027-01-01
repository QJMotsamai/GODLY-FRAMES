/** Optional Baku command adapter. Baku is GPL-3.0-or-later. */
import { spawn } from 'node:child_process';

export class BakuAdapter {
  constructor(options = {}) { this.command = options.command || 'bk'; this.enabled = options.enabled ?? false; }
  async run(args = []) {
    if (!this.enabled) throw new Error('Baku adapter is disabled; set enabled:true and configure bk');
    return new Promise((resolve, reject) => {
      const child = spawn(this.command, args, { stdio: 'inherit' });
      child.on('error', reject); child.on('close', code => code === 0 ? resolve(code) : reject(new Error(`Baku exited ${code}`)));
    });
  }
  render(scene, options = {}) { return this.run(['render', ...(options.args || [])]); }
}
