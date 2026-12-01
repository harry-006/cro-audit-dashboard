// Sets the dashboard password. Writes only its hash to .env.
//   npm run set-password                 type your own (12 characters or more)
//   npm run set-password -- --generate   create a strong one and save it in .env.password
import { randomBytes, scryptSync } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

const folder = process.env.CRO_ENV_DIR ? `${process.env.CRO_ENV_DIR}/` : new URL('../', import.meta.url).pathname;
const envFile = `${folder}.env`;

/** Asks without showing what is typed. */
function ask(question) {
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) process.stdout.write(chunk);
      done();
    },
  });
  const lines = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    lines.question(question, (answer) => {
      lines.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    hidden = true;
  });
}

const generate = process.argv.includes('--generate');
let password;
if (generate) {
  password = randomBytes(18).toString('base64url');
} else {
  if (!process.stdin.isTTY) {
    console.error('Run this in a terminal, or add -- --generate.');
    process.exit(1);
  }
  password = await ask('New password (12 characters or more): ');
  if (password.length < 12 || password.length > 200) {
    console.error('Use 12 to 200 characters. Nothing was changed.');
    process.exit(1);
  }
  if (password !== (await ask('Type it again: '))) {
    console.error('The two did not match. Nothing was changed.');
    process.exit(1);
  }
}

const salt = randomBytes(16);
const values = {
  DASHBOARD_PASSWORD_HASH: `scrypt:${salt.toString('base64url')}:${scryptSync(password, salt, 64).toString('base64url')}`,
  SESSION_SECRET: randomBytes(32).toString('base64url'),
};
const kept = (existsSync(envFile) ? readFileSync(envFile, 'utf8') : '')
  .split('\n')
  .filter((line) => !Object.keys(values).some((name) => line.startsWith(`${name}=`)));
while (kept.length && !kept.at(-1)) kept.pop();
writeFileSync(envFile, [...kept, ...Object.entries(values).map(([name, value]) => `${name}=${value}`), ''].join('\n'), { mode: 0o600 });
chmodSync(envFile, 0o600);

if (generate) {
  writeFileSync(`${folder}.env.password`, `${password}\n`, { mode: 0o600 });
  chmodSync(`${folder}.env.password`, 0o600);
  console.log('Password saved in .env.password. Move it to your password manager, then delete that file.');
} else {
  console.log('Password set. Restart the app if it is running.');
}
