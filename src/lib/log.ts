type Fields = Record<string, unknown>;
const SECRET = /(token|secret|password|authorization|api[-_]?key)/i;

function clean(f: Fields): Fields {
  return Object.fromEntries(Object.entries(f).map(([k, v]) => [k, SECRET.test(k) ? "[redacted]" : v]));
}
function write(level: string, msg: string, fields: Fields = {}) {
  if (process.env.VITEST) return;
  const line = JSON.stringify({ at: new Date().toISOString(), level, msg, ...clean(fields) });
  if (level === "error") console.error(line);
  else console.log(line);
}
export const log = {
  info: (m: string, f?: Fields) => write("info", m, f),
  warn: (m: string, f?: Fields) => write("warn", m, f),
  error: (m: string, f?: Fields) => write("error", m, f),
};
